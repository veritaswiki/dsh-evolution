/**
 * 文件系统安全边界与原子 IO（FS Guard）
 *
 * 整套技能目录共享的单一权威来源：
 *   - 特殊目录/状态文件名常量（.staging / .archive / .last_review.json / .throttle.json 等）
 *   - 技能名安全校验（拒绝空值、点开头内部目录、`.`/`..`、路径分隔符、NUL 与原型键）
 *   - 逐段符号链接与 realpath 越界防御（pathInsideNoSymlink，严格 fail-closed）
 *   - 安全 JSON 读取、原子写盘（tmp + rename，支持自定义文件权限 mode）与防碰撞归档路径生成
 */

import { randomBytes } from "node:crypto";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";

export const STAGING_DIRNAME = ".staging";
export const ARCHIVE_DIRNAME = ".archive";
export const LAST_REVIEW_FILENAME = ".last_review.json";
export const THROTTLE_FILENAME = ".throttle.json";
export const SKILL_FILENAME = "SKILL.md";
export const BRIEFING_FILENAME = ".briefing.json";
export const RESOURCE_DIRS = Object.freeze(["references", "templates", "scripts", "assets"]);

const FORBIDDEN_SKILL_NAMES = new Set(["__proto__", "constructor", "prototype"]);

/** 技能名是单段非隐藏目录名：拒绝空值、点开头、`.`/`..`、路径分隔符、NUL 与 JS 原型键。 */
export function isSafeSkillName(name) {
  const value = String(name ?? "");
  return (
    value.length > 0 &&
    !value.startsWith(".") &&
    !FORBIDDEN_SKILL_NAMES.has(value) &&
    !value.includes("/") &&
    !value.includes("\\") &&
    !value.includes("\0")
  );
}

export async function lstatSafe(target) {
  try {
    return await fs.lstat(target);
  } catch {
    return null;
  }
}

export async function realInside(root, target) {
  try {
    const [realRoot, realTarget] = await Promise.all([fs.realpath(root), fs.realpath(target)]);
    return realTarget === realRoot || realTarget.startsWith(realRoot + path.sep);
  } catch {
    return false;
  }
}

/**
 * 逐段校验 `target` 位于 `root` 之内且不经过任何符号链接（严格 fail-closed）。
 *
 * - 先校验词法归属与 `allowRoot`，绝不因 `root` 尚未存在而放行越界路径。
 * - 除明确的 `ENOENT` 外，任何文件系统错误（EACCES / ELOOP / ENOTDIR 等）一律拒绝。
 * - `mustExist: false`（默认）：允许尾部尚未创建的路径（适合写入目标校验），
 *   但所有已存在的祖先/目标段都不能是符号链接，且真实路径必须落在 `root` 之内。
 * - `mustExist: true`：要求每一段都真实存在且均非符号链接（适合读取/恢复前校验）。
 * - `allowRoot: false`：要求 `target` 严格位于 `root` 之下（不能等于 `root` 本身）。
 */
export async function pathInsideNoSymlink(root, target, { mustExist = false, allowRoot = true } = {}) {
  const rootAbs = path.resolve(root);
  const targetAbs = path.resolve(target);
  if (targetAbs === rootAbs) {
    if (!allowRoot) return false;
  } else if (!targetAbs.startsWith(rootAbs + path.sep)) {
    return false;
  }

  let realRoot;
  try {
    realRoot = await fs.realpath(rootAbs);
  } catch (err) {
    if (err?.code !== "ENOENT" || mustExist) return false;
    // 根目录尚未创建：向上检查直到最近已存在的父目录，拒绝任何坏符号链接或非 ENOENT 错误。
    let cur = rootAbs;
    while (true) {
      try {
        const st = await fs.lstat(cur);
        if (st.isSymbolicLink()) return false;
        return st.isDirectory();
      } catch (statErr) {
        if (statErr?.code !== "ENOENT") return false;
        const parent = path.dirname(cur);
        if (parent === cur) return false;
        cur = parent;
      }
    }
  }

  if (targetAbs === rootAbs) {
    return true;
  }

  const rel = path.relative(rootAbs, targetAbs);
  let cur = rootAbs;
  for (const part of rel.split(path.sep).filter(Boolean)) {
    cur = path.join(cur, part);
    let stat;
    try {
      stat = await fs.lstat(cur);
    } catch (err) {
      if (err?.code === "ENOENT") return !mustExist;
      return false;
    }
    if (stat.isSymbolicLink()) return false;
    let real;
    try {
      real = await fs.realpath(cur);
    } catch {
      return false;
    }
    if (real !== realRoot && !real.startsWith(realRoot + path.sep)) return false;
  }
  return true;
}

/** 安全读取 JSON 文件；不存在或损坏时返回 fallback（默认 null）。 */
export async function readJsonFileSafe(filePath, fallback = null) {
  try {
    const text = await fs.readFile(filePath, "utf8");
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

/** 原子写入文件（先写同目录随机临时文件再 rename），支持 encoding 或 { encoding, mode }。 */
export async function atomicWriteFile(filePath, content, options = "utf8") {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    await fs.writeFile(tmp, content, options);
    await fs.rename(tmp, filePath);
  } catch (error) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw error;
  }
}

/** 同步原子写入（供同步路径如 Throttle / 同步设置落盘使用），支持 encoding 或 { encoding, mode }。 */
export function atomicWriteFileSync(filePath, content, options = "utf8") {
  fsSync.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    fsSync.writeFileSync(tmp, content, options);
    fsSync.renameSync(tmp, filePath);
  } catch (error) {
    try {
      fsSync.rmSync(tmp, { force: true });
    } catch {
      /* ignore cleanup failure */
    }
    throw error;
  }
}

/** 统一归档时间戳格式：YYYYMMDDHHmmss（UTC）。 */
export function formatArchiveStamp(date = new Date()) {
  return date.toISOString().replace(/[-:T]/g, "").slice(0, 14);
}

/** 生成同秒防碰撞的归档目标路径（若默认时间戳目录已存在则附加随机后缀）。 */
export async function uniqueArchivePath(archiveRoot, prefix, date = new Date()) {
  const base = path.join(archiveRoot, `${prefix}-${formatArchiveStamp(date)}`);
  if (!(await lstatSafe(base))) return base;
  return `${base}-${randomBytes(3).toString("hex")}`;
}
