#!/usr/bin/env node
/**
 * 架构约束自动化门禁（Enforceable Architecture Gate）
 *
 * 将已收敛的架构规范转化为机器可执行检查，防止未来开发重新引入熵增：
 *   1. 扁平打包边界：lib/ 下不建嵌套子目录（对齐 package.json "lib/*.js"），无未登记/孤儿模块
 *   2. 零循环依赖：全模块图必须构成严格 DAG
 *   3. 严格分层依赖：L0 → L1 → L2 → L3，禁止跨层倒挂与适配器互依
 *   4. SSOT 唯一权威来源：安全原语、路径常量、配置白名单与简报格式化不得重复实现
 *   5. UI 契约强同步：lib/ui-contract.js ↔ lib/mobile-page.js ↔ client.js 逐字段一致
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));

/** 权威分层表：数字越小越底层，模块只能依赖 <= 自身层级的模块。 */
const MODULE_LAYERS = {
  // Layer 0 · 纯领域基础与共享契约
  "lib/fs-guard.js": 0,
  "lib/provenance.js": 0,
  "lib/prompts.js": 0,
  "lib/gatekeeper.js": 0,
  "lib/ui-contract.js": 0,

  // Layer 1 · 配置、存储、遥测与纯解析引擎
  "lib/config.js": 1,
  "lib/ledger.js": 1,
  "lib/usage.js": 1,
  "lib/collector.js": 1,
  "lib/synthesizer.js": 1,

  // Layer 2 · 核心业务用例、读模型与复盘编排
  "lib/reflector.js": 2,
  "lib/applier.js": 2,
  "lib/consolidation.js": 2,
  "lib/tidy.js": 2,
  "lib/status.js": 2,
  "lib/review-runner.js": 2,

  // Layer 3 · 传输层与宿主适配
  "lib/mobile-page.js": 3,
  "lib/http-api.js": 3,
  "lib/commands.js": 3,
  "index.js": 3,
};

/** 额外的定向边界约束（同层或特定适配器隔离）。 */
const FORBIDDEN_EDGES = [
  ["lib/commands.js", "lib/http-api.js", "commands adapter must not depend on HTTP transport adapter"],
  ["lib/http-api.js", "lib/commands.js", "HTTP transport adapter must not depend on commands adapter"],
  ["lib/mobile-page.js", "lib/http-api.js", "mobile-page view must not depend on HTTP adapter"],
  ["lib/mobile-page.js", "lib/status.js", "mobile-page static view must only depend on Layer 0 ui-contract"],
  ["lib/config.js", "lib/ledger.js", "config SSOT must stay below storage engines"],
  ["lib/config.js", "lib/usage.js", "config SSOT must stay below storage engines"],
  ["lib/config.js", "lib/collector.js", "config SSOT must stay below collector"],
];

const failures = [];
const checks = [];

function check(name, fn) {
  try {
    fn();
    checks.push({ name, ok: true });
  } catch (err) {
    checks.push({ name, ok: false, error: err?.message ?? String(err) });
    failures.push(`${name}: ${err?.message ?? err}`);
  }
}

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function stripComments(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:\\])\/\/.*$/gm, "$1");
}

/** 提取 ESM 相对导入与重导出目标（返回仓库相对 POSIX 路径）。 */
function extractLocalDeps(relFile) {
  const src = stripComments(readText(relFile));
  const dir = path.dirname(relFile);
  const deps = new Set();
  const re = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?["'](\.[^"']+)["']/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const resolved = path.posix.normalize(path.posix.join(dir === "." ? "" : dir, m[1]));
    deps.add(resolved);
  }
  return [...deps];
}

// ---- 1. 扁平 lib/*.js 与模块登记完整性 ----
const libEntries = fs.readdirSync(path.join(ROOT, "lib"), { withFileTypes: true });
const libFiles = libEntries
  .filter((e) => e.isFile() && e.name.endsWith(".js"))
  .map((e) => `lib/${e.name}`)
  .sort();

check("Flat lib/*.js packaging boundary (no nested directories under lib/)", () => {
  const dirs = libEntries.filter((e) => e.isDirectory()).map((e) => e.name);
  assert.deepEqual(dirs, [], `nested directories under lib/ break package.json "lib/*.js": ${dirs.join(", ")}`);
});

check("All backend modules are registered in MODULE_LAYERS (no untracked or deleted entries)", () => {
  const actual = new Set(["index.js", ...libFiles]);
  const expected = new Set(Object.keys(MODULE_LAYERS));
  const untracked = [...actual].filter((f) => !expected.has(f));
  const missing = [...expected].filter((f) => !actual.has(f));
  assert.deepEqual(untracked, [], `unregistered module(s): ${untracked.join(", ")}`);
  assert.deepEqual(missing, [], `missing registered module(s): ${missing.join(", ")}`);
});

// ---- 2. 构建依赖图 & 循环依赖 / 孤儿模块 / 分层边界检查 ----
const graph = new Map();
for (const mod of Object.keys(MODULE_LAYERS)) {
  graph.set(mod, extractLocalDeps(mod));
}

check("All lib/*.js modules are reachable from index.js (zero orphan modules)", () => {
  const visited = new Set();
  const stack = ["index.js"];
  while (stack.length) {
    const cur = stack.pop();
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const dep of graph.get(cur) ?? []) stack.push(dep);
  }
  const orphans = libFiles.filter((f) => !visited.has(f));
  assert.deepEqual(orphans, [], `orphan module(s) unreachable from index.js: ${orphans.join(", ")}`);
});

check("Zero circular dependencies across the module graph", () => {
  const color = new Map(); // 0=unvisited, 1=visiting, 2=done
  const trail = [];
  const visit = (node) => {
    color.set(node, 1);
    trail.push(node);
    for (const dep of graph.get(node) ?? []) {
      if (!graph.has(dep)) continue;
      const c = color.get(dep) ?? 0;
      if (c === 1) {
        const idx = trail.indexOf(dep);
        throw new Error(`cycle detected: ${[...trail.slice(idx), dep].join(" -> ")}`);
      }
      if (c === 0) visit(dep);
    }
    trail.pop();
    color.set(node, 2);
  };
  for (const mod of graph.keys()) {
    if ((color.get(mod) ?? 0) === 0) visit(mod);
  }
});

check("Strict layered DAG boundaries (no upward imports or forbidden cross-adapter edges)", () => {
  const violations = [];
  for (const [from, deps] of graph.entries()) {
    const fromLayer = MODULE_LAYERS[from];
    for (const to of deps) {
      if (!(to in MODULE_LAYERS)) continue;
      const toLayer = MODULE_LAYERS[to];
      if (toLayer > fromLayer) {
        violations.push(`${from} (L${fromLayer}) -> ${to} (L${toLayer})`);
      }
      for (const [f, t, reason] of FORBIDDEN_EDGES) {
        if (from === f && to === t) violations.push(`${from} -> ${to}: ${reason}`);
      }
    }
  }
  assert.deepEqual(violations, [], `layer violation(s):\n  - ${violations.join("\n  - ")}`);
});

// ---- 3. SSOT 唯一权威来源检查 ----
check("Canonical security & helper definitions have exactly one backend owner", () => {
  const backendFiles = ["index.js", ...libFiles];
  const singleOwnerRules = [
    ["function isSafeSkillName(", "lib/fs-guard.js"],
    ["function pathInsideNoSymlink(", "lib/fs-guard.js"],
    ["function isLoopbackHost(", "lib/config.js"],
    ["function formatBriefMarkdown(", "lib/commands.js"],
    ["function buildStatusSnapshot(", "lib/status.js"],
    ["function refineDraftWithComment(", "lib/applier.js"],
  ];
  const dupes = [];
  for (const [sig, owner] of singleOwnerRules) {
    const owners = backendFiles.filter((f) => stripComments(readText(f)).includes(sig));
    if (owners.length !== 1 || owners[0] !== owner) {
      dupes.push(`${sig} expected owner [${owner}], found [${owners.join(", ")}]`);
    }
  }
  assert.deepEqual(dupes, [], `SSOT ownership violation(s):\n  - ${dupes.join("\n  - ")}`);
});

check("Magic state/directory path literals are centralized in lib/fs-guard.js", () => {
  const magicLiterals = ['".staging"', '".archive"', '".last_review.json"', '".throttle.json"', '".briefing.json"'];
  const backendFiles = ["index.js", ...libFiles].filter((f) => f !== "lib/fs-guard.js");
  const hits = [];
  for (const f of backendFiles) {
    const src = stripComments(readText(f));
    for (const lit of magicLiterals) {
      if (src.includes(lit)) hits.push(`${f} contains literal ${lit}`);
    }
  }
  assert.deepEqual(hits, [], `magic path literal(s) outside lib/fs-guard.js:\n  - ${hits.join("\n  - ")}`);
});

check("index.js only imports registerEvolutionHttp from lib/http-api.js (no inverted domain imports)", () => {
  const idxSrc = stripComments(readText("index.js"));
  const m = /import\s*\{([^}]+)\}\s*from\s*["']\.\/lib\/http-api\.js["']/.exec(idxSrc);
  assert.ok(m, "index.js should import registerEvolutionHttp from ./lib/http-api.js");
  const names = m[1]
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  assert.deepEqual(names, ["registerEvolutionHttp"], `index.js must only import registerEvolutionHttp, got: ${names.join(", ")}`);
});

// ---- 4. UI 契约跨端零漂移同步校验 ----
const uiContract = await import("../lib/ui-contract.js");
const mobilePage = await import("../lib/mobile-page.js");

check("lib/mobile-page.js embeds canonical lib/ui-contract.js contract and motion tokens", () => {
  assert.ok(
    mobilePage.MOBILE_HTML.includes(uiContract.serializeUiContractForScript()),
    "MOBILE_HTML must embed serializeUiContractForScript() verbatim",
  );
  for (const value of Object.values(uiContract.MOTION_TOKENS)) {
    assert.ok(mobilePage.MOBILE_HTML.includes(value), `MOBILE_HTML missing motion token value: ${value}`);
  }
});

check("client.js @ui-contract-sync block matches lib/ui-contract.js field-for-field", () => {
  const clientSrc = readText("client.js");
  const m = /\/\/ @ui-contract-sync:start[^\n]*\n\s*const UI_CONTRACT = (\{[\s\S]*?\});\s*\n\s*\/\/ @ui-contract-sync:end/.exec(
    clientSrc,
  );
  assert.ok(m, "client.js is missing the // @ui-contract-sync block");
  const parsed = new Function(`return (${m[1]});`)();
  assert.deepEqual(parsed, {
    motion: uiContract.MOTION_TOKENS,
    quickIdeas: uiContract.QUICK_IDEAS,
    actionLabels: uiContract.LEDGER_ACTION_LABELS,
    reviewStatusLabels: uiContract.REVIEW_STATUS_LABELS,
    errorFallback: uiContract.FRIENDLY_ERROR_FALLBACK,
    errorRules: uiContract.FRIENDLY_ERROR_RULES,
  });
});

// ---- 输出报告 ----
console.log("DSH Evolution 架构门禁检查\n" + "=".repeat(72));
for (const c of checks) {
  console.log(`${c.ok ? "✅" : "❌"} ${c.name}`);
  if (!c.ok) console.log(`   └ ${c.error}`);
}
console.log("=".repeat(72));
console.log(`通过: ${checks.filter((c) => c.ok).length}/${checks.length}`);

if (failures.length) {
  process.exitCode = 1;
} else {
  console.log("🎉 架构约束全部通过");
}
