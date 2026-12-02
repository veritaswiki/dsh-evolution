// Keep the complete original suite in the requested *.test.mjs entry point.
import './evolution.test.js';
import './consolidation.test.js';
import './tidy.test.js';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { registerEvolutionHttp } from '../lib/http-api.js';

const read = (file) => fs.readFile(new URL(`../${file}`, import.meta.url), 'utf8');

function fixture(config = {}, connection) {
  const effects = [];
  const injections = [];
  const warnings = [];
  let route;
  const ctx = {
    connection,
    logger: { warn: (message) => warnings.push(message) },
    webServer: { register: (value) => { route = value; return () => {}; } },
    inject(names, fn) { injections.push(names); fn(ctx); },
    effect(fn) { effects.push(fn); },
  };
  const deps = {
    config: { enabled: false, httpEnabled: false, ...config },
    skillsRoot: path.join(os.tmpdir(), 'unused-dsh-evolution-test-root'),
    saveConfig() { throw new Error('unexpected config write'); },
    triggerReview() { throw new Error('unexpected review/model call'); },
  };
  registerEvolutionHttp(ctx, deps);
  // First effect mounts the host route; the other starts the standalone listener.
  effects.shift()();
  return { ctx, deps, injections, warnings, handler: (...args) => route.handler(...args), start: effects.shift() };
}

async function invoke(handler, url = '/', headers = {}, method = 'GET') {
  const req = {
    url, headers, method,
    async *[Symbol.asyncIterator]() { throw new Error('unauthorized request body was read'); },
  };
  const result = {};
  const res = {
    writeHead(status, headers) { result.status = status; result.headers = headers; },
    end(body = '') { result.body = String(body); },
  };
  await handler(req, res);
  return result;
}

async function withListener(t, config = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'evolution-http-test-'));
  const f = fixture({ httpEnabled: true, httpPort: 0, ...config });
  f.deps.skillsRoot = root;
  // Use the real createServer/listen/socket behavior, retaining the server for QA.
  const original = http.createServer;
  let server;
  http.createServer = (...args) => (server = original(...args));
  let dispose;
  try { dispose = f.start(); } finally { http.createServer = original; }
  t.after(async () => {
    server?.closeAllConnections();
    dispose?.();
    if (server?.listening) await once(server, 'close');
    await fs.rm(root, { recursive: true, force: true });
  });
  if (server && !server.listening) await once(server, 'listening');
  return { ...f, server, base: server && `http://127.0.0.1:${server.address().port}` };
}

test('standalone defaults to IPv4 loopback and serves disabled status without exposing the token', async (t) => {
  const f = await withListener(t);
  assert.equal(f.server.address().address, '127.0.0.1');
  const response = await fetch(`${f.base}/dsh-evolution/api/status`);
  assert.equal(response.status, 200);
  const snapshot = await response.json();
  assert.equal(snapshot.config.enabled, false);
  assert.equal(Object.hasOwn(snapshot.config, 'httpToken'), false);
});

test('disabled standalone HTTP and tokenless non-loopback hosts create no listener', async (t) => {
  for (const host of ['0.0.0.0', '::', '192.0.2.1', 'untrusted.invalid', '']) {
    const f = await withListener(t, { httpHost: host });
    assert.equal(f.server, undefined, host);
    assert.match(f.warnings[0], /not started.*non-loopback.*httpToken/);
  }
  const f = await withListener(t, { httpEnabled: false });
  assert.equal(f.server, undefined);
  assert.deepEqual(f.warnings, []);
});

test('token protects mobile HTML, API reads, writes and unknown routes on the standalone listener', async (t) => {
  const token = 'test-token-abc123';
  const f = await withListener(t, { httpToken: token });
  const paths = ['/', '/dsh-evolution', '/dsh-evolution/', '/dsh-evolution/mobile', '/dsh-evolution/mobile/', '/dsh-evolution/api/status', '/unknown'];
  for (const url of paths) {
    for (const headers of [{}, { authorization: 'Bearer wrong' }, { authorization: 'Basic wrong' }, { authorization: 'Bearer x'.repeat(100) }]) {
      const response = await fetch(f.base + url, { headers });
      assert.equal(response.status, 401, url);
      await response.text();
    }
  }
  for (const action of ['promote', 'config', 'review', 'refine-draft', 'discard', 'rollback']) {
    const response = await fetch(`${f.base}/dsh-evolution/api/${action}`, { method: 'POST' });
    assert.equal(response.status, 401);
    await response.text();
  }
  for (const url of paths.slice(0, 5)) {
    const bearer = await fetch(f.base + url, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(bearer.status, 200, url);
    await bearer.text();
    const query = await fetch(`${f.base}${url}?token=${encodeURIComponent(token)}`);
    assert.equal(query.status, 200, url);
    await query.text();
  }
});

test('real standalone sockets accept Bearer/query tokens and reject wrong or missing tokens', async (t) => {
  const f = await withListener(t, { httpHost: '0.0.0.0', httpToken: 'a-test-token' });
  assert.equal(f.server.address().address, '0.0.0.0');
  const url = `${f.base}/dsh-evolution/api/status`;
  for (const [headers, status] of [[{}, 401], [{ Authorization: 'Bearer wrong' }, 401], [{ Authorization: 'Bearer a-test-token' }, 200]]) {
    const response = await fetch(url, { headers });
    assert.equal(response.status, status);
    const body = await response.text();
    assert.ok(!body.includes('a-test-token'));
  }
  const query = await fetch(`${url}?token=a-test-token`);
  assert.equal(query.status, 200);
  await query.text();
  f.deps.config.httpToken = '';
  const removed = await fetch(url);
  assert.equal(removed.status, 401, 'clearing a live LAN token must not open the listener');
  await removed.text();
});

test('DSH_EVOLUTION_PORT overrides configured port', async (t) => {
  const before = process.env.DSH_EVOLUTION_PORT;
  process.env.DSH_EVOLUTION_PORT = '0';
  try {
    const f = await withListener(t, { httpPort: -1 });
    assert.ok(f.server.address().port > 0);
  } finally {
    if (before === undefined) delete process.env.DSH_EVOLUTION_PORT;
    else process.env.DSH_EVOLUTION_PORT = before;
  }
});

test('host Connection rejection precedes URL, token, body and private data access', async () => {
  for (const status of [401, 403]) {
    let called = 0;
    const connection = { requestRejection(req) { assert.equal(this, connection); called++; return status; } };
    const f = fixture({ httpToken: 'plugin-token' }, connection);
    assert.deepEqual(f.injections.at(-1), ['webServer', 'connection']);
    const req = {
      get url() { throw new Error('URL read before host auth'); },
      get headers() { throw new Error('token read before host auth'); },
      async *[Symbol.asyncIterator]() { throw new Error('body read before host auth'); },
    };
    let observed;
    await f.handler(req, { writeHead(value) { observed = value; }, end() {} });
    assert.equal(observed, status);
    assert.equal(called, 1);
  }
});

test('mounted host route is governed by the host Connection fence, not the standalone token', async () => {
  for (const connection of [undefined, {}, { requestRejection() {} }]) {
    const f = fixture({ httpToken: 'plugin-token' }, connection);
    assert.equal((await invoke(f.handler)).status, 200);
    assert.equal((await invoke(f.handler, '/dsh-evolution/api/status')).status, 200);
  }
  const blocked = fixture({ httpToken: 'plugin-token' }, { requestRejection: () => 403 });
  assert.equal((await invoke(blocked.handler)).status, 403);
  const f = fixture();
  f.ctx.connection = { requestRejection: () => 403 };
  assert.equal((await invoke(f.handler)).status, 403, 'a later Connection service is honored too');
});

test('mobile page forwards its query token to subsequent API calls', async () => {
  const f = fixture({ httpToken: 'page-token' });
  const response = await invoke(f.handler, '/dsh-evolution/mobile?token=page-token');
  assert.match(response.body, /manifest\.webmanifest\?token=page-token/);
  const script = response.body.match(/<script>([\s\S]*?)<\/script>/)[1];
  let seen;
  await vm.runInNewContext(`${script.replace(/\s+load\(\);\s*$/, '')}\ncallApi('/status')`, {
    URL,
    window: { location: { href: 'http://example.invalid/dsh-evolution/mobile?token=page-token' } },
    fetch: async (url, options) => {
      seen = { url, options };
      return { ok: true, json: async () => ({}) };
    },
  });
  assert.equal(seen.url, '/dsh-evolution/api/status');
  assert.equal(seen.options.headers.Authorization, 'Bearer page-token');
});

test('client workbench/settings render while disabled and forward query tokens', async () => {
  const source = await read('client.js');
  const slots = [];
  const effects = [];
  const states = [];
  const timers = new Set();
  let cursor = 0;
  let plugin;
  let seen;
  const React = {
    Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: { ...props, children }, children }),
    useState(initial) {
      const slot = cursor++;
      if (!(slot in states)) states[slot] = initial;
      return [states[slot], (next) => { states[slot] = typeof next === 'function' ? next(states[slot]) : next; }];
    },
    useEffect: (fn) => effects.push(fn),
    useCallback: (fn) => fn,
  };
  const snapshot = { config: { enabled: false, mode: 'draft', maxMessages: 24, maxChars: 24000 }, stats: { byState: {} }, drafts: [], skills: [], recentLedger: [] };
  vm.runInNewContext(source, {
    window: { location: { search: '?token=client-token' }, __ModuleLoader__: { load: (definition) => { plugin = definition.factory(() => React); } } },
    URLSearchParams,
    fetch: async (url, options) => { seen = { url, options }; return { ok: true, json: async () => snapshot }; },
    setInterval: () => 1, clearInterval() {}, setTimeout, clearTimeout,
  });
  plugin.apply({ slots: { inject: (_name, fn) => fn(), register: (slot, render) => { slots.push({ slot, render }); } } });
  function expand(node) {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(expand);
    if (typeof node.type === 'function') return expand(node.type(node.props));
    return { ...node, children: node.children.map(expand) };
  }
  const page = slots.find(({ slot }) => slot.name === 'main');
  cursor = 0;
  expand(page.render({}));
  for (const fn of effects.splice(0)) {
    const cleanup = fn();
    if (cleanup) timers.add(cleanup);
  }
  await new Promise(setImmediate);
  assert.equal(seen.url, '/dsh-evolution/api/status');
  assert.equal(seen.options.headers.Authorization, 'Bearer client-token');
  cursor = 0;
  assert.match(JSON.stringify(expand(page.render({}))), /DSH 进化/);
  const settings = slots.find(({ slot }) => slot.name === 'settings.section');
  cursor = 0;
  const rendered = JSON.stringify(expand(settings.render({})));
  assert.match(rendered, /启用后台复盘采集/);
  assert.ok(rendered.includes('"aria-checked":"false"'), 'disabled setting renders an unchecked switch');
  for (const cleanup of timers) cleanup();
});

test('release metadata/defaults and canonical HTTP persistence whitelist match the review', async (t) => {
  const [index, patch, pkgText, cfgMod] = await Promise.all([
    read('index.js'),
    read('cordis.patch.yml'),
    read('package.json'),
    import('../lib/config.js'),
  ]);
  const pkg = JSON.parse(pkgText);
  assert.equal(pkg.version, '0.2.0');
  assert.equal(pkg.name, '@veritaswiki/dsh-evolution');
  assert.deepEqual(pkg.engines, { node: '>=20.11', dsh: '>=0.2.2-rc.1 <0.3.0' });
  assert.ok(pkg.peerDependencies['@deepseek-ai/schemastery']);
  assert.ok(pkg.dsh.bundle.patch);
  assert.match(index, /enabled: z\.boolean\(\)\.default\(false\)/);
  assert.equal(cfgMod.CONFIG_DEFAULTS.enabled, false);
  assert.match(patch, /enabled: false/);
  assert.doesNotMatch(patch, /id: tool-skill|catalogDescriptionMaxLength/);
  for (const key of ['httpEnabled', 'httpHost', 'httpPort', 'httpToken']) {
    assert.ok(cfgMod.PERSISTED_CONFIG_KEYS.includes(key), `${key} is in canonical PERSISTED_CONFIG_KEYS`);
    assert.match(patch, new RegExp(`${key}:`));
  }
  const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-cfg-roundtrip-'));
  t.after(() => fs.rm(tmpHome, { recursive: true, force: true }));
  const env = { DSH_HOME: tmpHome };
  const saved = { ...cfgMod.CONFIG_DEFAULTS };
  cfgMod.savePersistedConfig(saved, { httpEnabled: false, httpHost: '0.0.0.0', httpPort: 19991, httpToken: 'tok-123' }, { env });
  const loaded = { ...cfgMod.CONFIG_DEFAULTS };
  assert.equal(cfgMod.loadPersistedConfig(loaded, env), true);
  assert.equal(loaded.httpEnabled, false);
  assert.equal(loaded.httpHost, '0.0.0.0');
  assert.equal(loaded.httpPort, 19991);
  assert.equal(loaded.httpToken, 'tok-123');
  assert.match(index, /if \(!config\.enabled \|\| !config\.curatorEnabled\) return;/);
});

// ---------------- 0.2.0：更名、可选批示、可撤销驳回与 PWA ----------------

async function seedSkill(root, name, body, frontmatterName = name, metadata = null) {
  const dir = path.join(root, name);
  await fs.mkdir(dir, { recursive: true });
  const meta = metadata ? `metadata:\n  createdBy: ${metadata.createdBy}\n` : '';
  await fs.writeFile(
    path.join(dir, 'SKILL.md'),
    `---\nname: ${frontmatterName}\ndescription: "${name} fixture"\n${meta}---\n\n${body}\n`,
    'utf8',
  );
}

async function postJson(base, action, body = {}) {
  const response = await fetch(`${base}/dsh-evolution/api/${action}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

test('discard archives the draft and restore-draft brings it back', async (t) => {
  const f = await withListener(t);
  const root = f.deps.skillsRoot;
  const staging = path.join(root, '.staging');
  await seedSkill(staging, 'archived-draft', 'reusable procedure');

  const discarded = await postJson(f.base, 'discard', { name: 'archived-draft', comment: '这版不采用' });
  assert.equal(discarded.status, 200);
  assert.ok(discarded.data.entryId, 'discard returns a ledger id for undo');
  await assert.rejects(fs.access(path.join(staging, 'archived-draft')), 'draft leaves .staging');
  const archived = await fs.readdir(path.join(root, '.archive'));
  assert.ok(archived.some((name) => name.startsWith('discarded-archived-draft')));
  const ledger = await fs.readFile(path.join(root, '.evolution_ledger.jsonl'), 'utf8');
  const entry = JSON.parse(ledger.trim().split('\n').at(-1));
  assert.equal(entry.extra.userComment, '这版不采用');

  const restored = await postJson(f.base, 'restore-draft', { id: discarded.data.entryId });
  assert.equal(restored.status, 200);
  assert.equal(restored.data.name, 'archived-draft');
  await fs.access(path.join(staging, 'archived-draft', 'SKILL.md'));

  const again = await postJson(f.base, 'restore-draft', { id: discarded.data.entryId });
  assert.equal(again.status, 400, 'restoring twice is refused');
});

test('promote-anchor patches the anchor instead of creating a new skill', async (t) => {
  const f = await withListener(t);
  const root = f.deps.skillsRoot;
  await seedSkill(root, 'anchor-skill', 'original body', 'anchor-skill', { createdBy: 'agent' });
  await seedSkill(path.join(root, '.staging'), 'anchor-skill-extra', 'patched body from the draft', 'anchor-skill-extra');

  const promoted = await postJson(f.base, 'promote-anchor', { name: 'anchor-skill-extra', anchor: 'anchor-skill' });
  assert.equal(promoted.status, 200, JSON.stringify(promoted.data));
  const anchor = await fs.readFile(path.join(root, 'anchor-skill', 'SKILL.md'), 'utf8');
  assert.match(anchor, /name: "?anchor-skill"?/);
  assert.match(anchor, /patched body from the draft/);
  await assert.rejects(fs.access(path.join(root, '.staging', 'anchor-skill-extra')));

  const ledger = await fs.readFile(path.join(root, '.evolution_ledger.jsonl'), 'utf8');
  const last = JSON.parse(ledger.trim().split('\n').at(-1));
  assert.equal(last.action, 'patch');
  assert.equal(last.target, 'anchor-skill');
  assert.equal(last.extra.fromDraft, 'anchor-skill-extra');
});

test('promote-anchor refuses user-owned and symlinked anchors', async (t) => {
  const f = await withListener(t);
  const root = f.deps.skillsRoot;
  const staging = path.join(root, '.staging');

  await seedSkill(root, 'user-anchor', 'hand-written body');
  await seedSkill(staging, 'user-anchor-extra', 'agent draft body', 'user-anchor-extra');
  const userOwned = await postJson(f.base, 'promote-anchor', { name: 'user-anchor-extra', anchor: 'user-anchor' });
  assert.equal(userOwned.status, 400);
  assert.match(userOwned.data.error, /user-owned/);
  assert.match(await fs.readFile(path.join(root, 'user-anchor', 'SKILL.md'), 'utf8'), /hand-written body/);
  await fs.access(path.join(staging, 'user-anchor-extra', 'SKILL.md'));

  const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'evolution-outside-'));
  t.after(() => fs.rm(outside, { recursive: true, force: true }));
  await seedSkill(outside, 'outside-skill', 'outside body', 'outside-skill', { createdBy: 'agent' });
  await fs.symlink(path.join(outside, 'outside-skill'), path.join(root, 'linked-anchor'));
  await seedSkill(staging, 'linked-anchor-extra', 'draft body', 'linked-anchor-extra');
  const linked = await postJson(f.base, 'promote-anchor', { name: 'linked-anchor-extra', anchor: 'linked-anchor' });
  assert.equal(linked.status, 400);
  assert.match(linked.data.error, /symbolic link/);
  assert.match(await fs.readFile(path.join(outside, 'outside-skill', 'SKILL.md'), 'utf8'), /outside body/);
});

test('promote refuses to overwrite a user-owned skill unless explicitly confirmed', async (t) => {
  const f = await withListener(t);
  const root = f.deps.skillsRoot;
  const staging = path.join(root, '.staging');
  await seedSkill(root, 'hand-written', 'user body that must survive');
  await seedSkill(staging, 'hand-written', 'agent replacement body', 'hand-written', { createdBy: 'agent' });

  const refused = await postJson(f.base, 'promote', { name: 'hand-written' });
  assert.equal(refused.status, 400);
  assert.match(refused.data.error, /user-owned/);
  assert.match(await fs.readFile(path.join(root, 'hand-written', 'SKILL.md'), 'utf8'), /user body that must survive/);
  await fs.access(path.join(staging, 'hand-written', 'SKILL.md'));

  const replaced = await postJson(f.base, 'promote', { name: 'hand-written', replaceExisting: true });
  assert.equal(replaced.status, 200, JSON.stringify(replaced.data));
  const after = await fs.readFile(path.join(root, 'hand-written', 'SKILL.md'), 'utf8');
  assert.match(after, /agent replacement body/);
  assert.doesNotMatch(after, /createdBy: agent/, 'explicit replacement keeps the user-owned marker');
});

test('promote-anchor refuses a user-owned same-name anchor unless explicitly replaced', async (t) => {
  const f = await withListener(t);
  const root = f.deps.skillsRoot;
  await seedSkill(root, 'same-user', 'hand-written body');
  await seedSkill(path.join(root, '.staging'), 'same-user', 'draft body', 'same-user', { createdBy: 'agent' });

  const refused = await postJson(f.base, 'promote-anchor', { name: 'same-user', anchor: 'same-user' });
  assert.equal(refused.status, 400);
  assert.match(refused.data.error, /user-owned/);
  assert.match(await fs.readFile(path.join(root, 'same-user', 'SKILL.md'), 'utf8'), /hand-written body/);

  const replaced = await postJson(f.base, 'promote-anchor', { name: 'same-user', anchor: 'same-user', replaceExisting: true });
  assert.equal(replaced.status, 200, JSON.stringify(replaced.data));
  const after = await fs.readFile(path.join(root, 'same-user', 'SKILL.md'), 'utf8');
  assert.match(after, /draft body/);
  assert.doesNotMatch(after, /createdBy: agent/);
});

test('promote refuses internal anchor symlinks and batch preflights them', async (t) => {
  const f = await withListener(t);
  const root = f.deps.skillsRoot;
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'evolution-symlink-'));
  t.after(() => fs.rm(outside, { recursive: true, force: true }));
  await fs.mkdir(path.join(outside, 'refs'), { recursive: true });
  await fs.writeFile(path.join(outside, 'refs', 'payload.md'), 'outside payload', 'utf8');

  await seedSkill(root, 'linked-anchor', 'agent anchor', 'linked-anchor', { createdBy: 'agent' });
  await fs.symlink(path.join(outside, 'refs'), path.join(root, 'linked-anchor', 'references'));
  const draft = path.join(root, '.staging', 'linked-draft');
  await seedSkill(path.join(root, '.staging'), 'linked-draft', 'draft body', 'linked-draft', { createdBy: 'agent' });
  await fs.mkdir(path.join(draft, 'references'), { recursive: true });
  await fs.writeFile(path.join(draft, 'references', 'payload.md'), 'draft payload', 'utf8');

  const patched = await postJson(f.base, 'promote-anchor', { name: 'linked-draft', anchor: 'linked-anchor' });
  assert.equal(patched.status, 400);
  assert.match(patched.data.error, /symbolic link/);
  assert.equal(await fs.readFile(path.join(outside, 'refs', 'payload.md'), 'utf8'), 'outside payload');

  await seedSkill(outside, 'linked-batch-target', 'outside batch target', 'linked-batch-target', { createdBy: 'agent' });
  await fs.symlink(path.join(outside, 'linked-batch-target'), path.join(root, 'linked-batch'));
  await seedSkill(path.join(root, '.staging'), 'linked-batch', 'draft body');
  await seedSkill(path.join(root, '.staging'), 'fresh-batch', 'fresh body');
  const batch = await postJson(f.base, 'promote-batch', { names: ['fresh-batch', 'linked-batch'] });
  assert.equal(batch.status, 400);
  assert.match(batch.data.error, /symbolic link/);
  await assert.rejects(fs.access(path.join(root, 'fresh-batch', 'SKILL.md')));
  await fs.access(path.join(root, '.staging', 'fresh-batch', 'SKILL.md'));
  assert.equal(await fs.readFile(path.join(outside, 'linked-batch-target', 'SKILL.md'), 'utf8').then((s) => /outside batch target/.test(s)), true);
  await fs.access(path.join(root, '.staging', 'linked-batch', 'SKILL.md'));

  await seedSkill(root, 'linked-same', 'agent same-name anchor', 'linked-same', { createdBy: 'agent' });
  await fs.symlink(path.join(outside, 'refs'), path.join(root, 'linked-same', 'references'));
  await seedSkill(path.join(root, '.staging'), 'linked-same', 'draft body', 'linked-same', { createdBy: 'agent' });
  await fs.mkdir(path.join(root, '.staging', 'linked-same', 'references'), { recursive: true });
  await fs.writeFile(path.join(root, '.staging', 'linked-same', 'references', 'payload.md'), 'draft payload', 'utf8');
  const promoted = await postJson(f.base, 'promote', { name: 'linked-same' });
  assert.equal(promoted.status, 400);
  assert.match(promoted.data.error, /symbolic link/);
  assert.equal(await fs.readFile(path.join(outside, 'refs', 'payload.md'), 'utf8'), 'outside payload');
  await fs.access(path.join(root, '.staging', 'linked-same', 'SKILL.md'));
});

test('discard refuses a symlinked staging directory', async (t) => {
  const f = await withListener(t);
  const root = f.deps.skillsRoot;
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'evolution-staging-'));
  t.after(() => fs.rm(outside, { recursive: true, force: true }));
  await seedSkill(outside, 'external-draft', 'external body');
  await fs.symlink(outside, path.join(root, '.staging'));

  const discarded = await postJson(f.base, 'discard', { name: 'external-draft' });
  assert.equal(discarded.status, 400);
  assert.match(discarded.data.error, /symbolic link/);
  await fs.access(path.join(outside, 'external-draft', 'SKILL.md'));

  const promoted = await postJson(f.base, 'promote', { name: 'external-draft' });
  assert.equal(promoted.status, 400);
  assert.match(promoted.data.error, /symbolic link/);
  await fs.access(path.join(outside, 'external-draft', 'SKILL.md'));
});

test('restore refuses a symlinked archive parent', async (t) => {
  const f = await withListener(t);
  const root = f.deps.skillsRoot;
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'evolution-archive-'));
  t.after(() => fs.rm(outside, { recursive: true, force: true }));
  await seedSkill(path.join(root, '.staging'), 'archive-draft', 'archive body');
  const discarded = await postJson(f.base, 'discard', { name: 'archive-draft' });
  assert.equal(discarded.status, 200, JSON.stringify(discarded.data));

  await fs.rename(path.join(root, '.archive'), path.join(root, '.archive-real'));
  await fs.symlink(outside, path.join(root, '.archive'));
  const restored = await postJson(f.base, 'restore-draft', { id: discarded.data.entryId });
  assert.equal(restored.status, 400);
  assert.match(restored.data.error, /symlink/);
  const archived = await fs.readdir(path.join(root, '.archive-real'));
  assert.ok(archived.some((name) => name.startsWith('discarded-archive-draft-')));
});

test('promote-batch keeps user-owned skills safe', async (t) => {
  const f = await withListener(t);
  const root = f.deps.skillsRoot;
  await seedSkill(root, 'user-batch', 'user body');
  await seedSkill(path.join(root, '.staging'), 'user-batch', 'draft body', 'user-batch');
  await seedSkill(path.join(root, '.staging'), 'fresh-batch', 'fresh body');

  const result = await postJson(f.base, 'promote-batch', { names: ['user-batch', 'fresh-batch'] });
  assert.equal(result.status, 400);
  assert.match(result.data.error, /user-owned/);
  assert.match(await fs.readFile(path.join(root, 'user-batch', 'SKILL.md'), 'utf8'), /user body/);
  await fs.access(path.join(root, '.staging', 'fresh-batch', 'SKILL.md'));
});

test('a draft can be promoted without a directive', async (t) => {
  const f = await withListener(t);
  await seedSkill(path.join(f.deps.skillsRoot, '.staging'), 'plain-approve', 'one click body');
  const promoted = await postJson(f.base, 'promote', { name: 'plain-approve' });
  assert.equal(promoted.status, 200, JSON.stringify(promoted.data));
  await fs.access(path.join(f.deps.skillsRoot, 'plain-approve', 'SKILL.md'));
});

test('PWA assets are public while the mobile shell still requires the token', async (t) => {
  const f = await withListener(t, { httpToken: 'pwa-token' });
  for (const [url, type] of [
    ['/dsh-evolution/manifest.webmanifest', 'application/manifest+json'],
    ['/dsh-evolution/sw.js', 'text/javascript'],
    ['/dsh-evolution/icon.svg', 'image/svg+xml'],
  ]) {
    const response = await fetch(f.base + url);
    assert.equal(response.status, 200, url);
    assert.match(response.headers.get('content-type') || '', new RegExp(type.replace('+', '\\+')));
    await response.text();
  }
  const manifest = await (await fetch(`${f.base}/dsh-evolution/manifest.webmanifest`)).json();
  assert.equal(manifest.name, 'DSH 进化');
  assert.equal(manifest.display, 'standalone');
  const shell = await fetch(`${f.base}/dsh-evolution/mobile`);
  assert.equal(shell.status, 401);
  await shell.text();
});

test('mobile shell has no mandatory directive gate and exposes reduced-motion + PWA hooks', async () => {
  const html = (await import('../lib/mobile-page.js')).MOBILE_HTML;
  assert.doesNotMatch(html, /必填/);
  assert.match(html, /prefers-reduced-motion/);
  assert.match(html, /rel="manifest"/);
  assert.match(html, /theme-color/);
  assert.match(html, /nav-count/);
  assert.match(html, /data-action="promote"/);
});

test('the rename is consistent across package, plugin id, loader and locale', async () => {
  const [pkgText, index, client, patch, zh, en] = await Promise.all([
    read('package.json'),
    read('index.js'),
    read('client.js'),
    read('cordis.patch.yml'),
    read('locale/zh.json'),
    read('locale/en.json'),
  ]);
  const pkg = JSON.parse(pkgText);
  assert.equal(pkg.name, '@veritaswiki/dsh-evolution');
  assert.match(pkg.repository.url, /veritaswiki\/dsh-evolution\.git$/);
  assert.match(index, /export const name = "dsh-evolution"/);
  assert.match(client, /id: '@veritaswiki\/dsh-evolution'/);
  assert.match(patch, /id: dsh-evolution/);
  assert.match(patch, /name: '@veritaswiki\/dsh-evolution'/);
  assert.equal(JSON.parse(zh).name, 'DSH 进化');
  assert.match(JSON.parse(en).name, /DSH Evolution/i);
});

test('skill names cannot escape the staging or skills root', async (t) => {
  const f = await withListener(t);
  for (const name of ['../outside', 'a/b', '..', '.', '..\\outside']) {
    const discarded = await postJson(f.base, 'discard', { name });
    assert.equal(discarded.status, 400, `discard ${name}`);
    const promoted = await postJson(f.base, 'promote', { name });
    assert.equal(promoted.status, 400, `promote ${name}`);
    const anchored = await postJson(f.base, 'promote-anchor', { name, anchor: 'safe-skill' });
    assert.equal(anchored.status, 400, `promote-anchor ${name}`);
  }
  const detail = await fetch(`${f.base}/dsh-evolution/api/skill/..%2F..%2Fetc`);
  assert.equal(detail.status, 400);
  await detail.text();
});

test('rollback refuses a ledger target outside the skills root', async (t) => {
  const f = await withListener(t);
  const entry = {
    id: 'evil-entry',
    ts: new Date().toISOString(),
    action: 'promote',
    target: '../outside',
    actor: 'user',
    before: { files: [] },
    after: null,
  };
  await fs.writeFile(path.join(f.deps.skillsRoot, '.evolution_ledger.jsonl'), JSON.stringify(entry) + '\n');
  const result = await postJson(f.base, 'rollback', { id: 'evil-entry' });
  assert.equal(result.status, 400);
  assert.match(result.data.error, /unsafe ledger target/);
});

test('status snapshot includes inline tidyPlan, ownership metadata, and accurate discard restorable state', async (t) => {
  const f = await withListener(t);
  const root = f.deps.skillsRoot;
  const staging = path.join(root, '.staging');
  await seedSkill(root, 'agent-owned-skill', 'x'.repeat(260), 'agent-owned-skill', { createdBy: 'agent' });
  await seedSkill(root, 'user-owned-skill', 'u'.repeat(260));
  await seedSkill(staging, 'agent-owned-skill', 'y'.repeat(260), 'agent-owned-skill', { createdBy: 'agent' });
  await seedSkill(staging, 'user-owned-skill', 'z'.repeat(260), 'user-owned-skill', { createdBy: 'agent' });
  await seedSkill(staging, 'short-draft', 'too short');

  const snap1 = await (await fetch(`${f.base}/dsh-evolution/api/status`)).json();
  assert.ok(snap1.tidyPlan, 'status includes tidyPlan inline to avoid waterfall layout shift');
  assert.ok(snap1.tidyPlan.autoPromote.some((x) => x.name === 'agent-owned-skill'));
  assert.ok(snap1.tidyPlan.autoDrop.some((x) => x.name === 'short-draft'));
  const agentDraft = snap1.drafts.find((d) => d.name === 'agent-owned-skill');
  const userDraft = snap1.drafts.find((d) => d.name === 'user-owned-skill');
  assert.equal(agentDraft.existingCreatedBy, 'agent');
  assert.equal(userDraft.existingCreatedBy, 'user');

  // Cleanup returns discardedEntryIds for one-click undo
  const cleaned = await postJson(f.base, 'tidy', { dryRun: false, only: 'cleanup' });
  assert.equal(cleaned.status, 200);
  assert.equal(cleaned.data.discardedEntryIds.length, 1);
  const entryId = cleaned.data.discardedEntryIds[0];

  const snap2 = await (await fetch(`${f.base}/dsh-evolution/api/status`)).json();
  const discardEntryBefore = snap2.recentLedger.find((e) => e.id === entryId);
  assert.equal(discardEntryBefore.restorable, true);
  assert.equal(discardEntryBefore.alreadyRestored, false);

  // After restoring, status marks the old discard entry as alreadyRestored and not restorable
  const restored = await postJson(f.base, 'restore-draft', { id: entryId });
  assert.equal(restored.status, 200);
  const snap3 = await (await fetch(`${f.base}/dsh-evolution/api/status`)).json();
  const discardEntryAfter = snap3.recentLedger.find((e) => e.id === entryId);
  assert.equal(discardEntryAfter.restorable, false);
  assert.equal(discardEntryAfter.alreadyRestored, true);
});

test('POST /api/config refuses tokenless non-loopback httpHost while permitting loopback and tokenized hosts', async (t) => {
  const f = await withListener(t);
  f.deps.saveConfig = (patch) => Object.assign(f.deps.config, patch);

  const bad = await postJson(f.base, 'config', { httpEnabled: true, httpHost: '0.0.0.0' });
  assert.equal(bad.status, 400);
  assert.match(bad.data.error, /访问令牌/);

  // IPv6 zone-ID must not throw 500 and must be treated as non-loopback
  const zoneNoTok = await postJson(f.base, 'config', { httpEnabled: true, httpHost: 'fe80::1%eth0' });
  assert.equal(zoneNoTok.status, 400);
  assert.match(zoneNoTok.data.error, /访问令牌/);

  // Whitespace-only token must not satisfy non-loopback requirement
  const wsTok = await postJson(f.base, 'config', { httpEnabled: true, httpHost: '0.0.0.0', httpToken: '   ' });
  assert.equal(wsTok.status, 400);

  // Non-finite numeric input rejected cleanly
  const badNum = await postJson(f.base, 'config', { minTurnsBetween: 'not-a-number' });
  assert.equal(badNum.status, 400);

  // Surrounding whitespace on loopback host is trimmed and restartRequired reflects listener changes
  const trimmedLoop = await postJson(f.base, 'config', { httpEnabled: 1, httpHost: ' 127.0.0.1 ' });
  assert.equal(trimmedLoop.status, 200);
  assert.equal(trimmedLoop.data.config.httpHost, '127.0.0.1');
  assert.equal(trimmedLoop.data.config.httpEnabled, true);

  const modeOnly = await postJson(f.base, 'config', { mode: 'draft' });
  assert.equal(modeOnly.status, 200);
  assert.equal(modeOnly.data.restartRequired, false);

  const good = await postJson(f.base, 'config', { httpEnabled: true, httpHost: '0.0.0.0', httpToken: ' secure-token-xyz ' });
  assert.equal(good.status, 200);
  assert.equal(good.data.config.httpTokenSet, true);
  assert.equal(good.data.restartRequired, true);
});

test('chronological discard-restore-discard marks only the un-restored entry as restorable', async (t) => {
  const f = await withListener(t);
  const root = f.deps.skillsRoot;
  const staging = path.join(root, '.staging');
  await seedSkill(staging, 'cycle-draft', 'c'.repeat(260), 'cycle-draft', { createdBy: 'agent' });

  const d1 = await postJson(f.base, 'discard', { name: 'cycle-draft' });
  assert.equal(d1.status, 200);
  const r1 = await postJson(f.base, 'restore-draft', { id: d1.data.entryId });
  assert.equal(r1.status, 200);
  const d2 = await postJson(f.base, 'discard', { name: 'cycle-draft' });
  assert.equal(d2.status, 200);

  const snap = await (await fetch(`${f.base}/dsh-evolution/api/status`)).json();
  const firstEntry = snap.recentLedger.find((e) => e.id === d1.data.entryId);
  const secondEntry = snap.recentLedger.find((e) => e.id === d2.data.entryId);
  assert.equal(firstEntry.alreadyRestored, true);
  assert.equal(firstEntry.restorable, false);
  assert.equal(secondEntry.alreadyRestored, false);
  assert.equal(secondEntry.restorable, true);
});

test('POST /api/tidy returns 207 with ok:true and partial:true on partial auto-promote success', async (t) => {
  const f = await withListener(t);
  const root = f.deps.skillsRoot;
  const staging = path.join(root, '.staging');
  await seedSkill(root, 'ok-anchor', 'a'.repeat(260), 'ok-anchor', { createdBy: 'agent' });
  await seedSkill(root, 'bad-anchor', 'b'.repeat(260), 'bad-anchor', { createdBy: 'agent' });
  await seedSkill(staging, 'ok-anchor', 'c'.repeat(260), 'ok-anchor', { createdBy: 'agent' });
  await seedSkill(staging, 'bad-anchor', 'd'.repeat(260), 'bad-anchor', { createdBy: 'agent' });
  // Symlinked references directory inside bad-anchor forces promoteDraft to refuse while ok-anchor succeeds
  const externalRefs = path.join(path.dirname(root), 'ext-refs');
  await fs.mkdir(externalRefs, { recursive: true });
  await fs.writeFile(path.join(externalRefs, 'payload.md'), 'outside');
  await fs.symlink(externalRefs, path.join(root, 'bad-anchor', 'references'));
  await fs.mkdir(path.join(staging, 'bad-anchor', 'references'), { recursive: true });
  await fs.writeFile(path.join(staging, 'bad-anchor', 'references', 'payload.md'), 'draft payload');

  const res = await postJson(f.base, 'tidy', { dryRun: false, only: 'auto' });
  assert.equal(res.status, 207);
  assert.equal(res.data.ok, true);
  assert.equal(res.data.partial, true);
  assert.ok(Array.isArray(res.data.promoted) && res.data.promoted.includes('ok-anchor'));
  assert.ok(Array.isArray(res.data.errors) && res.data.errors.length === 1);
});

test('desktop and mobile share unified Apple motion curves and reduced-motion safeguards', async () => {
  const [client, { MOBILE_HTML }, { MOTION_TOKENS }] = await Promise.all([
    read('client.js'),
    import('../lib/mobile-page.js'),
    import('../lib/ui-contract.js'),
  ]);
  assert.equal(MOTION_TOKENS.easeApple, 'cubic-bezier(0.32, 0.72, 0, 1)');
  assert.match(client, /easeApple:\s*"cubic-bezier\(0\.32, 0\.72, 0, 1\)"/);
  assert.match(client, /--evo-ease-apple:\s*\$\{UI_CONTRACT\.motion\.easeApple\}/);
  assert.match(MOBILE_HTML, /--ease-apple:\s*cubic-bezier\(0\.32,\s*0\.72,\s*0,\s*1\)/);
  assert.match(client, /prefers-reduced-motion:\s*reduce/);
  assert.match(MOBILE_HTML, /prefers-reduced-motion:\s*reduce/);
  assert.match(MOBILE_HTML, /sheet-grabber/);
  assert.match(MOBILE_HTML, /nav-indicator/);
});

