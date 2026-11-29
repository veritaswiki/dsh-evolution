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
    skillsRoot: path.join(os.tmpdir(), 'unused-skill-evolution-test-root'),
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
  assert.match(JSON.stringify(expand(page.render({}))), /自进化/);
  const settings = slots.find(({ slot }) => slot.name === 'settings.section');
  cursor = 0;
  const rendered = JSON.stringify(expand(settings.render({})));
  assert.match(rendered, /启用后台复盘采集/);
  assert.ok(rendered.includes('"aria-checked":"false"'), 'disabled setting renders an unchecked switch');
  for (const cleanup of timers) cleanup();
});

test('release metadata/defaults and both HTTP persistence whitelists match the review', async () => {
  const [index, patch, pkgText] = await Promise.all([read('index.js'), read('cordis.patch.yml'), read('package.json')]);
  const pkg = JSON.parse(pkgText);
  assert.equal(pkg.version, '0.1.1');
  assert.deepEqual(pkg.engines, { node: '>=20.11', dsh: '>=0.2.2-rc.1 <0.3.0' });
  assert.ok(pkg.peerDependencies['@deepseek-ai/schemastery']);
  assert.ok(pkg.dsh.bundle.patch);
  assert.match(index, /enabled: z\.boolean\(\)\.default\(false\)/);
  assert.match(patch, /enabled: false/);
  assert.doesNotMatch(patch, /id: tool-skill|catalogDescriptionMaxLength/);
  for (const key of ['httpEnabled', 'httpHost', 'httpPort', 'httpToken']) {
    assert.equal(index.split(`"${key}"`).length - 1, 2, `${key} is in load and save whitelists`);
    assert.match(patch, new RegExp(`${key}:`));
  }
  assert.match(index, /if \(!config\.enabled \|\| !config\.curatorEnabled\) return;/);
});
