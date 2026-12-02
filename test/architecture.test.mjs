/**
 * 架构治理与安全边界回归测试
 *
 * 覆盖核心深模块契约：
 *   - lib/fs-guard.js（命名边界、逐段符号链接检查、原子写盘、归档时间戳）
 *   - lib/ledger.js / lib/usage.js / lib/consolidation.js / lib/applier.js 符号链接防御
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  isSafeSkillName,
  pathInsideNoSymlink,
  atomicWriteFile,
  atomicWriteFileSync,
  readJsonFileSafe,
  formatArchiveStamp,
} from "../lib/fs-guard.js";
import { captureSnapshot, appendEntry, rollbackEntry } from "../lib/ledger.js";
import { archiveSkill } from "../lib/usage.js";
import { applyCuratorOps } from "../lib/consolidation.js";
import { applySynthesis } from "../lib/applier.js";

async function mkTmp(t, prefix = "dsh-arch-") {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

test("fs-guard validates skill names, atomic writes, json reads, and archive stamps", async (t) => {
  assert.equal(isSafeSkillName("valid-skill_1"), true);
  for (const bad of ["", ".", "..", "a/b", "a\\b", "bad\0name"]) {
    assert.equal(isSafeSkillName(bad), false, `reject ${JSON.stringify(bad)}`);
  }

  const root = await mkTmp(t);
  const f1 = path.join(root, "sub", "data.json");
  await atomicWriteFile(f1, JSON.stringify({ ok: 1 }), "utf8");
  assert.deepEqual(await readJsonFileSafe(f1), { ok: 1 });
  assert.equal(await readJsonFileSafe(path.join(root, "missing.json"), "fb"), "fb");

  const f2 = path.join(root, "sync", "state.json");
  atomicWriteFileSync(f2, JSON.stringify({ sync: true }), "utf8");
  assert.deepEqual(await readJsonFileSafe(f2), { sync: true });

  const stamp = formatArchiveStamp(new Date("2026-04-05T06:07:08.999Z"));
  assert.equal(stamp, "20260405060708");
});

test("fs-guard pathInsideNoSymlink enforces allowRoot, mustExist, and symlink rejection", async (t) => {
  const root = await mkTmp(t);
  const outside = await mkTmp(t, "dsh-arch-out-");
  await fs.writeFile(path.join(outside, "secret.txt"), "secret");
  await fs.mkdir(path.join(root, "real"), { recursive: true });
  await fs.symlink(outside, path.join(root, "real", "link"));

  assert.equal(await pathInsideNoSymlink(root, root, { allowRoot: true }), true);
  assert.equal(await pathInsideNoSymlink(root, root, { allowRoot: false }), false);
  assert.equal(await pathInsideNoSymlink(root, path.join(root, "new-dir", "file.md")), true);
  assert.equal(await pathInsideNoSymlink(root, path.join(root, "new-dir", "file.md"), { mustExist: true }), false);
  assert.equal(await pathInsideNoSymlink(root, path.join(root, "real", "link", "secret.txt")), false);
  assert.equal(await pathInsideNoSymlink(root, path.join(outside, "secret.txt")), false);
});

test("ledger rollbackEntry refuses nested symlinked subdirectories", async (t) => {
  const root = await mkTmp(t);
  const outside = await mkTmp(t, "dsh-arch-rb-");
  await fs.writeFile(path.join(outside, "payload.md"), "outside-original");

  const skillDir = path.join(root, "my-skill");
  await fs.mkdir(path.join(skillDir, "references"), { recursive: true });
  await fs.writeFile(path.join(skillDir, "SKILL.md"), "---\nname: my-skill\ndescription: d\n---\n\nbody\n");
  await fs.writeFile(path.join(skillDir, "references", "payload.md"), "v1");
  const before = await captureSnapshot(root, skillDir);
  const id = await appendEntry(root, { action: "patch", target: "my-skill", actor: "agent", before, after: null });

  // Replace references/ with a symlink to outside before rollback
  await fs.rm(path.join(skillDir, "references"), { recursive: true, force: true });
  await fs.symlink(outside, path.join(skillDir, "references"));

  const res = await rollbackEntry(root, id);
  assert.equal(res.ok, false);
  assert.match(res.error, /symbolic link/);
  assert.equal(await fs.readFile(path.join(outside, "payload.md"), "utf8"), "outside-original");
});

test("usage.archiveSkill refuses symlinked skill dir or symlinked .archive", async (t) => {
  const root = await mkTmp(t);
  const outside = await mkTmp(t, "dsh-arch-usg-");
  await fs.mkdir(path.join(outside, "ext-skill"), { recursive: true });
  await fs.symlink(path.join(outside, "ext-skill"), path.join(root, "linked-skill"));

  const r1 = await archiveSkill(root, "linked-skill");
  assert.equal(r1.moved, false);
  assert.match(r1.error, /symbolic link/);

  await fs.mkdir(path.join(root, "real-skill"), { recursive: true });
  await fs.symlink(outside, path.join(root, ".archive"));
  const r2 = await archiveSkill(root, "real-skill");
  assert.equal(r2.moved, false);
  assert.match(r2.error, /symbolic link/);
});

test("consolidation.applyCuratorOps and applier.applySynthesis refuse symlink writes", async (t) => {
  const root = await mkTmp(t);
  const outside = await mkTmp(t, "dsh-arch-con-");
  await fs.symlink(outside, path.join(root, "linked-target"));

  const rConsol = await applyCuratorOps(root, [
    { op: "create", target: "linked-target", frontmatter: { name: "linked-target", description: "d" }, body: "# body" },
  ]);
  assert.equal(rConsol.ok, false);
  assert.match(rConsol.errors[0], /symbolic link/);
  await assert.rejects(fs.access(path.join(outside, "SKILL.md")));

  const root2 = await mkTmp(t);
  await fs.symlink(outside, path.join(root2, ".staging"));
  const rApply = await applySynthesis(root2, {
    ok: true,
    action: "create",
    meta: { target: "fresh-skill" },
    files: [{ path: "fresh-skill/SKILL.md", content: "---\nname: fresh-skill\ndescription: d\n---\n\nbody\n" }],
  });
  assert.equal(rApply.ok, false);
  assert.match(rApply.errors[0], /symbolic link/);
});

test("config SSOT validates patches, applies env overrides, migrates legacy settings, and redacts httpToken", async (t) => {
  const cfg = await import("../lib/config.js");

  assert.equal(cfg.isLoopbackHost("127.0.0.1"), true);
  assert.equal(cfg.isLoopbackHost("localhost"), true);
  assert.equal(cfg.isLoopbackHost("::1"), true);
  assert.equal(cfg.isLoopbackHost("0.0.0.0"), false);

  assert.equal(cfg.validateConfigPatch({ httpPort: "not-a-num" }, cfg.CONFIG_DEFAULTS).ok, false);
  assert.equal(cfg.validateConfigPatch({ mode: "bogus" }, cfg.CONFIG_DEFAULTS).ok, false);
  assert.equal(cfg.validateConfigPatch({ httpHost: "0.0.0.0" }, { httpHost: "127.0.0.1", httpToken: "" }).ok, false);
  const okPatch = cfg.validateConfigPatch(
    { httpHost: " 0.0.0.0 ", httpToken: " secret ", httpPort: "18899", mode: "apply" },
    cfg.CONFIG_DEFAULTS,
  );
  assert.equal(okPatch.ok, true);
  assert.equal(okPatch.patch.httpHost, "0.0.0.0");
  assert.equal(okPatch.patch.httpToken, "secret");
  assert.equal(okPatch.patch.httpPort, 18899);

  // Legacy settings file fallback
  const dshHome = await mkTmp(t, "dsh-home-");
  const stateDir = path.join(dshHome, "state");
  await fs.mkdir(stateDir, { recursive: true });
  await fs.writeFile(
    path.join(stateDir, cfg.LEGACY_SETTINGS_FILENAME),
    JSON.stringify({ enabled: true, minTurnsBetween: 4, reviewModel: { model: "deepseek-chat" } }),
  );
  const loaded = { ...cfg.CONFIG_DEFAULTS };
  assert.equal(cfg.loadPersistedConfig(loaded, { DSH_HOME: dshHome }), true);
  assert.equal(loaded.enabled, true);
  assert.equal(loaded.minTurnsBetween, 4);
  assert.equal(loaded.reviewModel.model, "deepseek-chat");

  // Env overrides & public config redaction
  cfg.applyEnvOverrides(loaded, { DSH_EVOLUTION_TOKEN: "top-secret", DSH_EVOLUTION_PORT: "19001" });
  assert.equal(loaded.httpToken, "top-secret");
  assert.equal(loaded.httpPort, 19001);
  const pub = cfg.toPublicConfig(loaded, "/tmp/skills");
  assert.equal(pub.httpTokenSet, true);
  assert.equal("httpToken" in pub, false);
});

test("refineDraftWithComment refuses symlinked .staging or SKILL.md", async (t) => {
  const { refineDraftWithComment } = await import("../lib/applier.js");
  const root = await mkTmp(t, "dsh-refine-");
  const outside = await mkTmp(t, "dsh-refine-out-");
  await fs.writeFile(path.join(outside, "SKILL.md"), "---\nname: linked\ndescription: d\n---\n\nsecret\n");
  await fs.mkdir(path.join(root, ".staging", "linked"), { recursive: true });
  await fs.symlink(path.join(outside, "SKILL.md"), path.join(root, ".staging", "linked", "SKILL.md"));

  const r = await refineDraftWithComment(root, "linked", "add rule", async () => "{}");
  assert.equal(r.ok, false);
  assert.match(r.error, /symbolic link/);
  assert.match(await fs.readFile(path.join(outside, "SKILL.md"), "utf8"), /secret/);
});

test("promoteDraftWithDirective fails closed on refine failure and supports directive fusion", async (t) => {
  const { promoteDraftWithDirective } = await import("../lib/applier.js");
  const root = await mkTmp(t, "dsh-dir-");
  const draftDir = path.join(root, ".staging", "my-skill");
  await fs.mkdir(draftDir, { recursive: true });
  await fs.writeFile(
    path.join(draftDir, "SKILL.md"),
    "---\nname: my-skill\ndescription: original\nmetadata:\n  createdBy: agent\n---\n\n1. Step one\n",
  );

  // Fail closed when refine fails
  const failed = await promoteDraftWithDirective(root, "my-skill", {
    comment: "add guard",
    evolveWithComment: true,
    runFork: async () => "not json",
  });
  assert.equal(failed.ok, false);
  await fs.access(path.join(draftDir, "SKILL.md"));
  await assert.rejects(fs.access(path.join(root, "my-skill", "SKILL.md")));

  // Succeeds when refine returns valid JSON
  const ok = await promoteDraftWithDirective(root, "my-skill", {
    comment: "add guard",
    evolveWithComment: true,
    runFork: async () =>
      '```json\n{"action":"patch","aiAnalysis":"已插入护栏","frontmatter":{"name":"my-skill","description":"updated"},"body":"1. Step one\\n2. Guard check"}\n```',
  });
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.equal(ok.aiAnalysis, "已插入护栏");
  const finalMd = await fs.readFile(path.join(root, "my-skill", "SKILL.md"), "utf8");
  assert.match(finalMd, /Guard check/);
});

test("buildStatusSnapshot produces tidyPlan equivalent to standalone planTidy without double counting", async (t) => {
  const { buildStatusSnapshot } = await import("../lib/status.js");
  const { planTidy } = await import("../lib/tidy.js");
  const { CONFIG_DEFAULTS } = await import("../lib/config.js");

  const root = await mkTmp(t, "dsh-snap-");
  await fs.mkdir(path.join(root, "alpha-skill"), { recursive: true });
  await fs.writeFile(
    path.join(root, "alpha-skill", "SKILL.md"),
    `---\nname: alpha-skill\ndescription: alpha\nmetadata:\n  createdBy: agent\n---\n\n${"a".repeat(260)}\n`,
  );
  await fs.mkdir(path.join(root, ".staging", "alpha-skill"), { recursive: true });
  await fs.writeFile(
    path.join(root, ".staging", "alpha-skill", "SKILL.md"),
    `---\nname: alpha-skill\ndescription: alpha v2\nmetadata:\n  createdBy: agent\n---\n\n${"b".repeat(260)}\n`,
  );
  await fs.mkdir(path.join(root, ".staging", "corrupt-draft"), { recursive: true });

  const [snap, direct] = await Promise.all([
    buildStatusSnapshot(root, { ...CONFIG_DEFAULTS }),
    planTidy(root),
  ]);
  assert.equal(snap.tidyPlan.summary.total, 2);
  assert.equal(direct.summary.total, 2);
  assert.deepEqual(snap.tidyPlan.autoPromote, direct.autoPromote);
  assert.deepEqual(snap.tidyPlan.corrupt, direct.corrupt);
  assert.deepEqual(snap.tidyPlan.autoDrop, direct.autoDrop);
  assert.deepEqual(snap.tidyPlan.groups, direct.groups);
});

test("review-runner preserves lastSaved atomically and falls back to live session events", async (t) => {
  const { writeLastReviewState, collectTurnEvents } = await import("../lib/review-runner.js");
  const root = await mkTmp(t, "dsh-runner-");

  writeLastReviewState(root, { status: "saved", target: "skill-a", action: "create" });
  writeLastReviewState(root, { status: "skipped", reason: "no tool calls" });
  const state = await readJsonFileSafe(path.join(root, ".last_review.json"));
  assert.equal(state.status, "skipped");
  assert.equal(state.lastSaved.status, "saved");
  assert.equal(state.lastSaved.target, "skill-a");

  const fakeSession = {
    seq: 3,
    eventAt: (i) =>
      [
        { type: "user/message", text: "hi" },
        { type: "system/heartbeat" },
        { type: "tool/call", name: "bash" },
      ][i],
  };
  const collected = collectTurnEvents([], fakeSession);
  assert.equal(collected.length, 2);
  assert.equal(collected[0].type, "user/message");
  assert.equal(collected[1].type, "tool/call");
});

test("commands adapter registers /evolution and evolution_review_center with canonical brief formatting", async (t) => {
  const { registerEvolutionCommands, formatBriefMarkdown } = await import("../lib/commands.js");
  const { CONFIG_DEFAULTS } = await import("../lib/config.js");

  const root = await mkTmp(t, "dsh-cmd-");
  const draftDir = path.join(root, ".staging", "cmd-draft");
  await fs.mkdir(draftDir, { recursive: true });
  await fs.writeFile(
    path.join(draftDir, "SKILL.md"),
    "---\nname: cmd-draft\ndescription: cmd test\nmetadata:\n  createdBy: agent\n---\n\n1. Check logs\n",
  );

  let registeredCmd = null;
  let registeredTool = null;
  let cmdDisposed = false;
  let toolDisposed = false;
  const fakeCtx = {
    commands: {
      register: (def) => {
        registeredCmd = def;
        return () => {
          cmdDisposed = true;
        };
      },
    },
    tools: {
      register: (def) => {
        registeredTool = def;
        return () => {
          toolDisposed = true;
        };
      },
    },
  };

  const dispose = registerEvolutionCommands(fakeCtx, {
    config: { ...CONFIG_DEFAULTS },
    skillsRoot: root,
    triggerReview: async () => ({ ok: true, message: "ok" }),
    triggerConsolidation: async () => ({ ok: true, skipped: true, reason: "few" }),
    runFork: async () => "{}",
  });

  const md = formatBriefMarkdown({ name: "cmd-draft", description: "d", briefing: { titleZh: "标题" } }, 0, {
    includeCommandHints: true,
  });
  assert.match(md, /\/evolution approve cmd-draft/);

  const briefRes = await registeredCmd.handler({ rawInput: "brief" });
  assert.equal(briefRes.kind, "success");
  assert.match(briefRes.text, /cmd-draft/);

  const toolBrief = await registeredTool.execute({ action: "brief" }, {});
  assert.match(toolBrief, /cmd-draft/);

  const approveRes = await registeredCmd.handler({ rawInput: "approve cmd-draft" });
  assert.equal(approveRes.kind, "success");
  await fs.access(path.join(root, "cmd-draft", "SKILL.md"));

  dispose();
  assert.equal(cmdDisposed, true);
  assert.equal(toolDisposed, true);
});

test("ui-contract is injected into MOBILE_HTML and matches client.js UI_CONTRACT identically", async () => {
  const ui = await import("../lib/ui-contract.js");
  const { MOBILE_HTML } = await import("../lib/mobile-page.js");
  const clientSrc = await fs.readFile(new URL("../client.js", import.meta.url), "utf8");

  assert.equal(ui.formatFriendlyError(""), ui.FRIENDLY_ERROR_FALLBACK);
  assert.match(ui.formatFriendlyError(new Error("HTTP 403 Forbidden")), /权限/);
  assert.match(ui.formatFriendlyError("symbolic link rejected"), /符号链接/);

  // Verify MOBILE_HTML contains the serialized contract verbatim
  assert.ok(MOBILE_HTML.includes(ui.serializeUiContractForScript()), "MOBILE_HTML embeds UI_CONTRACT");

  // Verify client.js synced UI_CONTRACT block matches lib/ui-contract.js field-for-field
  const m = /\/\/ @ui-contract-sync:start[^\n]*\n\s*const UI_CONTRACT = (\{[\s\S]*?\});\s*\n\s*\/\/ @ui-contract-sync:end/.exec(clientSrc);
  assert.ok(m, "client.js contains @ui-contract-sync block");
  const clientContract = new Function(`return (${m[1]});`)();
  assert.deepEqual(clientContract, {
    motion: ui.MOTION_TOKENS,
    quickIdeas: ui.QUICK_IDEAS,
    actionLabels: ui.LEDGER_ACTION_LABELS,
    reviewStatusLabels: ui.REVIEW_STATUS_LABELS,
    errorFallback: ui.FRIENDLY_ERROR_FALLBACK,
    errorRules: ui.FRIENDLY_ERROR_RULES,
  });
});

// ---- 对抗审查 P0 / P1 安全与行为回归 ----

test("P0-1: pathInsideNoSymlink fails closed on non-existent root traversal and applySynthesis blocks escaping file.path", async (t) => {
  const root = await mkTmp(t, "dsh-p01-");
  const missingStaging = path.join(root, ".staging");

  // Non-existent root MUST still enforce lexical containment and allowRoot
  assert.equal(await pathInsideNoSymlink(missingStaging, "/etc/passwd"), false);
  assert.equal(await pathInsideNoSymlink(missingStaging, path.join(root, "escape.md")), false);
  assert.equal(await pathInsideNoSymlink(missingStaging, missingStaging, { allowRoot: false }), false);
  assert.equal(await pathInsideNoSymlink(missingStaging, path.join(missingStaging, "ok", "SKILL.md")), true);

  // applySynthesis on fresh skillsRoot (without .staging) refuses path traversal in synthesized.files
  const outsideFile = path.join(root, "pwned.md");
  const res = await applySynthesis(root, {
    ok: true,
    action: "create",
    meta: { target: "safe-skill" },
    files: [{ path: "../pwned.md", content: "evil" }],
  });
  assert.equal(res.ok, false);
  await assert.rejects(fs.access(outsideFile));
});

test("P0-2: readSkillDetail and listDrafts refuse symlinked .briefing.json, resource dirs, and .staging", async (t) => {
  const { readSkillDetail } = await import("../lib/status.js");
  const { listDrafts } = await import("../lib/applier.js");

  const root = await mkTmp(t, "dsh-p02-");
  const outside = await mkTmp(t, "dsh-p02-out-");
  await fs.writeFile(path.join(outside, "secret.json"), JSON.stringify({ httpToken: "leaked-secret" }));
  await fs.mkdir(path.join(outside, "ext-refs"), { recursive: true });
  await fs.writeFile(path.join(outside, "ext-refs", "private.txt"), "secret");

  const skillDir = path.join(root, "good-skill");
  await fs.mkdir(skillDir, { recursive: true });
  await fs.writeFile(path.join(skillDir, "SKILL.md"), "---\nname: good-skill\ndescription: ok\n---\n\nbody\n");
  await fs.symlink(path.join(outside, "secret.json"), path.join(skillDir, ".briefing.json"));
  await fs.symlink(path.join(outside, "ext-refs"), path.join(skillDir, "references"));

  const detail = await readSkillDetail(root, "good-skill");
  assert.ok(detail);
  assert.equal(detail.briefing.httpToken, undefined, "symlinked .briefing.json must not leak secrets");
  assert.deepEqual(detail.resources, [], "symlinked resource directory must not be enumerated");

  // Symlinked .staging must not be listed or read
  await fs.mkdir(path.join(outside, "ext-draft"), { recursive: true });
  await fs.writeFile(path.join(outside, "ext-draft", "SKILL.md"), "---\nname: ext-draft\ndescription: x\n---\n\nsecret\n");
  await fs.symlink(outside, path.join(root, ".staging"));
  assert.deepEqual(await listDrafts(root), []);
  assert.equal(await readSkillDetail(root, "ext-draft", path.join(root, ".staging")), null);
});

test("P0-3: rollbackEntry refuses internal directory targets and traversal/non-hex blob sha", async (t) => {
  const root = await mkTmp(t, "dsh-p03-");
  await fs.mkdir(path.join(root, ".archive", "keep-me"), { recursive: true });
  await fs.writeFile(path.join(root, ".archive", "keep-me", "SKILL.md"), "important");

  const evilEntries = [
    {
      id: "wipe-archive",
      ts: new Date().toISOString(),
      action: "patch",
      target: ".archive",
      actor: "agent",
      before: { files: [] },
    },
    {
      id: "sha-traversal",
      ts: new Date().toISOString(),
      action: "patch",
      target: "victim-skill",
      actor: "agent",
      before: { files: [{ relPath: "SKILL.md", sha: "../../../../etc/passwd" }] },
    },
  ];
  await fs.writeFile(
    path.join(root, ".evolution_ledger.jsonl"),
    evilEntries.map((e) => JSON.stringify(e)).join("\n") + "\n",
  );

  const r1 = await rollbackEntry(root, "wipe-archive");
  assert.equal(r1.ok, false);
  await fs.access(path.join(root, ".archive", "keep-me", "SKILL.md"));

  const r2 = await rollbackEntry(root, "sha-traversal");
  assert.equal(r2.ok, false);
  assert.match(r2.error, /unsafe snapshot entry/);
});

test("P1-1: evolution_review_center interactive_review always requires user confirmation even when comment is passed", async (t) => {
  const { registerEvolutionCommands } = await import("../lib/commands.js");
  const { CONFIG_DEFAULTS } = await import("../lib/config.js");

  const root = await mkTmp(t, "dsh-p11-");
  const draftDir = path.join(root, ".staging", "pending-skill");
  await fs.mkdir(draftDir, { recursive: true });
  await fs.writeFile(
    path.join(draftDir, "SKILL.md"),
    "---\nname: pending-skill\ndescription: pending\nmetadata:\n  createdBy: agent\n---\n\n1. Step\n",
  );

  let registeredTool = null;
  let forkCalled = false;
  registerEvolutionCommands(
    {
      commands: { register: () => () => {} },
      tools: { register: (def) => { registeredTool = def; return () => {}; } },
    },
    {
      config: { ...CONFIG_DEFAULTS },
      skillsRoot: root,
      triggerReview: async () => ({ ok: true }),
      triggerConsolidation: async () => ({ ok: true }),
      runFork: async () => { forkCalled = true; return "{}"; },
    },
  );

  const out = await registeredTool.execute({ action: "interactive_review", target: "pending-skill", comment: "looks good" }, {});
  assert.equal(forkCalled, false, "must not auto-refine or auto-promote on interactive_review");
  assert.match(out, /请直接回复您的批示/);
  await assert.rejects(fs.access(path.join(root, "pending-skill", "SKILL.md")), "draft must remain unpromoted");
});

test("P1-2: config validation enforces numeric ranges, strict booleans, reviewModel whitelist, and 0o600 permissions", async (t) => {
  const cfg = await import("../lib/config.js");
  const base = { ...cfg.CONFIG_DEFAULTS };

  for (const bad of [
    { httpPort: -1 },
    { httpPort: 70000 },
    { httpPort: 18890.5 },
    { httpPort: "" },
    { httpPort: null },
    { httpPort: true },
    { minTurnsBetween: 0 },
    { maxChars: 10 },
    { reviewTimeoutSeconds: 1 },
    { staleAfterDays: 20, archiveAfterDays: 10 },
    { enabled: "false" },
    { consolidate: "true" },
    { reviewModel: ["not-object"] },
    { reviewModel: { model: 123 } },
  ]) {
    const r = cfg.validateConfigPatch(bad, base);
    assert.equal(r.ok, false, `must reject ${JSON.stringify(bad)}`);
  }

  assert.equal(cfg.resolveHttpPort({ httpPort: -1 }, {}), cfg.CONFIG_DEFAULTS.httpPort);

  const dshHome = await mkTmp(t, "dsh-p12-");
  const saved = { ...cfg.CONFIG_DEFAULTS };
  const res = cfg.savePersistedConfig(saved, { httpToken: "secret-tok" }, { env: { DSH_HOME: dshHome } });
  assert.equal(res.ok, true);
  const st = await fs.stat(res.file);
  assert.equal(st.mode & 0o777, 0o600, "settings file containing httpToken must be mode 0600");
});

test("P1-3 & P1-7: isSafeSkillName rejects dot/prototype names; archiveSkill distinguishes missing skills and avoids same-second collisions", async (t) => {
  const { adoptSkill } = await import("../lib/usage.js");
  const { discardDraft } = await import("../lib/applier.js");

  for (const bad of [".staging", ".archive", ".evolution_backups", "__proto__", "constructor", "prototype"]) {
    assert.equal(isSafeSkillName(bad), false, `reject ${bad}`);
  }

  const root = await mkTmp(t, "dsh-p13-");
  assert.equal((await adoptSkill(root, "__proto__")).ok, false);
  assert.equal((await archiveSkill(root, ".staging")).moved, false);

  const missing = await archiveSkill(root, "nonexistent-skill");
  assert.equal(missing.moved, false);
  assert.match(missing.error, /does not exist/);
  assert.doesNotMatch(missing.error, /symbolic link/);

  // Same-second repeated discard collision test
  const d1 = path.join(root, ".staging", "repeat-draft");
  await fs.mkdir(d1, { recursive: true });
  await fs.writeFile(path.join(d1, "SKILL.md"), "---\nname: repeat-draft\ndescription: d\n---\n\nv1\n");
  const r1 = await discardDraft(root, "repeat-draft");
  assert.equal(r1.ok, true);

  await fs.mkdir(d1, { recursive: true });
  await fs.writeFile(path.join(d1, "SKILL.md"), "---\nname: repeat-draft\ndescription: d\n---\n\nv2\n");
  const r2 = await discardDraft(root, "repeat-draft");
  assert.equal(r2.ok, true);
  assert.notEqual(r1.archivedPath, r2.archivedPath);
});

test("P1-4, P1-5 & P1-6: consolidation guards protected targets, standalone planTidy blocks symlinks, and promoteDraftWithDirective preflights before LLM", async (t) => {
  const { validateCuratorOps } = await import("../lib/consolidation.js");
  const { planTidy } = await import("../lib/tidy.js");
  const { promoteDraftWithDirective, refineDraftWithComment } = await import("../lib/applier.js");

  // P1-4: protected / existing targets rejected on create & write_file
  const v1 = validateCuratorOps(
    [{ op: "create", target: "agent-experience", frontmatter: { name: "agent-experience", description: "d" }, body: "# x" }],
    { existingNames: new Set() },
  );
  assert.equal(v1.ok, false);
  const v2 = validateCuratorOps(
    [{ op: "write_file", target: "agent-experience", filePath: "references/a.md", body: "x" }],
    { existingNames: new Set(["agent-experience"]) },
  );
  assert.equal(v2.ok, false);

  // P1-5: standalone planTidy rejects symlinked draft SKILL.md identically to preloaded snapshot
  const root = await mkTmp(t, "dsh-p15-");
  const outside = await mkTmp(t, "dsh-p15-out-");
  await fs.writeFile(path.join(outside, "SKILL.md"), `---\nname: ext\ndescription: d\n---\n\n${"x".repeat(300)}\n`);
  await fs.mkdir(path.join(root, ".staging", "sym-draft"), { recursive: true });
  await fs.symlink(path.join(outside, "SKILL.md"), path.join(root, ".staging", "sym-draft", "SKILL.md"));
  const plan = await planTidy(root);
  assert.ok(plan.corrupt.some((c) => c.name === "sym-draft"), "standalone planTidy must not follow symlinked SKILL.md");

  // P1-6: promoteDraftWithDirective preflights user-owned target before invoking LLM
  const root2 = await mkTmp(t, "dsh-p16-");
  await fs.mkdir(path.join(root2, "user-owned-skill"), { recursive: true });
  await fs.writeFile(path.join(root2, "user-owned-skill", "SKILL.md"), "---\nname: user-owned-skill\ndescription: d\n---\n\nhandwritten\n");
  await fs.mkdir(path.join(root2, ".staging", "user-owned-skill"), { recursive: true });
  await fs.writeFile(path.join(root2, ".staging", "user-owned-skill", "SKILL.md"), "---\nname: user-owned-skill\ndescription: d\n---\n\ndraft\n");

  let llmInvoked = false;
  const blocked = await promoteDraftWithDirective(root2, "user-owned-skill", {
    comment: "polish",
    evolveWithComment: true,
    runFork: async () => { llmInvoked = true; return "{}"; },
  });
  assert.equal(blocked.ok, false);
  assert.match(blocked.error, /user-owned/);
  assert.equal(llmInvoked, false, "must fail preflight before wasting LLM call");

  // refineDraftWithComment catches thrown errors from runFork cleanly
  const errRef = await refineDraftWithComment(root2, "user-owned-skill", "polish", async () => {
    throw new Error("fork boom");
  });
  assert.equal(errRef.ok, false);
  assert.match(errRef.error, /fork boom/);
});





