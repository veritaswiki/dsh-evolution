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
import { buildRefinePrompt } from "./prompts.js";
import { extractJsonBlock } from "./synthesizer.js";
import { bumpUsage } from "./usage.js";
import {
  STAGING_DIRNAME,
  ARCHIVE_DIRNAME,
  SKILL_FILENAME,
  BRIEFING_FILENAME,
  isSafeSkillName,
  lstatSafe,
  pathInsideNoSymlink,
  readJsonFileSafe,
  atomicWriteFile,
  uniqueArchivePath,
} from "./fs-guard.js";

/** 读一个技能的现有 SKILL.md；不存在或经过符号链接返回 null。 */
export async function readExistingSkill(skillsRoot, name) {
  if (!isSafeSkillName(name)) return null;
  const skillMd = path.join(skillsRoot, name, SKILL_FILENAME);
  if (!(await pathInsideNoSymlink(skillsRoot, skillMd, { mustExist: true, allowRoot: false }))) {
    return null;
  }
  try {
    return await fs.readFile(skillMd, "utf8");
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
    if (!e.isDirectory() || !isSafeSkillName(e.name)) continue;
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
  if (!target || !isSafeSkillName(target)) return { ok: false, mode, written, errors: ["no target skill"] };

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
  const targetDir = path.join(baseDir, target);
  if (
    !(await pathInsideNoSymlink(skillsRoot, baseDir, { allowRoot: true })) ||
    !(await pathInsideNoSymlink(skillsRoot, targetDir, { allowRoot: false }))
  ) {
    return { ok: false, mode, written, errors: ["refusing to write through a symbolic link"] };
  }

  try {
    for (const file of synthesized.files) {
      if (typeof file?.path !== "string" || !file.path) {
        throw new Error("invalid synthesized file path");
      }
      const dest = path.join(baseDir, file.path);
      if (
        !(await pathInsideNoSymlink(targetDir, dest, { allowRoot: false })) ||
        !(await pathInsideNoSymlink(skillsRoot, dest, { allowRoot: false }))
      ) {
        throw new Error(`refusing to write outside target or through a symbolic link: ${file.path}`);
      }
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, file.content, "utf8");
      written.push(path.relative(skillsRoot, dest));
    }

    if (synthesized.meta?.briefing) {
      const briefPath = path.join(targetDir, BRIEFING_FILENAME);
      if (
        !(await pathInsideNoSymlink(targetDir, briefPath, { allowRoot: false })) ||
        !(await pathInsideNoSymlink(skillsRoot, briefPath, { allowRoot: false }))
      ) {
        throw new Error(`refusing to write through a symbolic link: ${BRIEFING_FILENAME}`);
      }
      await fs.mkdir(path.dirname(briefPath), { recursive: true });
      await fs.writeFile(briefPath, JSON.stringify(synthesized.meta.briefing, null, 2), "utf8");
    }

    const after = await captureSnapshot(baseDir, targetDir);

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
 * 统一的草稿提升前校验（被 promoteDraft / preflightPromoteDraft / promoteDraftAsPatch 共用）：
 * 逐段校验符号链接、真实路径边界、目标归属权以及所有待拷贝文件的安全路径。
 */
async function validateDraftPromotion(
  skillsRoot,
  draftName,
  targetName,
  { replaceExisting = false, patchMode = false, requireReadableSkillMd = false, preflightFiles = true } = {},
) {
  if (!isSafeSkillName(draftName) || !isSafeSkillName(targetName)) {
    return {
      ok: false,
      error: patchMode ? "valid draft and anchor names are required" : "valid skill name is required",
    };
  }
  const verb = patchMode ? "patch" : "write";
  const stagingRoot = path.join(skillsRoot, STAGING_DIRNAME);
  const stagingSkill = path.join(stagingRoot, draftName);
  const finalSkill = path.join(skillsRoot, targetName);

  if (!(await pathInsideNoSymlink(skillsRoot, stagingRoot)) || !(await pathInsideNoSymlink(skillsRoot, stagingSkill))) {
    return { ok: false, error: "draft resolves outside .staging or through a symbolic link" };
  }
  const stagingMd = path.join(stagingSkill, SKILL_FILENAME);
  if (!(await pathInsideNoSymlink(stagingSkill, stagingMd))) {
    return { ok: false, error: "draft SKILL.md is a symbolic link" };
  }
  const stagingStat = await lstatSafe(stagingSkill);
  if (!stagingStat || !stagingStat.isDirectory()) {
    return { ok: false, error: `no draft directory at ${stagingSkill}` };
  }
  let draftMd = null;
  if (requireReadableSkillMd) {
    try {
      draftMd = await fs.readFile(stagingMd, "utf8");
    } catch (error) {
      return { ok: false, error: `draft SKILL.md is not readable: ${error?.message ?? error}` };
    }
  }

  if (!(await pathInsideNoSymlink(skillsRoot, finalSkill))) {
    return { ok: false, error: `refusing to ${verb} through a symbolic link` };
  }
  const finalStat = await lstatSafe(finalSkill);
  const anchorMd = path.join(finalSkill, SKILL_FILENAME);
  if (finalStat && !(await pathInsideNoSymlink(skillsRoot, anchorMd))) {
    return { ok: false, error: "anchor SKILL.md is a symbolic link" };
  }

  let existingParsed = null;
  if (finalStat) {
    const existingText = await readExistingSkill(skillsRoot, targetName);
    existingParsed = existingText ? parseSkillMarkdown(existingText) : null;
    if (!replaceExisting && !mayAutoModify(existingParsed?.frontmatter)) {
      return {
        ok: false,
        error: patchMode
          ? "anchor is user-owned; refusing automatic patch"
          : "anchor is user-owned; refusing automatic overwrite",
      };
    }
  }

  let files;
  try {
    files = await fs.readdir(stagingSkill, { recursive: true, withFileTypes: true });
  } catch (error) {
    return { ok: false, error: `no draft at ${stagingSkill}: ${error?.message ?? error}` };
  }

  if (preflightFiles) {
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
  }

  return {
    ok: true,
    stagingSkill,
    finalSkill,
    finalStat,
    anchorMd,
    existingParsed,
    existingCreatedBy: existingParsed?.frontmatter?.metadata?.createdBy ?? null,
    files,
    draftMd,
  };
}

/** 安全地把草稿目录里的文件拷贝到目标技能目录（逐文件二次校验符号链接）。 */
async function copyDraftFiles(skillsRoot, stagingSkill, finalSkill, files, { skipSkillMd = false, verb = "copy" } = {}) {
  await fs.mkdir(finalSkill, { recursive: true });
  for (const f of files) {
    if (!f.isFile() || f.isSymbolicLink()) continue;
    const rel = path.relative(stagingSkill, path.join(f.parentPath ?? f.path, f.name));
    if (skipSkillMd && rel === SKILL_FILENAME) continue;
    const src = path.join(stagingSkill, rel);
    const dest = path.join(finalSkill, rel);
    if (!(await pathInsideNoSymlink(stagingSkill, src)) || !(await pathInsideNoSymlink(skillsRoot, dest))) {
      throw new Error(`refusing to ${verb} through a symbolic link: ${rel}`);
    }
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.copyFile(src, dest);
  }
}

/**
 * 把一个已审阅的草稿从 .staging/ 提升到正式技能目录。
 *
 * 这是"人工审阅后放行"的入口——也是 Phase 1 的收尾动作。
 */
export async function promoteDraft(skillsRoot, name, { actor = "user", comment = "", aiAnalysis = "", refinedContent = null, replaceExisting = false } = {}) {
  const check = await validateDraftPromotion(skillsRoot, name, name, { replaceExisting });
  if (!check.ok) return { ok: false, error: check.error };
  const { stagingSkill, finalSkill, finalStat, anchorMd, existingParsed, existingCreatedBy, files } = check;

  const before = await captureSnapshot(skillsRoot, finalSkill);
  try {
    await copyDraftFiles(skillsRoot, stagingSkill, finalSkill, files, { verb: "copy" });
    if (!(await pathInsideNoSymlink(skillsRoot, anchorMd))) {
      throw new Error("refusing to write a symlinked SKILL.md");
    }
    if (typeof refinedContent === "string" && refinedContent.trim()) {
      await fs.writeFile(anchorMd, refinedContent, "utf8");
    }
    if (finalStat) {
      // Keep the anchor's ownership marker (user-owned or agent-owned) when replacing.
      const nextText = await fs.readFile(anchorMd, "utf8");
      const nextParsed = parseSkillMarkdown(nextText);
      if (nextParsed) {
        const existingMeta = existingParsed?.frontmatter?.metadata ?? {};
        const meta = { ...(nextParsed.frontmatter.metadata ?? {}) };
        if (Object.hasOwn(existingMeta, "createdBy")) meta.createdBy = existingMeta.createdBy;
        else delete meta.createdBy;
        await fs.writeFile(anchorMd, renderSkillMarkdown({ ...nextParsed.frontmatter, metadata: meta }, nextParsed.body), "utf8");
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
  const check = await validateDraftPromotion(skillsRoot, name, name, {
    replaceExisting,
    requireReadableSkillMd: true,
    preflightFiles: true,
  });
  if (!check.ok) return { ok: false, error: check.error };
  return { ok: true, stagingSkill: check.stagingSkill, finalSkill: check.finalSkill, finalStat: check.finalStat };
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
  const archiveRoot = path.join(skillsRoot, ARCHIVE_DIRNAME);
  if (!(await pathInsideNoSymlink(skillsRoot, archiveRoot))) {
    return { ok: false, error: "refusing to use a symlinked .archive" };
  }
  const before = await captureSnapshot(skillsRoot, dir);
  const archiveDir = await uniqueArchivePath(archiveRoot, `discarded-${name}`);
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
  const archiveRoot = path.resolve(path.join(skillsRoot, ARCHIVE_DIRNAME));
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
export async function promoteDraftAsPatch(skillsRoot, draftName, anchorName, { actor = "user", comment = "", aiAnalysis = "" } = {}) {
  const check = await validateDraftPromotion(skillsRoot, draftName, anchorName, {
    patchMode: true,
    requireReadableSkillMd: true,
    preflightFiles: true,
  });
  if (!check.ok) return { ok: false, error: check.error };
  const { stagingSkill, finalSkill, anchorMd, existingParsed, files, draftMd } = check;

  const parsed = parseSkillMarkdown(draftMd);
  if (!parsed) return { ok: false, error: "draft SKILL.md is not parsable" };
  const anchorMeta = existingParsed?.frontmatter?.metadata ?? {};
  const draftMeta = parsed.frontmatter?.metadata ?? {};
  const nextFm = {
    ...parsed.frontmatter,
    name: anchorName,
    metadata: { ...anchorMeta, ...draftMeta, createdBy: anchorMeta.createdBy ?? "agent" },
  };
  const nextMd = renderSkillMarkdown(nextFm, parsed.body);
  const before = await captureSnapshot(skillsRoot, finalSkill);
  try {
    await copyDraftFiles(skillsRoot, stagingSkill, finalSkill, files, { skipSkillMd: true, verb: "patch" });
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
        ...(aiAnalysis ? { aiAnalysis } : {}),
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

/** 列出待审阅的草稿（拒绝经过符号链接的 .staging 目录）。 */
export async function listDrafts(skillsRoot) {
  const staging = path.join(skillsRoot, STAGING_DIRNAME);
  if (!(await pathInsideNoSymlink(skillsRoot, staging, { mustExist: true, allowRoot: false }))) {
    return [];
  }
  let entries;
  try {
    entries = await fs.readdir(staging, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const e of entries) {
    if (!e.isDirectory() || !isSafeSkillName(e.name)) continue;
    const text = await readExistingSkill(staging, e.name);
    const parsed = text ? parseSkillMarkdown(text) : null;
    out.push({ name: e.name, description: parsed?.frontmatter?.description ?? "", path: path.join(staging, e.name) });
  }
  return out;
}

/**
 * 根据用户批示（comment），调用 AI 分析并修订 .staging 草稿与中文简报。
 * 所有 .staging 路径均在读取前与写回前二次通过 pathInsideNoSymlink 校验，并原子落盘。
 */
export async function refineDraftWithComment(skillsRoot, name, comment, runFork) {
  if (!isSafeSkillName(name)) return { ok: false, error: "valid skill name is required" };
  const stagingRoot = path.join(skillsRoot, STAGING_DIRNAME);
  const stagingDir = path.join(stagingRoot, name);
  const skillMd = path.join(stagingDir, SKILL_FILENAME);
  const briefingPath = path.join(stagingDir, BRIEFING_FILENAME);

  const checkPaths = async () =>
    (await pathInsideNoSymlink(skillsRoot, stagingRoot, { allowRoot: false })) &&
    (await pathInsideNoSymlink(skillsRoot, stagingDir, { allowRoot: false })) &&
    (await pathInsideNoSymlink(stagingDir, skillMd, { allowRoot: false })) &&
    (await pathInsideNoSymlink(stagingDir, briefingPath, { allowRoot: false }));

  if (!(await checkPaths())) {
    return { ok: false, error: "refusing to refine draft through a symbolic link" };
  }
  const stagingStat = await lstatSafe(stagingDir);
  if (!stagingStat || !stagingStat.isDirectory()) {
    return { ok: false, error: `草稿 "${name}" 不存在或不是普通目录` };
  }
  const rawMd = await fs.readFile(skillMd, "utf8").catch(() => null);
  if (!rawMd) return { ok: false, error: `草稿 "${name}" 不存在` };

  const parsed = parseSkillMarkdown(rawMd);
  const oldBriefing = await readJsonFileSafe(briefingPath);

  if (typeof runFork !== "function") {
    return { ok: false, error: "AI 复盘通道未就绪" };
  }

  const prompt = buildRefinePrompt({
    name,
    comment,
    frontmatter: parsed?.frontmatter ?? { name },
    body: parsed?.body ?? rawMd,
  });

  const before = await captureSnapshot(skillsRoot, stagingDir);
  let rawOut;
  try {
    rawOut = await runFork(prompt);
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) };
  }
  const block = extractJsonBlock(rawOut);
  if (!block || typeof block.body !== "string" || !block.body.trim()) {
    return { ok: false, error: "AI 未能返回合法的修订 JSON" };
  }

  // TOCTOU 二次校验：异步等待 LLM 期间目录不得被替换为符号链接
  if (!(await checkPaths())) {
    return { ok: false, error: "refusing to refine draft through a symbolic link" };
  }

  const nextFm = {
    ...(parsed?.frontmatter ?? {}),
    name,
    description:
      typeof block.frontmatter?.description === "string" && block.frontmatter.description.trim()
        ? block.frontmatter.description
        : parsed?.frontmatter?.description || "",
    metadata: {
      ...(parsed?.frontmatter?.metadata ?? {}),
      createdBy: "agent",
      lastUserDirective: comment,
    },
  };
  const nextMd = renderSkillMarkdown(nextFm, block.body);
  await atomicWriteFile(skillMd, nextMd, "utf8");

  const llmBriefing =
    block.briefing && typeof block.briefing === "object" && !Array.isArray(block.briefing) ? block.briefing : {};
  const nextBriefing = {
    ...(oldBriefing && typeof oldBriefing === "object" && !Array.isArray(oldBriefing) ? oldBriefing : {}),
    ...llmBriefing,
    lastUserComment: comment,
    aiAnalysis: typeof block.aiAnalysis === "string" && block.aiAnalysis.trim()
      ? block.aiAnalysis.trim()
      : "已根据您的批示完成技能规则修订。",
  };
  await atomicWriteFile(briefingPath, JSON.stringify(nextBriefing, null, 2), "utf8");

  const after = await captureSnapshot(skillsRoot, stagingDir);
  await appendEntry(skillsRoot, {
    action: "draft_refine",
    target: path.posix.join(STAGING_DIRNAME, name),
    actor: "user",
    before,
    after,
    extra: {
      userComment: comment,
      aiAnalysis: nextBriefing.aiAnalysis,
      rationale: `用户批示修订：${comment}`,
    },
  });

  return {
    ok: true,
    name,
    aiAnalysis: nextBriefing.aiAnalysis,
    briefing: nextBriefing,
    refinedContent: nextMd,
  };
}

/**
 * 统一的「可选批示融合 + 提升/锚点补丁」领域管线（HTTP API、/evolution、review 工具共用）。
 * 先预检目标路径与归属权，再决定是否调用 LLM 修订，避免对受保护/非法目标白跑模型或污染草稿。
 */
export async function promoteDraftWithDirective(
  skillsRoot,
  name,
  {
    anchor = null,
    actor = "user",
    comment = "",
    evolveWithComment = false,
    replaceExisting = false,
    runFork = null,
  } = {},
) {
  if (!name || !isSafeSkillName(name)) {
    return { ok: false, error: anchor ? "valid name and anchor are required" : "valid skill name is required" };
  }
  if (anchor !== null && anchor !== undefined && !isSafeSkillName(anchor)) {
    return { ok: false, error: "valid name and anchor are required" };
  }

  const isPatchAnchor = Boolean(anchor && String(anchor) !== String(name));
  const targetName = isPatchAnchor ? String(anchor) : String(name);
  const trimmedComment = String(comment ?? "").trim();
  let aiAnalysis = "";
  let refinedContent = null;

  if (evolveWithComment && trimmedComment) {
    // 先预检提升目标是否合法且有权限，防止在不可入库目标上白跑 LLM 并改写 .staging
    const preflight = await validateDraftPromotion(skillsRoot, String(name), targetName, {
      replaceExisting: !isPatchAnchor && replaceExisting === true,
      patchMode: isPatchAnchor,
      requireReadableSkillMd: true,
      preflightFiles: true,
    });
    if (!preflight.ok) {
      return { ok: false, error: preflight.error };
    }
    if (typeof runFork !== "function") {
      return { ok: false, error: "AI 修订通道未就绪；草稿未入库" };
    }
    const refined = await refineDraftWithComment(skillsRoot, String(name), trimmedComment, runFork);
    if (!refined.ok) {
      return { ok: false, error: `AI 修订失败，草稿未入库：${refined.error}` };
    }
    aiAnalysis = refined.aiAnalysis;
    refinedContent = refined.refinedContent;
  }

  const result = isPatchAnchor
    ? await promoteDraftAsPatch(skillsRoot, String(name), String(anchor), {
        actor,
        comment: trimmedComment,
        aiAnalysis,
      })
    : await promoteDraft(skillsRoot, String(name), {
        actor,
        comment: trimmedComment,
        aiAnalysis,
        refinedContent,
        replaceExisting: replaceExisting === true,
      });

  return { ...result, aiAnalysis };
}

/**
 * 批量采纳草稿：先全量 preflight（路径/符号链接/用户归属），全部通过后在单次窗口内顺序落盘。
 */
export async function promoteBatchDrafts(skillsRoot, { names = null, comment = "批量审阅采纳", actor = "user" } = {}) {
  const sourceNames =
    Array.isArray(names) && names.length ? names : (await listDrafts(skillsRoot)).map((d) => d.name);
  const list = [...new Set(sourceNames.map((n) => String(n)).filter((n) => isSafeSkillName(n)))];
  if (!list.length) {
    return { ok: false, partial: false, error: "no valid draft names", promoted: [], entryIds: [], errors: [] };
  }

  const preflight = await Promise.all(list.map((n) => preflightPromoteDraft(skillsRoot, n)));
  const blocked = preflight.map((r, i) => (r.ok ? null : `${list[i]}: ${r.error}`)).filter(Boolean);
  if (blocked.length) {
    return {
      ok: false,
      partial: false,
      error: `batch preflight refused: ${blocked.join("; ")}`,
      promoted: [],
      entryIds: [],
      errors: blocked,
    };
  }

  const promoted = [];
  const entryIds = [];
  const errors = [];
  // 在单次 <50ms 批处理窗口内顺序落盘所有草稿，使 dsh-skill-filesystem 的 200ms watcher 合并为 1 次目录刷新
  for (const n of list) {
    const r = await promoteDraft(skillsRoot, n, {
      actor,
      comment: String(comment || "批量审阅采纳"),
    });
    if (r.ok) {
      promoted.push(n);
      if (r.entryId) entryIds.push(r.entryId);
    } else {
      errors.push(`${n}: ${r.error}`);
    }
  }
  const partial = errors.length > 0 && promoted.length > 0;
  return {
    ok: errors.length === 0 || partial,
    partial,
    promoted,
    entryIds,
    errors,
  };
}

