/**
 * 应用层（Applier）
 *
 * 把 Synthesizer 产出的文件内容安全落盘。
 *
 * 这是整条链路唯一碰磁盘的地方，也是所有护栏的汇合点：
 *   - 先过 provenance 归属检查（用户技能不许自动改）
 *   - 再捕获 before 快照（回滚依据）
 *   - 写入（create 走 staging → 提升；patch 走原地替换）
 *   - 最后记账
 *
 * 默认模式是 `draft`：只写 `.staging/`，不碰正式技能目录。
 * 这是专家团终裁明确要求的保守默认值。
 */

import fs from "node:fs/promises";
import path from "node:path";
import { captureSnapshot, appendEntry, readEntries } from "./ledger.js";
import { parseSkillMarkdown, renderSkillMarkdown } from "./gatekeeper.js";
import { getCurrentWriteOrigin, mayAutoModify } from "./provenance.js";
import { bumpUsage } from "./usage.js";
import { isSafeSkillName } from "./skill-name.js";

export const STAGING_DIRNAME = ".staging";

async function lstatSafe(target) {
  try {
    return await fs.lstat(target);
  } catch {
    return null;
  }
}

async function realInside(root, target) {
  try {
    const [realRoot, realTarget] = await Promise.all([fs.realpath(root), fs.realpath(target)]);
    return realTarget === realRoot || realTarget.startsWith(realRoot + path.sep);
  } catch {
    return false;
  }
}

/**
 * A path is safe when every existing component below `root` is a real directory/file
 * (no symlink) and resolves inside the real root. Missing trailing components are allowed.
 */
async function pathInsideNoSymlink(root, target) {
  let realRoot;
  try {
    realRoot = await fs.realpath(root);
  } catch {
    // A missing root is treated as safe: no existing symlink can be traversed.
    return !(await lstatSafe(root));
  }
  const rootAbs = path.resolve(root);
  const targetAbs = path.resolve(target);
  if (targetAbs !== rootAbs && !targetAbs.startsWith(rootAbs + path.sep)) return false;
  const rel = path.relative(rootAbs, targetAbs);
  let cur = rootAbs;
  for (const part of rel.split(path.sep).filter(Boolean)) {
    cur = path.join(cur, part);
    const stat = await lstatSafe(cur);
    if (!stat) return true;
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

function isAgentOwned(parsed) {
  return parsed?.frontmatter?.metadata?.createdBy === "agent";
}

/** 读一个技能的现有 SKILL.md；不存在返回 null。 */
export async function readExistingSkill(skillsRoot, name) {
  try {
    return await fs.readFile(path.join(skillsRoot, name, "SKILL.md"), "utf8");
  } catch {
    return null;
  }
}

/** 列出技能根目录下所有技能目录（跳过隐藏目录）。 */
export async function listSkills(skillsRoot) {
  let entries;
  try {
    entries = await fs.readdir(skillsRoot, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith(".")) continue;
    const text = await readExistingSkill(skillsRoot, e.name);
    if (!text) continue;
    const parsed = parseSkillMarkdown(text);
    out.push({
      name: e.name,
      description: parsed?.frontmatter?.description ?? "",
      createdBy: parsed?.frontmatter?.metadata?.createdBy ?? null,
    });
  }
  return out;
}

/**
 * 落盘一个候选产物。
 *
 * @param {string} skillsRoot
 * @param {object} synthesized  synthesize() 的结果
 * @param {object} opts
 * @param {"draft"|"apply"} [opts.mode="draft"]
 * @param {string} [opts.actor="curator"]
 * @param {object} [opts.extra]  写进账本的额外元数据
 * @returns {Promise<{ok: boolean, mode: string, written: string[], errors: string[], entryId?: string}>}
 */
export async function applySynthesis(skillsRoot, synthesized, opts = {}) {
  const mode = opts.mode === "apply" ? "apply" : "draft";
  const actor = opts.actor ?? "curator";
  const errors = [];
  const written = [];

  if (!synthesized?.ok) {
    return { ok: false, mode, written, errors: synthesized?.errors ?? ["synthesis failed"] };
  }
  if (synthesized.action === "nothing") {
    return { ok: true, mode, written, errors: [] };
  }

  const target = synthesized.meta?.target;
  if (!target) return { ok: false, mode, written, errors: ["no target skill"] };

  const existingText = await readExistingSkill(skillsRoot, target);
  const existingParsed = existingText ? parseSkillMarkdown(existingText) : null;

  // 护栏：自动复盘不得改写用户手写的技能（除非它自己创建的）
  if (existingText) {
    const meta = {
      createdBy: existingParsed?.frontmatter?.metadata?.createdBy ?? null,
    };
    if (!mayAutoModify(meta)) {
      return {
        ok: false,
        mode,
        written,
        errors: [
          `refusing to auto-modify "${target}": it was not created by the evolution loop ` +
            `(no metadata.createdBy: agent). User-authored skills belong to the user.`,
        ],
      };
    }
  }

  const before = existingText ? await captureSnapshot(skillsRoot, path.join(skillsRoot, target)) : null;

  const baseDir = mode === "draft" ? path.join(skillsRoot, STAGING_DIRNAME) : skillsRoot;

  try {
    for (const file of synthesized.files) {
      const dest = path.join(baseDir, file.path);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, file.content, "utf8");
      written.push(path.relative(skillsRoot, dest));
    }

    if (synthesized.meta?.briefing) {
      const briefPath = path.join(baseDir, target, ".briefing.json");
      await fs.mkdir(path.dirname(briefPath), { recursive: true });
      await fs.writeFile(briefPath, JSON.stringify(synthesized.meta.briefing, null, 2), "utf8");
    }

    const after = await captureSnapshot(baseDir, path.join(baseDir, target));

    const entryId = await appendEntry(skillsRoot, {
      action: mode === "draft" ? `draft_${synthesized.action}` : synthesized.action,
      target,
      actor,
      before,
      after,
      extra: {
        origin: getCurrentWriteOrigin(),
        rationale: synthesized.meta?.rationale,
        signals: synthesized.meta?.signals,
        confidence: synthesized.meta?.confidence,
        warnings: synthesized.warnings,
        ...(opts.extra ?? {}),
      },
    });

    // 只有真正落盘到正式目录才计入使用遥测
    if (mode === "apply") {
      await bumpUsage(skillsRoot, target, { createdBy: "agent" });
    }

    return { ok: true, mode, written, errors: [], entryId };
  } catch (error) {
    errors.push(String(error?.message ?? error));
    return { ok: false, mode, written, errors };
  }
}

/**
 * 把一个已审阅的草稿从 .staging/ 提升到正式技能目录。
 *
 * 这是"人工审阅后放行"的入口——也是 Phase 1 的收尾动作。
 */
export async function promoteDraft(skillsRoot, name, { actor = "user", comment = "", aiAnalysis = "", refinedContent = null, replaceExisting = false } = {}) {
  if (!isSafeSkillName(name)) return { ok: false, error: "valid skill name is required" };
  const stagingRoot = path.join(skillsRoot, STAGING_DIRNAME);
  const stagingSkill = path.join(stagingRoot, name);
  const finalSkill = path.join(skillsRoot, name);

  if (!(await pathInsideNoSymlink(skillsRoot, stagingRoot)) || !(await pathInsideNoSymlink(skillsRoot, stagingSkill))) {
    return { ok: false, error: "draft resolves outside .staging or through a symbolic link" };
  }
  const stagingMd = path.join(stagingSkill, "SKILL.md");
  if (!(await pathInsideNoSymlink(stagingSkill, stagingMd))) {
    return { ok: false, error: "draft SKILL.md is a symbolic link" };
  }
  const stagingStat = await lstatSafe(stagingSkill);
  if (!stagingStat || !stagingStat.isDirectory() || stagingStat.isSymbolicLink()) {
    return { ok: false, error: `no draft directory at ${stagingSkill}` };
  }
  if (!(await realInside(skillsRoot, stagingSkill))) {
    return { ok: false, error: "draft resolves outside .staging" };
  }
  if (!(await pathInsideNoSymlink(skillsRoot, finalSkill))) {
    return { ok: false, error: "refusing to write through a symbolic link" };
  }
  const finalStat = await lstatSafe(finalSkill);
  if (finalStat?.isSymbolicLink()) {
    return { ok: false, error: "refusing to write through a symbolic link" };
  }
  if (finalStat && !(await realInside(skillsRoot, finalSkill))) {
    return { ok: false, error: "anchor resolves outside the skills root" };
  }
  const existingText = finalStat ? await readExistingSkill(skillsRoot, name) : null;
  const existingParsed = existingText ? parseSkillMarkdown(existingText) : null;
  const existingCreatedBy = existingParsed?.frontmatter?.metadata?.createdBy ?? null;
  if (finalStat && !replaceExisting && !isAgentOwned(existingParsed)) {
    return { ok: false, error: "anchor is user-owned; refusing automatic overwrite" };
  }

  let files;
  try {
    files = await fs.readdir(stagingSkill, { recursive: true, withFileTypes: true });
  } catch (error) {
    return { ok: false, error: `no draft at ${stagingSkill}: ${error?.message ?? error}` };
  }

  const before = await captureSnapshot(skillsRoot, finalSkill);
  try {
    await fs.mkdir(finalSkill, { recursive: true });
    for (const f of files) {
      if (!f.isFile() || f.isSymbolicLink()) continue;
      const rel = path.relative(stagingSkill, path.join(f.parentPath ?? f.path, f.name));
      const src = path.join(stagingSkill, rel);
      const dest = path.join(finalSkill, rel);
      if (!(await pathInsideNoSymlink(stagingSkill, src)) || !(await pathInsideNoSymlink(skillsRoot, dest))) {
        throw new Error(`refusing to copy through a symbolic link: ${rel}`);
      }
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.copyFile(src, dest);
    }
    const skillMd = path.join(finalSkill, "SKILL.md");
    if (!(await pathInsideNoSymlink(skillsRoot, skillMd))) {
      throw new Error("refusing to write a symlinked SKILL.md");
    }
    if (typeof refinedContent === "string" && refinedContent.trim()) {
      await fs.writeFile(skillMd, refinedContent, "utf8");
    }
    if (finalStat) {
      // Keep the anchor's ownership marker (user-owned or agent-owned) when replacing.
      const nextText = await fs.readFile(skillMd, "utf8");
      const nextParsed = parseSkillMarkdown(nextText);
      if (nextParsed) {
        const existingMeta = existingParsed?.frontmatter?.metadata ?? {};
        const meta = { ...(nextParsed.frontmatter.metadata ?? {}) };
        if (Object.hasOwn(existingMeta, "createdBy")) meta.createdBy = existingMeta.createdBy;
        else delete meta.createdBy;
        await fs.writeFile(skillMd, renderSkillMarkdown({ ...nextParsed.frontmatter, metadata: meta }, nextParsed.body), "utf8");
      }
    }
    const after = await captureSnapshot(skillsRoot, finalSkill);
    const entryId = await appendEntry(skillsRoot, {
      action: "promote",
      target: name,
      actor,
      before,
      after,
      extra: {
        from: STAGING_DIRNAME,
        ...(comment ? { userComment: comment } : {}),
        ...(aiAnalysis ? { aiAnalysis } : {}),
      },
    });
    await fs.rm(stagingSkill, { recursive: true, force: true });
    await bumpUsage(skillsRoot, name, finalStat ? { createdBy: existingCreatedBy ?? undefined } : { createdBy: "agent" });
    return { ok: true, entryId, aiAnalysis };
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) };
  }
}

/**
 * Read-only preflight for a promotion. Used by batch promotion so a protected or
 * symlinked target cannot leave a group half-applied.
 */
export async function preflightPromoteDraft(skillsRoot, name, { replaceExisting = false } = {}) {
  if (!isSafeSkillName(name)) return { ok: false, error: "valid skill name is required" };
  const stagingRoot = path.join(skillsRoot, STAGING_DIRNAME);
  const stagingSkill = path.join(stagingRoot, name);
  const finalSkill = path.join(skillsRoot, name);
  if (!(await pathInsideNoSymlink(skillsRoot, stagingRoot)) || !(await pathInsideNoSymlink(skillsRoot, stagingSkill))) {
    return { ok: false, error: "draft resolves outside .staging or through a symbolic link" };
  }
  const stagingMd = path.join(stagingSkill, "SKILL.md");
  if (!(await pathInsideNoSymlink(stagingSkill, stagingMd))) {
    return { ok: false, error: "draft SKILL.md is a symbolic link" };
  }
  const stagingStat = await lstatSafe(stagingSkill);
  if (!stagingStat || !stagingStat.isDirectory() || stagingStat.isSymbolicLink()) {
    return { ok: false, error: `no draft directory at ${stagingSkill}` };
  }
  if (!(await realInside(skillsRoot, stagingSkill))) {
    return { ok: false, error: "draft resolves outside .staging" };
  }
  try {
    await fs.readFile(stagingMd, "utf8");
  } catch (error) {
    return { ok: false, error: `draft SKILL.md is not readable: ${error?.message ?? error}` };
  }
  if (!(await pathInsideNoSymlink(skillsRoot, finalSkill))) {
    return { ok: false, error: "refusing to write through a symbolic link" };
  }
  const finalStat = await lstatSafe(finalSkill);
  if (finalStat?.isSymbolicLink()) {
    return { ok: false, error: "refusing to write through a symbolic link" };
  }
  if (finalStat && !(await realInside(skillsRoot, finalSkill))) {
    return { ok: false, error: "anchor resolves outside the skills root" };
  }
  let files;
  try {
    files = await fs.readdir(stagingSkill, { recursive: true, withFileTypes: true });
  } catch (error) {
    return { ok: false, error: `draft is not readable: ${error?.message ?? error}` };
  }
  for (const f of files) {
    if (!f.isFile() || f.isSymbolicLink()) continue;
    const rel = path.relative(stagingSkill, path.join(f.parentPath ?? f.path, f.name));
    const src = path.join(stagingSkill, rel);
    if (!(await pathInsideNoSymlink(stagingSkill, src))) {
      return { ok: false, error: `draft file is a symbolic link: ${rel}` };
    }
    if (finalStat) {
      const dest = path.join(finalSkill, rel);
      if (!(await pathInsideNoSymlink(skillsRoot, dest))) {
        return { ok: false, error: `target path is a symbolic link: ${rel}` };
      }
    }
  }
  if (finalStat) {
    const anchorMd = path.join(finalSkill, "SKILL.md");
    if (!(await pathInsideNoSymlink(skillsRoot, anchorMd))) {
      return { ok: false, error: "anchor SKILL.md is a symbolic link" };
    }
    const existing = await readExistingSkill(skillsRoot, name);
    const parsed = existing ? parseSkillMarkdown(existing) : null;
    if (!replaceExisting && !isAgentOwned(parsed)) {
      return { ok: false, error: "anchor is user-owned; refusing automatic overwrite" };
    }
  }
  return { ok: true, stagingSkill, finalSkill, finalStat };
}

/**
 * 驳回草稿：不物理删除，移入 `.archive/discarded-*` 并记账，支持一键恢复。
 * 与 Tidy 的归档语义一致：只移动、可追溯、可撤销。
 */
export async function discardDraft(skillsRoot, name, { actor = "user", comment = "" } = {}) {
  if (!isSafeSkillName(name)) return { ok: false, error: "valid skill name is required" };
  const stagingRoot = path.resolve(path.join(skillsRoot, STAGING_DIRNAME));
  const dir = path.resolve(path.join(stagingRoot, String(name)));
  if (!dir.startsWith(stagingRoot + path.sep)) {
    return { ok: false, error: "invalid draft path" };
  }
  if (!(await pathInsideNoSymlink(skillsRoot, stagingRoot)) || !(await pathInsideNoSymlink(skillsRoot, dir))) {
    return { ok: false, error: "refusing to archive through a symbolic link or outside .staging" };
  }
  let files;
  try {
    files = await fs.readdir(dir, { withFileTypes: true });
  } catch (error) {
    return { ok: false, error: `no draft at ${dir}: ${error?.message ?? error}` };
  }
  const draftStat = await lstatSafe(dir);
  if (!draftStat || draftStat.isSymbolicLink()) {
    return { ok: false, error: "refusing to archive through a symbolic link" };
  }
  const archiveRoot = path.join(skillsRoot, ".archive");
  if (!(await pathInsideNoSymlink(skillsRoot, archiveRoot))) {
    return { ok: false, error: "refusing to use a symlinked .archive" };
  }
  const archiveStat = await lstatSafe(archiveRoot);
  if (archiveStat?.isSymbolicLink()) {
    return { ok: false, error: "refusing to use a symlinked .archive" };
  }
  const before = await captureSnapshot(skillsRoot, dir);
  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  const archiveDir = path.join(archiveRoot, `discarded-${name}-${stamp}`);
  if (!(await pathInsideNoSymlink(skillsRoot, archiveDir))) {
    return { ok: false, error: "refusing to archive through a symbolic link" };
  }
  try {
    await fs.mkdir(path.dirname(archiveDir), { recursive: true });
    await fs.rename(dir, archiveDir);
  } catch (error) {
    return { ok: false, error: `archive failed: ${error?.message ?? error}` };
  }
  const entryId = await appendEntry(skillsRoot, {
    action: "discard",
    target: path.posix.join(STAGING_DIRNAME, String(name)),
    actor,
    before,
    after: null,
    extra: {
      name: String(name),
      archivedPath: path.relative(skillsRoot, archiveDir).split(path.sep).join("/"),
      userComment: String(comment ?? "").trim(),
      rationale: comment ? `用户驳回：${String(comment).trim()}` : "用户驳回草稿（已归档，可恢复）",
    },
  });
  return { ok: true, entryId, archivedPath: archiveDir, files: files.length };
}

/** 恢复一条被驳回的草稿（按账本 id），把归档目录移回 `.staging/`。 */
export async function restoreDiscardedDraft(skillsRoot, entryId) {
  const entries = await readEntries(skillsRoot);
  const entry = entries.find((e) => e.id === entryId);
  if (!entry || entry.action !== "discard") {
    return { ok: false, error: "ledger entry is not a discarded draft" };
  }
  const name = String(entry.extra?.name ?? entry.target ?? "").split("/").pop();
  const archivedRel = String(entry.extra?.archivedPath ?? "");
  if (!isSafeSkillName(name)) {
    return { ok: false, error: "discarded draft has an unsafe name" };
  }
  const archiveRoot = path.resolve(path.join(skillsRoot, ".archive"));
  const archived = path.resolve(path.join(skillsRoot, archivedRel));
  if (!name || !archivedRel || !archived.startsWith(archiveRoot + path.sep)) {
    return { ok: false, error: "discarded draft has no restorable archive path" };
  }
  if (!(await pathInsideNoSymlink(skillsRoot, archiveRoot)) || !(await pathInsideNoSymlink(skillsRoot, archived))) {
    return { ok: false, error: "refusing to restore through a symlinked archive path" };
  }
  const stagingRoot = path.resolve(path.join(skillsRoot, STAGING_DIRNAME));
  const target = path.resolve(path.join(stagingRoot, name));
  if (!target.startsWith(stagingRoot + path.sep)) {
    return { ok: false, error: "invalid draft name" };
  }
  if (!(await pathInsideNoSymlink(skillsRoot, stagingRoot)) || !(await pathInsideNoSymlink(skillsRoot, target))) {
    return { ok: false, error: "refusing to restore through a symlinked .staging" };
  }
  try {
    await fs.access(target);
    return { ok: false, error: `draft "${name}" is already back in .staging` };
  } catch {
    /* target does not exist: good */
  }
  const archivedStat = await lstatSafe(archived);
  if (!archivedStat || archivedStat.isSymbolicLink()) {
    return { ok: false, error: "archived draft is missing or a symbolic link" };
  }
  const stagingStat = await lstatSafe(stagingRoot);
  if (stagingStat?.isSymbolicLink()) {
    return { ok: false, error: "refusing to restore through a symlinked .staging" };
  }
  try {
    await fs.mkdir(stagingRoot, { recursive: true });
    await fs.rename(archived, target);
  } catch (error) {
    return { ok: false, error: `restore failed: ${error?.message ?? error}` };
  }
  await appendEntry(skillsRoot, {
    action: "restore_draft",
    target: path.posix.join(STAGING_DIRNAME, name),
    actor: "user",
    before: null,
    after: null,
    extra: { name, restoredFrom: archivedRel, rationale: "恢复被驳回的草稿" },
  });
  return { ok: true, name };
}

/**
 * 把一个草稿作为「补丁」写进已有技能：保留锚点技能的名字，只替换正文与附属文件。
 * Tidy 的「严格同名 + agent 锚点 → 升级现有技能」必须走这里，否则会把补丁落成一个新技能。
 */
export async function promoteDraftAsPatch(skillsRoot, draftName, anchorName, { actor = "user", comment = "" } = {}) {
  if (!isSafeSkillName(draftName) || !isSafeSkillName(anchorName)) {
    return { ok: false, error: "valid draft and anchor names are required" };
  }
  const stagingRoot = path.join(skillsRoot, STAGING_DIRNAME);
  const stagingSkill = path.join(stagingRoot, draftName);
  const finalSkill = path.join(skillsRoot, anchorName);

  if (!(await pathInsideNoSymlink(skillsRoot, stagingRoot)) || !(await pathInsideNoSymlink(skillsRoot, stagingSkill))) {
    return { ok: false, error: "draft resolves outside .staging or through a symbolic link" };
  }
  const stagingMd = path.join(stagingSkill, "SKILL.md");
  if (!(await pathInsideNoSymlink(stagingSkill, stagingMd))) {
    return { ok: false, error: "draft SKILL.md is a symbolic link" };
  }
  const stagingStat = await lstatSafe(stagingSkill);
  if (!stagingStat || !stagingStat.isDirectory() || stagingStat.isSymbolicLink()) {
    return { ok: false, error: `no draft directory at ${stagingSkill}` };
  }
  if (!(await realInside(skillsRoot, stagingSkill))) {
    return { ok: false, error: "draft resolves outside .staging" };
  }
  if (!(await pathInsideNoSymlink(skillsRoot, finalSkill))) {
    return { ok: false, error: "refusing to patch through a symbolic link" };
  }
  const finalStat = await lstatSafe(finalSkill);
  if (finalStat?.isSymbolicLink()) {
    return { ok: false, error: "refusing to patch through a symbolic link" };
  }
  if (finalStat && !(await realInside(skillsRoot, finalSkill))) {
    return { ok: false, error: "anchor resolves outside the skills root" };
  }
  const anchorMd = path.join(finalSkill, "SKILL.md");
  if (finalStat && !(await pathInsideNoSymlink(skillsRoot, anchorMd))) {
    return { ok: false, error: "anchor SKILL.md is a symbolic link" };
  }

  let anchorParsed = null;
  if (finalStat) {
    try {
      anchorParsed = parseSkillMarkdown(await fs.readFile(anchorMd, "utf8"));
    } catch {
      anchorParsed = null;
    }
    if (!isAgentOwned(anchorParsed)) {
      return { ok: false, error: "anchor is user-owned; refusing automatic patch" };
    }
  }

  let files;
  try {
    files = await fs.readdir(stagingSkill, { recursive: true, withFileTypes: true });
  } catch (error) {
    return { ok: false, error: `no draft at ${stagingSkill}: ${error?.message ?? error}` };
  }
  let draftMd;
  try {
    draftMd = await fs.readFile(path.join(stagingSkill, "SKILL.md"), "utf8");
  } catch (error) {
    return { ok: false, error: `draft has no SKILL.md: ${error?.message ?? error}` };
  }
  const parsed = parseSkillMarkdown(draftMd);
  if (!parsed) return { ok: false, error: "draft SKILL.md is not parsable" };
  const anchorMeta = anchorParsed?.frontmatter?.metadata ?? {};
  const draftMeta = parsed.frontmatter?.metadata ?? {};
  const nextFm = {
    ...parsed.frontmatter,
    name: anchorName,
    metadata: { ...anchorMeta, ...draftMeta, createdBy: anchorMeta.createdBy ?? "agent" },
  };
  const nextMd = renderSkillMarkdown(nextFm, parsed.body);
  const before = await captureSnapshot(skillsRoot, finalSkill);
  try {
    await fs.mkdir(finalSkill, { recursive: true });
    for (const f of files) {
      if (!f.isFile() || f.isSymbolicLink()) continue;
      const rel = path.relative(stagingSkill, path.join(f.parentPath ?? f.path, f.name));
      if (rel === "SKILL.md") continue;
      const src = path.join(stagingSkill, rel);
      const dest = path.join(finalSkill, rel);
      if (!(await pathInsideNoSymlink(stagingSkill, src)) || !(await pathInsideNoSymlink(skillsRoot, dest))) {
        throw new Error(`refusing to patch through a symbolic link: ${rel}`);
      }
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.copyFile(src, dest);
    }
    if (!(await pathInsideNoSymlink(skillsRoot, anchorMd))) {
      throw new Error("refusing to write a symlinked SKILL.md");
    }
    await fs.writeFile(anchorMd, nextMd, "utf8");
    const after = await captureSnapshot(skillsRoot, finalSkill);
    const entryId = await appendEntry(skillsRoot, {
      action: "patch",
      target: anchorName,
      actor,
      before,
      after,
      extra: {
        fromDraft: draftName,
        ...(comment ? { userComment: comment } : {}),
        rationale: `Tidy 升级：${draftName} → ${anchorName}`,
      },
    });
    await fs.rm(stagingSkill, { recursive: true, force: true });
    await bumpUsage(skillsRoot, anchorName, { createdBy: "agent" });
    return { ok: true, entryId, anchor: anchorName };
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) };
  }
}

/** 列出待审阅的草稿。 */
export async function listDrafts(skillsRoot) {
  const staging = path.join(skillsRoot, STAGING_DIRNAME);
  let entries;
  try {
    entries = await fs.readdir(staging, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith(".")) continue;
    const text = await readExistingSkill(staging, e.name);
    const parsed = text ? parseSkillMarkdown(text) : null;
    out.push({ name: e.name, description: parsed?.frontmatter?.description ?? "", path: path.join(staging, e.name) });
  }
  return out;
}
