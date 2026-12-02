#!/usr/bin/env node
/**
 * 架构约束自动化门禁（Enforceable Architecture Gate）
 *
 * 将已收敛的架构规范转化为机器可执行检查，防止未来开发重新引入熵增：
 *   1. 扁平打包边界：lib/ 下不建嵌套子目录（对齐 package.json "lib/*.js"），无未登记/孤儿模块
 *   2. 零循环依赖：全模块图（含静态与动态相对 import）必须构成严格 DAG
 *   3. 严格分层依赖：L0 → L1 → L2 → L3 → L4，禁止跨层倒挂、未登记本地导入与适配器互依
 *   4. SSOT 唯一权威来源：安全原语、路径常量、配置默认值/白名单与简报格式化不得重复实现
 *   5. 配置与打包契约同步：CONFIG_DEFAULTS ↔ index.js Config ↔ PERSISTED_CONFIG_KEYS ↔ package.json
 *   6. UI 契约强同步与语法校验：lib/ui-contract.js ↔ lib/mobile-page.js (<script> 可解析) ↔ client.js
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

  // Layer 1 · 配置、存储、遥测、纯解析引擎与静态壳视图
  "lib/config.js": 1,
  "lib/ledger.js": 1,
  "lib/usage.js": 1,
  "lib/collector.js": 1,
  "lib/synthesizer.js": 1,
  "lib/mobile-page.js": 1,

  // Layer 2 · 核心业务用例、读模型与复盘编排
  "lib/reflector.js": 2,
  "lib/applier.js": 2,
  "lib/consolidation.js": 2,
  "lib/tidy.js": 2,
  "lib/status.js": 2,
  "lib/review-runner.js": 2,

  // Layer 3 · 传输层与宿主适配
  "lib/http-api.js": 3,
  "lib/commands.js": 3,

  // Layer 4 · 插件装配入口（任何 lib/* 不得反向依赖 index.js）
  "index.js": 4,
};

/** 额外的定向边界约束（同层或特定模块隔离）。 */
const FORBIDDEN_EDGES = [
  ["lib/commands.js", "lib/http-api.js", "commands adapter must not depend on HTTP transport adapter"],
  ["lib/http-api.js", "lib/commands.js", "HTTP transport adapter must not depend on commands adapter"],
  ["lib/config.js", "lib/ledger.js", "config SSOT must stay below storage engines"],
  ["lib/config.js", "lib/usage.js", "config SSOT must stay below storage engines"],
  ["lib/config.js", "lib/collector.js", "config SSOT must stay below collector"],
  ["lib/config.js", "lib/synthesizer.js", "config SSOT must stay below synthesizer"],
  ["lib/config.js", "lib/mobile-page.js", "config SSOT must not depend on mobile-page"],
  ["lib/review-runner.js", "lib/consolidation.js", "review-runner must not re-wrap consolidation"],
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

const REGEX_PREV_KEYWORDS = new Set([
  "return", "throw", "case", "in", "instanceof", "typeof", "void", "delete",
  "await", "yield", "of", "new", "else", "do",
]);
const REGEX_PREV_PUNCT = new Set([
  "(", "[", "{", "${", ",", ";", ":", "=", "?", "!", "&", "|", "^", "~", "+", "-", "*", "%", "<", ">",
]);

/**
 * 轻量词法扫描器：跳过单/多行注释与正则字面量，准确处理单双引号字符串与嵌套模板字面量 `${...}`，
 * 产出的 token 流仅包含真实语法词元，绝不被注释、正则或字符串内的伪代码误导。
 */
function tokenizeJs(code) {
  const tokens = [];
  const templateBraceStack = [];
  let i = 0;
  const n = code.length;

  const canStartRegex = () => {
    const prev = tokens[tokens.length - 1];
    if (!prev) return true;
    if (prev.type === "word") return REGEX_PREV_KEYWORDS.has(prev.value);
    if (prev.type === "punct") return REGEX_PREV_PUNCT.has(prev.value);
    return false;
  };

  const scanTemplateTail = () => {
    let chunk = "";
    while (i < n) {
      const c = code[i];
      if (c === "\\" && i + 1 < n) {
        chunk += c + code[i + 1];
        i += 2;
        continue;
      }
      if (c === "`") {
        tokens.push({ type: "template", value: chunk });
        i += 1;
        return;
      }
      if (c === "$" && code[i + 1] === "{") {
        tokens.push({ type: "template", value: chunk });
        tokens.push({ type: "punct", value: "${" });
        templateBraceStack.push(0);
        i += 2;
        return;
      }
      chunk += c;
      i += 1;
    }
  };

  while (i < n) {
    const ch = code[i];
    const next = code[i + 1];

    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
      i += 1;
      continue;
    }
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < n && code[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < n && !(code[i] === "*" && code[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }
    if (ch === "/" && canStartRegex()) {
      let body = "/";
      i += 1;
      let inClass = false;
      while (i < n) {
        const c = code[i];
        body += c;
        if (c === "\\" && i + 1 < n) {
          i += 1;
          body += code[i];
        } else if (c === "[") {
          inClass = true;
        } else if (c === "]") {
          inClass = false;
        } else if (c === "/" && !inClass) {
          i += 1;
          break;
        }
        i += 1;
      }
      while (i < n && /[a-z]/i.test(code[i])) {
        body += code[i];
        i += 1;
      }
      tokens.push({ type: "regex", value: body });
      continue;
    }
    if (ch === "'" || ch === '"') {
      const quote = ch;
      let val = "";
      i += 1;
      while (i < n) {
        const c = code[i];
        if (c === "\\" && i + 1 < n) {
          val += code[i + 1];
          i += 2;
          continue;
        }
        if (c === quote) {
          i += 1;
          break;
        }
        val += c;
        i += 1;
      }
      tokens.push({ type: "string", value: val });
      continue;
    }
    if (ch === "`") {
      i += 1;
      scanTemplateTail();
      continue;
    }
    if (ch === "{" && templateBraceStack.length > 0) {
      templateBraceStack[templateBraceStack.length - 1] += 1;
      tokens.push({ type: "punct", value: "{" });
      i += 1;
      continue;
    }
    if (ch === "}" && templateBraceStack.length > 0) {
      const depth = templateBraceStack[templateBraceStack.length - 1];
      if (depth === 0) {
        templateBraceStack.pop();
        tokens.push({ type: "punct", value: "}" });
        i += 1;
        scanTemplateTail();
        continue;
      }
      templateBraceStack[templateBraceStack.length - 1] = depth - 1;
      tokens.push({ type: "punct", value: "}" });
      i += 1;
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let word = ch;
      i += 1;
      while (i < n && /[A-Za-z0-9_$]/.test(code[i])) {
        word += code[i];
        i += 1;
      }
      tokens.push({ type: "word", value: word });
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let num = ch;
      i += 1;
      while (i < n && /[0-9a-fA-FxXoObBn._]/.test(code[i])) {
        num += code[i];
        i += 1;
      }
      tokens.push({ type: "number", value: num });
      continue;
    }
    tokens.push({ type: "punct", value: ch });
    i += 1;
  }
  return tokens;
}

/** 从 token 流中精确提取全部本地相对依赖（单行/多行 import、export ... from 与动态 import()）。 */
function extractModuleImports(relFile, tokens) {
  const dir = path.dirname(relFile);
  const resolveRel = (spec) => path.posix.normalize(path.posix.join(dir === "." ? "" : dir, spec));
  const records = [];

  for (let k = 0; k < tokens.length; k += 1) {
    const tok = tokens[k];
    const prev = tokens[k - 1];
    if (prev?.type === "punct" && prev.value === ".") continue;

    // 1. import 声明或动态 import()
    if (tok.type === "word" && tok.value === "import") {
      const next = tokens[k + 1];
      if (!next || (next.type === "punct" && (next.value === "." || next.value === ":"))) continue;

      // 动态 import(...)
      if (next.type === "punct" && next.value === "(") {
        const arg = tokens[k + 2];
        if (arg?.type === "string") {
          if (arg.value.startsWith(".")) {
            records.push({ kind: "dynamic-import", specifier: arg.value, resolved: resolveRel(arg.value), clause: [] });
          }
        } else {
          records.push({ kind: "dynamic-computed", specifier: "<computed>", resolved: "<computed>", clause: [] });
        }
        continue;
      }

      // 副作用导入: import "./foo.js"
      if (next.type === "string") {
        if (next.value.startsWith(".")) {
          records.push({ kind: "static-import", specifier: next.value, resolved: resolveRel(next.value), clause: [] });
        }
        continue;
      }

      // 常规单行或多行导入: import ... from "./foo.js"
      const clause = [];
      for (let j = k + 1; j < tokens.length; j += 1) {
        const t = tokens[j];
        if (t.type === "punct" && t.value === ";") break;
        if (t.type === "word" && t.value === "from" && tokens[j + 1]?.type === "string") {
          const spec = tokens[j + 1].value;
          if (spec.startsWith(".")) {
            records.push({ kind: "static-import", specifier: spec, resolved: resolveRel(spec), clause });
          }
          k = j + 1;
          break;
        }
        clause.push(t.value);
      }
      continue;
    }

    // 2. re-export: export * [as ns] from "./..." 或 export { ... } from "./..."
    if (tok.type === "word" && tok.value === "export") {
      const next = tokens[k + 1];
      if (!next) continue;
      if (next.type === "punct" && next.value === "*") {
        let j = k + 2;
        if (tokens[j]?.type === "word" && tokens[j].value === "as") j += 2;
        if (tokens[j]?.type === "word" && tokens[j].value === "from" && tokens[j + 1]?.type === "string") {
          const spec = tokens[j + 1].value;
          if (spec.startsWith(".")) {
            records.push({ kind: "re-export", specifier: spec, resolved: resolveRel(spec), clause: ["*"] });
          }
          k = j + 1;
        }
      } else if (next.type === "punct" && next.value === "{") {
        const clause = ["{"];
        for (let j = k + 2; j < tokens.length; j += 1) {
          clause.push(tokens[j].value);
          if (tokens[j].type === "punct" && tokens[j].value === "}") {
            if (tokens[j + 1]?.type === "word" && tokens[j + 1].value === "from" && tokens[j + 2]?.type === "string") {
              const spec = tokens[j + 2].value;
              if (spec.startsWith(".")) {
                records.push({ kind: "re-export", specifier: spec, resolved: resolveRel(spec), clause });
              }
              k = j + 2;
            }
            break;
          }
        }
      }
    }
  }
  return records;
}

// ---- 1. 扁平 lib/*.js 与打包完整性 ----
const libEntries = fs.readdirSync(path.join(ROOT, "lib"), { withFileTypes: true });
const libFiles = libEntries
  .filter((e) => e.isFile() && e.name.endsWith(".js"))
  .map((e) => `lib/${e.name}`)
  .sort();

check("Flat lib/*.js packaging boundary & package.json files whitelist", () => {
  const dirs = libEntries.filter((e) => e.isDirectory()).map((e) => e.name);
  assert.deepEqual(dirs, [], `nested directories under lib/ break package.json "lib/*.js": ${dirs.join(", ")}`);
  const pkg = JSON.parse(readText("package.json"));
  for (const required of ["index.js", "client.js", "lib/*.js"]) {
    assert.ok(pkg.files?.includes(required), `package.json#files missing "${required}"`);
  }
});

check("All backend modules are registered in MODULE_LAYERS (no untracked or deleted entries)", () => {
  const actual = new Set(["index.js", ...libFiles]);
  const expected = new Set(Object.keys(MODULE_LAYERS));
  const untracked = [...actual].filter((f) => !expected.has(f));
  const missing = [...expected].filter((f) => !actual.has(f));
  assert.deepEqual(untracked, [], `unregistered module(s): ${untracked.join(", ")}`);
  assert.deepEqual(missing, [], `missing registered module(s): ${missing.join(", ")}`);
});

// ---- 2. 构建依赖图 & 未登记依赖 / 孤儿模块 / 循环依赖 / 分层边界检查 ----
const moduleTokens = new Map();
const moduleImportRecords = new Map();
const graph = new Map();
for (const mod of Object.keys(MODULE_LAYERS)) {
  const tokens = tokenizeJs(readText(mod));
  const records = extractModuleImports(mod, tokens);
  moduleTokens.set(mod, tokens);
  moduleImportRecords.set(mod, records);
  graph.set(mod, [...new Set(records.map((r) => r.resolved))]);
}

check("All local relative imports resolve to registered modules (no unregistered or computed dynamic imports)", () => {
  const unknown = [];
  for (const [from, deps] of graph.entries()) {
    for (const dep of deps) {
      if (!(dep in MODULE_LAYERS)) unknown.push(`${from} -> ${dep}`);
    }
  }
  assert.deepEqual(unknown, [], `unregistered or computed local import(s):\n  - ${unknown.join("\n  - ")}`);
});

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

check("Strict layered DAG boundaries (L0->L4, mobile-page L0-only, zero cross-adapter edges)", () => {
  const violations = [];
  for (const [from, deps] of graph.entries()) {
    const fromLayer = MODULE_LAYERS[from];
    for (const to of deps) {
      const toLayer = MODULE_LAYERS[to];
      if (toLayer > fromLayer) {
        violations.push(`${from} (L${fromLayer}) -> ${to} (L${toLayer})`);
      }
      if (from === "lib/mobile-page.js" && toLayer > 0) {
        violations.push(`${from} -> ${to} (L${toLayer}): mobile-page may only import Layer 0 modules`);
      }
      for (const [f, t, reason] of FORBIDDEN_EDGES) {
        if (from === f && to === t) violations.push(`${from} -> ${to}: ${reason}`);
      }
    }
  }
  assert.deepEqual(violations, [], `layer violation(s):\n  - ${violations.join("\n  - ")}`);
});

// ---- 3. SSOT 唯一权威来源与配置契约检查 ----
function declaresSymbol(tokens, name, requireExportConst = false) {
  for (let k = 0; k < tokens.length; k += 1) {
    const t = tokens[k];
    if (requireExportConst) {
      if (
        t.type === "word" && t.value === "export" &&
        tokens[k + 1]?.type === "word" && tokens[k + 1].value === "const" &&
        tokens[k + 2]?.type === "word" && tokens[k + 2].value === name &&
        tokens[k + 3]?.type === "punct" && tokens[k + 3].value === "="
      ) {
        return true;
      }
      continue;
    }
    // function name(
    if (
      t.type === "word" && t.value === "function" &&
      tokens[k + 1]?.type === "word" && tokens[k + 1].value === name &&
      tokens[k + 2]?.type === "punct" && tokens[k + 2].value === "("
    ) {
      return true;
    }
    // const|let|var name =
    if (
      t.type === "word" && (t.value === "const" || t.value === "let" || t.value === "var") &&
      tokens[k + 1]?.type === "word" && tokens[k + 1].value === name &&
      tokens[k + 2]?.type === "punct" && tokens[k + 2].value === "="
    ) {
      return true;
    }
  }
  return false;
}

check("Canonical security, config, and domain definitions have exactly one backend owner", () => {
  const backendFiles = ["index.js", ...libFiles];
  const singleOwnerRules = [
    ["isSafeSkillName", "lib/fs-guard.js", false],
    ["pathInsideNoSymlink", "lib/fs-guard.js", false],
    ["atomicWriteFile", "lib/fs-guard.js", false],
    ["isLoopbackHost", "lib/config.js", false],
    ["validateConfigPatch", "lib/config.js", false],
    ["CONFIG_DEFAULTS", "lib/config.js", true],
    ["PERSISTED_CONFIG_KEYS", "lib/config.js", true],
    ["formatBriefMarkdown", "lib/commands.js", false],
    ["buildStatusSnapshot", "lib/status.js", false],
    ["refineDraftWithComment", "lib/applier.js", false],
  ];
  const dupes = [];
  for (const [label, owner, requireExportConst] of singleOwnerRules) {
    const owners = backendFiles.filter((f) => declaresSymbol(moduleTokens.get(f), label, requireExportConst));
    if (owners.length !== 1 || owners[0] !== owner) {
      dupes.push(`${label} expected owner [${owner}], found [${owners.join(", ")}]`);
    }
  }
  assert.deepEqual(dupes, [], `SSOT ownership violation(s):\n  - ${dupes.join("\n  - ")}`);
});

check("Magic state/directory path literals are centralized in lib/fs-guard.js (single & double quotes)", () => {
  const magicLiterals = new Set([".staging", ".archive", ".last_review.json", ".throttle.json", ".briefing.json"]);
  const backendFiles = ["index.js", ...libFiles].filter((f) => f !== "lib/fs-guard.js");
  const hits = [];
  for (const f of backendFiles) {
    for (const tok of moduleTokens.get(f)) {
      if ((tok.type === "string" || tok.type === "template") && magicLiterals.has(tok.value)) {
        hits.push(`${f} contains literal "${tok.value}"`);
      }
    }
  }
  assert.deepEqual(hits, [], `magic path literal(s) outside lib/fs-guard.js:\n  - ${hits.join("\n  - ")}`);
});

check("index.js only imports registerEvolutionHttp from lib/http-api.js (no inverted or namespace imports)", () => {
  const httpImports = (moduleImportRecords.get("index.js") ?? []).filter((r) => r.resolved === "lib/http-api.js");
  assert.equal(httpImports.length, 1, `expected exactly 1 import from ./lib/http-api.js, found ${httpImports.length}`);
  assert.equal(httpImports[0].kind, "static-import", `index.js must statically import ./lib/http-api.js, got ${httpImports[0].kind}`);
  const normalizedClause = httpImports[0].clause.filter((t) => t !== ",");
  assert.deepEqual(
    normalizedClause,
    ["{", "registerEvolutionHttp", "}"],
    `index.js must only import { registerEvolutionHttp } from ./lib/http-api.js, got: ${httpImports[0].clause.join(" ")}`,
  );
});

const configMod = await import("../lib/config.js");
check("CONFIG_DEFAULTS, PERSISTED_CONFIG_KEYS, index.js Config schema, and cordis.patch.yml stay in sync", () => {
  const idxTokens = moduleTokens.get("index.js");
  const patchSrc = readText("cordis.patch.yml");
  const defaultKeys = Object.keys(configMod.CONFIG_DEFAULTS);
  for (const key of configMod.PERSISTED_CONFIG_KEYS) {
    assert.ok(defaultKeys.includes(key), `PERSISTED_CONFIG_KEYS key "${key}" missing from CONFIG_DEFAULTS`);
  }
  // 从 token 流中定位 `export const Config = z.object({ ... })` 并收集顶层属性键
  let schemaStart = -1;
  for (let k = 0; k < idxTokens.length - 8; k += 1) {
    if (
      idxTokens[k].value === "export" &&
      idxTokens[k + 1].value === "const" &&
      idxTokens[k + 2].value === "Config" &&
      idxTokens[k + 3].value === "=" &&
      idxTokens[k + 4].value === "z" &&
      idxTokens[k + 5].value === "." &&
      idxTokens[k + 6].value === "object" &&
      idxTokens[k + 7].value === "(" &&
      idxTokens[k + 8].value === "{"
    ) {
      schemaStart = k + 9;
      break;
    }
  }
  assert.ok(schemaStart >= 0, "index.js Config z.object schema not found");
  const schemaKeys = new Set();
  let braceDepth = 1;
  for (let k = schemaStart; k < idxTokens.length && braceDepth > 0; k += 1) {
    const t = idxTokens[k];
    if (t.type === "punct" && t.value === "{") braceDepth += 1;
    else if (t.type === "punct" && t.value === "}") braceDepth -= 1;
    else if (braceDepth === 1 && t.type === "word" && idxTokens[k + 1]?.type === "punct" && idxTokens[k + 1].value === ":") {
      schemaKeys.add(t.value);
    }
  }
  for (const key of defaultKeys) {
    assert.ok(schemaKeys.has(key), `index.js Config schema missing key "${key}"`);
  }
  for (const key of ["enabled", "httpEnabled", "httpHost", "httpPort", "httpToken"]) {
    assert.ok(new RegExp(`\\b${key}\\s*:`).test(patchSrc), `cordis.patch.yml missing key "${key}"`);
  }
});

// ---- 4. UI 契约跨端零漂移与移动端脚本语法校验 ----
const uiContract = await import("../lib/ui-contract.js");
const mobilePage = await import("../lib/mobile-page.js");

check("lib/mobile-page.js embeds canonical lib/ui-contract.js contract, motion tokens, and valid JS <script>", () => {
  assert.ok(
    mobilePage.MOBILE_HTML.includes(uiContract.serializeUiContractForScript()),
    "MOBILE_HTML must embed serializeUiContractForScript() verbatim",
  );
  for (const value of Object.values(uiContract.MOTION_TOKENS)) {
    assert.ok(mobilePage.MOBILE_HTML.includes(value), `MOBILE_HTML missing motion token value: ${value}`);
  }
  const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(mobilePage.MOBILE_HTML);
  assert.ok(scriptMatch, "MOBILE_HTML missing inline <script> block");
  // 解析语法检查：确保嵌入 UI_CONTRACT 后的完整脚本可无语法错误编译
  new Function(scriptMatch[1]);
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
