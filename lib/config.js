/**
 * 配置权威来源与持久化（Config SSOT）
 *
 * 集中管理全部插件配置：
 *   - 默认值（CONFIG_DEFAULTS）
 *   - 持久化白名单（PERSISTED_CONFIG_KEYS，load/save 共享同一份）
 *   - 数值字段与校验规则（validateConfigPatch）
 *   - 回环地址判定（isLoopbackHost）与路径解析（resolveSkillsRoot / resolveStateDir）
 *   - 环境变量覆盖（DSH_EVOLUTION_*）
 *   - 原子持久化（atomicWriteFileSync）与公开脱敏投影（toPublicConfig）
 */

import fs from "node:fs";
import { isIP } from "node:net";
import os from "node:os";
import path from "node:path";
import { atomicWriteFileSync } from "./fs-guard.js";

export const SETTINGS_FILENAME = "dsh-evolution-settings.json";
export const LEGACY_SETTINGS_FILENAME = "skill-evolution-settings.json";

export const CONFIG_DEFAULTS = Object.freeze({
  enabled: false,
  httpEnabled: true,
  httpHost: "127.0.0.1",
  httpPort: 18890,
  httpToken: "",
  skillsRoot: "",
  mode: "draft",
  minTurnsBetween: 1,
  minMinutesBetween: 2,
  maxMessages: 24,
  maxChars: 24000,
  reviewTimeoutSeconds: 180,
  reviewModel: Object.freeze({ provider: "", model: "", reasoningEffort: "" }),
  curatorEnabled: true,
  consolidate: false,
  consolidateDryRun: true,
  staleAfterDays: 14,
  archiveAfterDays: 30,
});

/** UI 可读写并持久化到 dsh-evolution-settings.json 的权威字段白名单。 */
export const PERSISTED_CONFIG_KEYS = Object.freeze([
  "enabled",
  "httpEnabled",
  "httpHost",
  "httpPort",
  "httpToken",
  "mode",
  "minTurnsBetween",
  "minMinutesBetween",
  "maxMessages",
  "maxChars",
  "reviewTimeoutSeconds",
  "curatorEnabled",
  "consolidate",
  "consolidateDryRun",
  "staleAfterDays",
  "archiveAfterDays",
]);

/** 需要校验为有限数值的配置字段。 */
export const NUMERIC_CONFIG_KEYS = Object.freeze([
  "httpPort",
  "minTurnsBetween",
  "minMinutesBetween",
  "maxMessages",
  "maxChars",
  "reviewTimeoutSeconds",
  "staleAfterDays",
  "archiveAfterDays",
]);

export function isLoopbackHost(host) {
  const s = String(host ?? "").trim();
  if (!s) return false;
  if (s.toLowerCase() === "localhost") return true;
  if (isIP(s) === 4) return s.startsWith("127.");
  if (isIP(s) === 6) {
    try {
      return new URL(`http://[${s}]/`).hostname === "[::1]";
    } catch {
      return false;
    }
  }
  return false;
}

export function resolveDshHome(env = process.env) {
  return env.DSH_HOME || path.join(os.homedir(), ".dsh");
}

export function resolveStateDir(env = process.env) {
  return path.join(resolveDshHome(env), "state");
}

export function resolveSkillsRoot(config, env = process.env) {
  if (config?.skillsRoot && String(config.skillsRoot).trim()) {
    return path.resolve(String(config.skillsRoot).trim());
  }
  return path.join(resolveDshHome(env), "skills");
}

const NUMERIC_CONSTRAINTS = Object.freeze({
  httpPort: { min: 0, max: 65535, integer: true },
  minTurnsBetween: { min: 1, max: 1000, integer: true },
  minMinutesBetween: { min: 0, max: 1440, integer: false },
  maxMessages: { min: 1, max: 500, integer: true },
  maxChars: { min: 500, max: 500000, integer: true },
  reviewTimeoutSeconds: { min: 5, max: 3600, integer: true },
  staleAfterDays: { min: 1, max: 3650, integer: true },
  archiveAfterDays: { min: 1, max: 3650, integer: true },
});

const STRICT_BOOLEAN_KEYS = Object.freeze(["enabled", "curatorEnabled", "consolidate", "consolidateDryRun"]);
const REVIEW_MODEL_KEYS = Object.freeze(["provider", "model", "reasoningEffort"]);

export function resolveHttpPort(config, env = process.env) {
  if (env.DSH_EVOLUTION_PORT !== undefined && env.DSH_EVOLUTION_PORT !== "") {
    const port = Number(env.DSH_EVOLUTION_PORT);
    if (Number.isInteger(port) && port >= 0 && port <= 65535) return port;
  }
  const configured = Number(config?.httpPort);
  if (Number.isInteger(configured) && configured >= 0 && configured <= 65535) return configured;
  return CONFIG_DEFAULTS.httpPort;
}

/** 过滤并规范化 reviewModel 字段（仅保留白名单字符串键，防原型污染或数组注入）。 */
function sanitizeReviewModel(raw, base = CONFIG_DEFAULTS.reviewModel) {
  const next = {
    provider: String(base?.provider ?? ""),
    model: String(base?.model ?? ""),
    reasoningEffort: String(base?.reasoningEffort ?? ""),
  };
  for (const key of REVIEW_MODEL_KEYS) {
    if (Object.hasOwn(raw, key) && typeof raw[key] === "string") {
      next[key] = raw[key];
    }
  }
  return next;
}

/** 按白名单将 patch 合并到配置对象（原地更新，供运行时热生效）。 */
export function applyConfigPatch(config, patch) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return config;
  for (const key of PERSISTED_CONFIG_KEYS) {
    if (Object.hasOwn(patch, key) && patch[key] !== undefined) config[key] = patch[key];
  }
  if (patch.reviewModel && typeof patch.reviewModel === "object" && !Array.isArray(patch.reviewModel)) {
    config.reviewModel = sanitizeReviewModel(patch.reviewModel, config.reviewModel);
  }
  return config;
}

/** 从 DSH state 目录读回 UI 保存过的配置（兼容更名前的文件名）。 */
export function loadPersistedConfig(config, env = process.env) {
  try {
    const stateDir = resolveStateDir(env);
    const file = [
      path.join(stateDir, SETTINGS_FILENAME),
      path.join(stateDir, LEGACY_SETTINGS_FILENAME),
    ].find((candidate) => fs.existsSync(candidate));
    if (!file) return false;
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return false;
    applyConfigPatch(config, saved);
    return true;
  } catch {
    /* 损坏的配置文件忽略 */
    return false;
  }
}

/** 将 patch 应用到 config 并以 0o600 权限原子写入 dsh-evolution-settings.json（含 httpToken）。 */
export function savePersistedConfig(config, patch, { env = process.env, logger = null } = {}) {
  applyConfigPatch(config, patch);
  try {
    const file = path.join(resolveStateDir(env), SETTINGS_FILENAME);
    atomicWriteFileSync(file, JSON.stringify(config, null, 2), { encoding: "utf8", mode: 0o600 });
    return { ok: true, file };
  } catch (error) {
    logger?.warn?.(`[dsh-evolution] failed to persist settings: ${error?.message ?? error}`);
    return { ok: false, error: String(error?.message ?? error) };
  }
}

/** 用 DSH_EVOLUTION_* 环境变量覆盖配置。 */
export function applyEnvOverrides(config, env = process.env) {
  if (env.DSH_EVOLUTION_SKILLS_ROOT) config.skillsRoot = env.DSH_EVOLUTION_SKILLS_ROOT;
  if (env.DSH_EVOLUTION_HOST) config.httpHost = env.DSH_EVOLUTION_HOST;
  if (env.DSH_EVOLUTION_TOKEN) config.httpToken = env.DSH_EVOLUTION_TOKEN;
  if (env.DSH_EVOLUTION_PORT) {
    const port = Number(env.DSH_EVOLUTION_PORT);
    if (Number.isInteger(port) && port >= 0 && port <= 65535) config.httpPort = port;
  }
  return config;
}

/**
 * 校验并规范化外部（HTTP / UI）提交的配置补丁。
 * 强制约束：数值范围与整型校验、布尔类型校验、reviewModel 白名单、非回环监听必设令牌。
 */
export function validateConfigPatch(raw, currentConfig = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "配置数据必须是 JSON 对象" };
  }
  const patch = {};

  if (Object.hasOwn(raw, "httpEnabled") && raw.httpEnabled !== undefined) {
    if (typeof raw.httpEnabled === "boolean") patch.httpEnabled = raw.httpEnabled;
    else if (raw.httpEnabled === 0 || raw.httpEnabled === 1) patch.httpEnabled = Boolean(raw.httpEnabled);
    else return { ok: false, error: "参数 httpEnabled 必须是布尔值" };
  }
  for (const boolKey of STRICT_BOOLEAN_KEYS) {
    if (Object.hasOwn(raw, boolKey) && raw[boolKey] !== undefined) {
      if (typeof raw[boolKey] !== "boolean") {
        return { ok: false, error: `参数 ${boolKey} 必须是布尔值` };
      }
      patch[boolKey] = raw[boolKey];
    }
  }
  if (Object.hasOwn(raw, "httpHost") && raw.httpHost !== undefined) {
    if (typeof raw.httpHost !== "string") return { ok: false, error: "参数 httpHost 必须是字符串" };
    patch.httpHost = raw.httpHost.trim();
  }
  if (Object.hasOwn(raw, "httpToken") && raw.httpToken !== undefined) {
    if (typeof raw.httpToken !== "string") return { ok: false, error: "参数 httpToken 必须是字符串" };
    patch.httpToken = raw.httpToken.trim();
  }

  for (const numKey of NUMERIC_CONFIG_KEYS) {
    if (Object.hasOwn(raw, numKey) && raw[numKey] !== undefined) {
      const val = raw[numKey];
      if (val === null || val === "" || typeof val === "boolean" || (typeof val === "string" && !val.trim())) {
        return { ok: false, error: `参数 ${numKey} 必须是有效数字` };
      }
      const n = Number(val);
      const spec = NUMERIC_CONSTRAINTS[numKey];
      if (!Number.isFinite(n) || (spec.integer && !Number.isInteger(n)) || n < spec.min || n > spec.max) {
        return { ok: false, error: `参数 ${numKey} 必须是有效数字（范围 ${spec.min}..${spec.max}）` };
      }
      patch[numKey] = n;
    }
  }

  if (patch.staleAfterDays !== undefined || patch.archiveAfterDays !== undefined) {
    const nextStale = patch.staleAfterDays ?? currentConfig.staleAfterDays ?? CONFIG_DEFAULTS.staleAfterDays;
    const nextArchive = patch.archiveAfterDays ?? currentConfig.archiveAfterDays ?? CONFIG_DEFAULTS.archiveAfterDays;
    if (nextArchive < nextStale) {
      return { ok: false, error: "参数 archiveAfterDays 不能小于 staleAfterDays" };
    }
  }

  if (Object.hasOwn(raw, "mode") && raw.mode !== undefined) {
    if (raw.mode !== "draft" && raw.mode !== "apply") {
      return { ok: false, error: "参数 mode 必须是 draft 或 apply" };
    }
    patch.mode = raw.mode;
  }

  if (Object.hasOwn(raw, "reviewModel") && raw.reviewModel !== undefined) {
    if (!raw.reviewModel || typeof raw.reviewModel !== "object" || Array.isArray(raw.reviewModel)) {
      return { ok: false, error: "参数 reviewModel 必须是对象" };
    }
    const cleanModel = {};
    for (const key of REVIEW_MODEL_KEYS) {
      if (Object.hasOwn(raw.reviewModel, key) && raw.reviewModel[key] !== undefined) {
        if (typeof raw.reviewModel[key] !== "string") {
          return { ok: false, error: `参数 reviewModel.${key} 必须是字符串` };
        }
        cleanModel[key] = raw.reviewModel[key].trim();
      }
    }
    patch.reviewModel = cleanModel;
  }

  if (
    patch.httpHost !== undefined ||
    patch.httpToken !== undefined ||
    (patch.httpEnabled !== undefined && patch.httpEnabled !== false)
  ) {
    const nextEnabled = patch.httpEnabled !== undefined ? patch.httpEnabled : currentConfig.httpEnabled !== false;
    const nextHost = String(
      patch.httpHost !== undefined ? patch.httpHost : (currentConfig.httpHost ?? CONFIG_DEFAULTS.httpHost),
    ).trim();
    const nextToken = String(
      patch.httpToken !== undefined ? patch.httpToken : (currentConfig.httpToken ?? ""),
    ).trim();
    if (nextEnabled && (!nextHost || !isLoopbackHost(nextHost)) && !nextToken) {
      return { ok: false, error: "非本机回环地址监听必须设置访问令牌" };
    }
  }
  return { ok: true, patch };
}

/** 构造对外公开配置投影（隐藏 httpToken 明文，仅暴露 httpTokenSet）。 */
export function toPublicConfig(config, skillsRoot) {
  return {
    enabled: config.enabled,
    mode: config.mode,
    skillsRoot,
    httpEnabled: config.httpEnabled !== false,
    httpHost: config.httpHost ?? CONFIG_DEFAULTS.httpHost,
    httpPort: config.httpPort ?? CONFIG_DEFAULTS.httpPort,
    httpTokenSet: Boolean(config.httpToken),
    minTurnsBetween: config.minTurnsBetween,
    minMinutesBetween: config.minMinutesBetween,
    maxMessages: config.maxMessages,
    maxChars: config.maxChars,
    reviewTimeoutSeconds: config.reviewTimeoutSeconds,
    curatorEnabled: config.curatorEnabled,
    consolidate: config.consolidate,
    consolidateDryRun: config.consolidateDryRun,
    staleAfterDays: config.staleAfterDays,
    archiveAfterDays: config.archiveAfterDays,
    reviewModel: config.reviewModel,
  };
}

/** 提取独立 HTTP 监听三元组，用于判断配置变更是否需要重启监听。 */
export function httpListenerSignature(config) {
  return {
    enabled: config.httpEnabled !== false,
    host: String(config.httpHost ?? CONFIG_DEFAULTS.httpHost),
    port: Number(config.httpPort ?? CONFIG_DEFAULTS.httpPort),
  };
}

export function httpListenerChanged(prev, next) {
  return prev.enabled !== next.enabled || prev.host !== next.host || prev.port !== next.port;
}
