/**
 * 状态快照与只读投影（Status Read Model）
 *
 * 汇聚技能库、待审草稿、账本、遥测、节流与整理计划，产出统一状态快照：
 *   - 同时服务桌面工作台、手机 PWA、/evolution 命令与 evolution_review_center 工具
 *   - 属于纯只读领域查询层，不依赖 HTTP 传输层（消除倒挂依赖）
 *   - 复用已读技能与草稿正文传给 planTidy，避免单次状态轮询重复扫盘
 */

import fs from "node:fs/promises";
import path from "node:path";

import { listSkills, listDrafts } from "./applier.js";
import { toPublicConfig } from "./config.js";
import {
  STAGING_DIRNAME,
  ARCHIVE_DIRNAME,
  LAST_REVIEW_FILENAME,
  THROTTLE_FILENAME,
  SKILL_FILENAME,
  BRIEFING_FILENAME,
  RESOURCE_DIRS,
  isSafeSkillName,
  pathInsideNoSymlink,
  readJsonFileSafe,
} from "./fs-guard.js";
import { parseSkillMarkdown } from "./gatekeeper.js";
import { readEntries } from "./ledger.js";
import { planTidy } from "./tidy.js";
import { loadUsage, entryOf, PROTECTED_SKILLS } from "./usage.js";

/** 从 Markdown 正文提取步骤与避坑点，供无 .briefing.json 的旧草稿自动生成可视化简报。 */
export function buildFallbackBriefing(name, description, body, isPatch = false) {
  const numbered = String(body || "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => /^\d+\.\s+/.test(l))
    .slice(0, 4)
    .map((l) => l.replace(/^\d+\.\s+/, "").replace(/\*\*/g, "").slice(0, 100));
  const bullets = String(body || "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => /^[-*•]\s+/.test(l))
    .slice(0, 3)
    .map((l) => l.replace(/^[-*•]\s+/, "").replace(/\*\*/g, "").slice(0, 110));

  return {
    titleZh: `${name}（${isPatch ? "现有技能升级" : "新蒸馏技能"}）`,
    triggerZh: `当遇到与「${name}」相关的同类任务或排障场景时自动触发`,
    whatItIs: description || `从最近会话中自动提炼出的「${name}」可复用执行流程与防坑护栏。`,
    stepsZh: numbered.length
      ? numbered
      : bullets.length
        ? bullets
        : ["读取上下文并按标准顺序排查", "执行最小化改动并验证真实结果"],
    pitfallsZh: bullets.length ? bullets : ["避免未经验证直接假设根因"],
    keyRules: [...numbered, ...bullets].slice(0, 4),
    ifApprove: isPatch
      ? `升级现有「${name}」技能（原版本自动存入 SHA-256 账本，随时可一键回滚）`
      : `新增「${name}」正式技能并立即热更新生效，后续同类任务自动按此流程执行`,
    ifReject: "草稿移入归档区，正式技能库保持 0 改动，可在账本恢复",
  };
}

/** 读一个技能（或草稿）的完整 SKILL.md、资源清单与中文简报。 */
export async function readSkillDetail(skillsRoot, name, baseDir = skillsRoot, existingSkillNames = new Set()) {
  if (!isSafeSkillName(name)) return null;
  if (!(await pathInsideNoSymlink(skillsRoot, baseDir, { mustExist: true, allowRoot: true }))) {
    return null;
  }
  const dir = path.join(baseDir, name);
  const skillMd = path.join(dir, SKILL_FILENAME);
  if (
    !(await pathInsideNoSymlink(skillsRoot, dir, { mustExist: true, allowRoot: false })) ||
    !(await pathInsideNoSymlink(skillsRoot, skillMd, { mustExist: true, allowRoot: false }))
  ) {
    return null;
  }
  const text = await fs.readFile(skillMd, "utf8").catch(() => null);
  if (text === null) return null;
  const parsed = parseSkillMarkdown(text);
  const resources = [];
  for (const kind of RESOURCE_DIRS) {
    const resDir = path.join(dir, kind);
    if (!(await pathInsideNoSymlink(dir, resDir, { mustExist: true, allowRoot: false }))) continue;
    const files = await fs.readdir(resDir).catch(() => []);
    for (const f of files) resources.push(`${kind}/${f}`);
  }
  const briefingPath = path.join(dir, BRIEFING_FILENAME);
  const savedBriefing = (await pathInsideNoSymlink(dir, briefingPath, { mustExist: true, allowRoot: false }))
    ? await readJsonFileSafe(briefingPath)
    : null;
  const isPatch = existingSkillNames.has(name);
  const fallback = buildFallbackBriefing(name, parsed?.frontmatter?.description ?? "", parsed?.body ?? "", isPatch);
  const briefing =
    savedBriefing && typeof savedBriefing === "object"
      ? {
          ...fallback,
          ...savedBriefing,
          triggerZh: savedBriefing.triggerZh || fallback.triggerZh,
          stepsZh:
            Array.isArray(savedBriefing.stepsZh) && savedBriefing.stepsZh.length
              ? savedBriefing.stepsZh
              : Array.isArray(savedBriefing.keyRules) && savedBriefing.keyRules.length
                ? savedBriefing.keyRules
                : fallback.stepsZh,
          pitfallsZh:
            Array.isArray(savedBriefing.pitfallsZh) && savedBriefing.pitfallsZh.length
              ? savedBriefing.pitfallsZh
              : fallback.pitfallsZh,
        }
      : fallback;

  return {
    name,
    description: parsed?.frontmatter?.description ?? "",
    body: parsed?.body ?? "",
    frontmatter: parsed?.frontmatter ?? {},
    resources,
    briefing,
    isPatch,
    raw: text,
    path: dir,
  };
}

/** 构建完整状态快照（一次性给齐前端工作台、手机端与命令/工具所需的全部数据）。 */
export async function buildStatusSnapshot(skillsRoot, config) {
  const [skills, rawDrafts, ledger, usage, lastReview, throttleState] = await Promise.all([
    listSkills(skillsRoot),
    listDrafts(skillsRoot),
    readEntries(skillsRoot),
    loadUsage(skillsRoot),
    readJsonFileSafe(path.join(skillsRoot, LAST_REVIEW_FILENAME)),
    readJsonFileSafe(path.join(skillsRoot, THROTTLE_FILENAME)),
  ]);

  const existingSkillByName = new Map(skills.map((s) => [s.name, s]));
  const existingSkillNames = new Set(existingSkillByName.keys());
  const stagingRoot = path.join(skillsRoot, STAGING_DIRNAME);

  // 为每个草稿附上完整 body / frontmatter / resources / briefing 以及同名目标归属
  const drafts = [];
  for (const d of rawDrafts) {
    const detail = await readSkillDetail(skillsRoot, d.name, stagingRoot, existingSkillNames);
    const existing = existingSkillByName.get(d.name) ?? null;
    const base = detail ? { ...d, ...detail } : { ...d, raw: null };
    drafts.push({
      ...base,
      existingCreatedBy: existing ? (existing.createdBy ?? "user") : null,
    });
  }

  // 直接复用已加载的 skills/drafts 生成 Tidy 分组计划，避免重复扫盘与前端瀑布跳变
  const tidyPlan = drafts.length ? await planTidy(skillsRoot, { skills, drafts }).catch(() => null) : null;

  // 为每个正式技能附上 usage、生命周期、adopted 标记及完整 body/resources
  const enriched = [];
  for (const s of skills) {
    const u = entryOf(usage, s.name);
    const rawUsage = usage[s.name] ?? {};
    const detail = await readSkillDetail(skillsRoot, s.name, skillsRoot, existingSkillNames);
    enriched.push({
      ...s,
      state: u.state,
      pinned: u.pinned,
      useCount: u.useCount,
      lastUsedAt: u.lastUsedAt,
      createdAt: u.createdAt,
      adopted: Boolean(rawUsage.adopted),
      protected: PROTECTED_SKILLS.has(s.name),
      body: detail?.body ?? "",
      resources: detail?.resources ?? [],
      frontmatter: detail?.frontmatter ?? {},
      briefing: detail?.briefing ?? null,
    });
  }

  const byState = { active: 0, stale: 0, archived: 0 };
  for (const s of enriched) byState[s.state] = (byState[s.state] ?? 0) + 1;

  const agentCreated = enriched.filter((s) => s.createdBy === "agent").length;
  const unmanaged = skills.map((s) => s.name).filter((n) => !usage[n]);
  const candidates = enriched.filter((s) => !s.pinned && !s.protected);

  // 系统按时间顺序判断每条 discard 账本此刻是否仍可恢复，不再让用户点一个必败按钮
  const lastRestoreIdxByPath = new Map();
  ledger.forEach((entry, idx) => {
    if (entry.action === "restore_draft" && entry.extra?.restoredFrom) {
      lastRestoreIdxByPath.set(String(entry.extra.restoredFrom), idx);
    }
  });
  const stagingDraftNames = new Set(rawDrafts.map((d) => d.name));
  const archiveRootAbs = path.resolve(path.join(skillsRoot, ARCHIVE_DIRNAME));
  const stagingRootAbs = path.resolve(stagingRoot);
  const [archiveRootOk, stagingRootOk] = await Promise.all([
    pathInsideNoSymlink(skillsRoot, archiveRootAbs, { mustExist: true, allowRoot: false }),
    pathInsideNoSymlink(skillsRoot, stagingRootAbs, { allowRoot: false }),
  ]);

  const recentOffset = Math.max(0, ledger.length - 50);
  const recentWithIdx = ledger
    .slice(recentOffset)
    .map((e, i) => ({ e, idx: recentOffset + i }))
    .reverse();
  const recentLedger = await Promise.all(
    recentWithIdx.map(async ({ e, idx }) => {
      let restorable = false;
      let alreadyRestored = false;
      if (e.action === "discard" && e.extra?.archivedPath) {
        const rel = String(e.extra.archivedPath);
        const draftName = String(e.extra?.name ?? e.target ?? "").split("/").pop();
        const restoredAt = lastRestoreIdxByPath.get(rel);
        const abs = path.resolve(path.join(skillsRoot, rel));
        const existsSafe =
          archiveRootOk &&
          abs.startsWith(archiveRootAbs + path.sep) &&
          (await pathInsideNoSymlink(skillsRoot, abs, { mustExist: true, allowRoot: false }));
        // 若存在该 discard 之后的 restore_draft，说明此条 discard 已被恢复（即使同秒内后续新的 discard 复用了同一归档路径）
        alreadyRestored = restoredAt !== undefined && restoredAt > idx;
        if (existsSafe && stagingRootOk && !alreadyRestored && draftName && !stagingDraftNames.has(draftName)) {
          restorable = true;
        }
      }
      return {
        id: e.id,
        ts: e.ts,
        action: e.action,
        target: e.target,
        actor: e.actor,
        rationale: e.extra?.rationale ?? e.extra?.reason ?? "",
        userComment: e.extra?.userComment ?? "",
        aiAnalysis: e.extra?.aiAnalysis ?? "",
        signals: e.extra?.signals ?? [],
        confidence: e.extra?.confidence ?? "",
        absorbedInto: e.extra?.absorbedInto ?? "",
        before: e.before ?? null,
        after: e.after ?? null,
        extra: e.extra ?? {},
        files: e.after?.files?.length ?? e.before?.files?.length ?? 0,
        ...(e.action === "discard" ? { restorable, alreadyRestored } : {}),
      };
    }),
  );

  return {
    config: toPublicConfig(config, skillsRoot),
    stats: {
      skills: enriched.length,
      agentCreated,
      drafts: drafts.length,
      ledger: ledger.length,
      unmanaged: unmanaged.length,
      candidates: candidates.length,
      byState,
    },
    lastReview: lastReview ?? null,
    throttle: throttleState ?? { turnCount: 0, lastRunAt: 0 },
    tidyPlan,
    unmanaged,
    skills: enriched,
    drafts,
    recentLedger,
  };
}
