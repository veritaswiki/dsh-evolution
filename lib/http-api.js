/**
 * HTTP API —— 给 UI 提供真实数据
 *
 * 路由前缀 `/dsh-evolution/api/`：
 *   GET  status        整体状态（技能数、草稿数含全文与中文简报、账本数含 before/after SHA、lastReview、throttle、配置）
 *   GET  skills        技能列表（含生命周期状态、使用次数、是否 agent 创建、是否 adopted）
 *   GET  drafts        待审阅草稿（含完整 SKILL.md 内容与中文简报 briefing）
 *   GET  ledger        账本记录（分页）
 *   GET  ledger/:id    单条记录详情（含文件清单）
 *   GET  skill/:name   单个正式技能详情（含完整 SKILL.md 正文与 resources）
 *   GET  candidates    可参与建伞合并的候选技能
 *   POST refine-draft  根据用户的强制批示（comment），让 AI 分析并修订草稿与中文简报
 *   POST promote       带用户批示提升草稿 → 正式技能目录（支持先融合批示再落盘，并清理 .staging 草稿）
 *   POST discard       带用户批示丢弃草稿（记入账本防止重复踩坑）
 *   POST rollback      回滚某条账本记录
 *   POST pin           固定 / 取消固定技能
 *   POST adopt         纳管无 provenance 标记的技能
 *   POST disown        取消纳管技能
 *   POST consolidate   执行 LLM 建伞合并（dryRun: true 预览计划 / dryRun: false 实际执行）
 *   POST review        手动触发一次复盘（对当前会话）
 *   POST config        保存配置
 */

import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

import { readEntries, rollbackEntry, appendEntry, captureSnapshot } from "./ledger.js";
import { listSkills, listDrafts, promoteDraft, promoteDraftAsPatch, preflightPromoteDraft, discardDraft, restoreDiscardedDraft, STAGING_DIRNAME } from "./applier.js";
import { MOBILE_HTML, mobileManifest, MOBILE_SW, MOBILE_ICON_SVG } from "./mobile-page.js";
import { loadUsage, entryOf, setUsageFlag, PROTECTED_SKILLS, adoptSkill, disownSkill, listUnmanaged } from "./usage.js";
import { runConsolidation, listConsolidationCandidates } from "./consolidation.js";
import { planTidy, applyTidy } from "./tidy.js";
import { parseSkillMarkdown, renderSkillMarkdown } from "./gatekeeper.js";
import { isSafeSkillName } from "./skill-name.js";
import { extractJsonBlock } from "./synthesizer.js";

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

function sendText(res, status, contentType, body, cacheControl = "no-store") {
  const buf = Buffer.from(body, "utf8");
  res.writeHead(status, {
    "content-type": contentType,
    "cache-control": cacheControl,
    "content-length": buf.length,
  });
  res.end(buf);
}

function isLoopbackHost(host) {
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

function tokenMatches(candidate, token) {
  if (typeof candidate !== "string") return false;
  // Hash both values so timingSafeEqual always receives equal-length digests.
  const digest = (value) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(candidate), digest(token));
}

function connectionOf(ctx) {
  // Cordis permits optional service lookup through get(); older hosts may lack it.
  return typeof ctx.get === "function" ? ctx.get("connection", false) : ctx.connection;
}

async function readJsonBody(req, limitBytes = 512 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limitBytes) throw new Error("request body too large");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function readJsonFileSafe(filePath) {
  try {
    const text = await fs.readFile(filePath, "utf8");
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** 从 Markdown 正文提取步骤与避坑点，供无 .briefing.json 的旧草稿自动生成可视化简报。 */
function buildFallbackBriefing(name, description, body, isPatch = false) {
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
    stepsZh: numbered.length ? numbered : (bullets.length ? bullets : ["读取上下文并按标准顺序排查", "执行最小化改动并验证真实结果"]),
    pitfallsZh: bullets.length ? bullets : ["避免未经验证直接假设根因"],
    keyRules: [...numbered, ...bullets].slice(0, 4),
    ifApprove: isPatch
      ? `升级现有「${name}」技能（原版本自动存入 SHA-256 账本，随时可一键回滚）`
      : `新增「${name}」正式技能并立即热更新生效，后续同类任务自动按此流程执行`,
    ifReject: `草稿移入归档区，正式技能库保持 0 改动，可在账本恢复`,
  };
}

/** 读一个技能的完整 SKILL.md、资源清单与中文简报。 */
async function readSkillDetail(skillsRoot, name, baseDir = skillsRoot, existingSkillNames = new Set()) {
  const dir = path.join(baseDir, name);
  const text = await fs.readFile(path.join(dir, "SKILL.md"), "utf8").catch(() => null);
  if (text === null) return null;
  const parsed = parseSkillMarkdown(text);
  const resources = [];
  for (const kind of ["references", "templates", "scripts", "assets"]) {
    const files = await fs.readdir(path.join(dir, kind)).catch(() => []);
    for (const f of files) resources.push(`${kind}/${f}`);
  }
  const savedBriefing = await readJsonFileSafe(path.join(dir, ".briefing.json"));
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

/** 构建完整状态快照（一次性给齐前端 5 个标签页所需的全部核心数据）。 */
export async function buildSnapshot(skillsRoot, config) {
  const [skills, rawDrafts, ledger, usage, lastReview, throttleState] = await Promise.all([
    listSkills(skillsRoot),
    listDrafts(skillsRoot),
    readEntries(skillsRoot),
    loadUsage(skillsRoot),
    readJsonFileSafe(path.join(skillsRoot, ".last_review.json")),
    readJsonFileSafe(path.join(skillsRoot, ".throttle.json")),
  ]);

  const existingSkillByName = new Map(skills.map((s) => [s.name, s]));
  const existingSkillNames = new Set(existingSkillByName.keys());

  // 为每个草稿附上完整 body / frontmatter / resources / briefing 以及同名目标归属
  const drafts = [];
  for (const d of rawDrafts) {
    const detail = await readSkillDetail(
      skillsRoot,
      d.name,
      path.join(skillsRoot, STAGING_DIRNAME),
      existingSkillNames,
    );
    const existing = existingSkillByName.get(d.name) ?? null;
    const base = detail ? { ...d, ...detail } : d;
    drafts.push({
      ...base,
      existingCreatedBy: existing ? (existing.createdBy ?? "user") : null,
    });
  }

  // 直接在状态快照里附带 Tidy 分组计划，消除前端先渲染平铺再跳变分组的闪烁与额外往返
  const tidyPlan = drafts.length ? await planTidy(skillsRoot).catch(() => null) : null;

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
  const unmanaged = await listUnmanaged(
    skillsRoot,
    skills.map((s) => s.name),
  );
  const candidates = enriched.filter((s) => !s.pinned && !s.protected);

  // 系统按时间顺序判断每条 discard 账本此刻是否仍可恢复，不再让用户点一个必败按钮
  const lastRestoreIdxByPath = new Map();
  ledger.forEach((entry, idx) => {
    if (entry.action === "restore_draft" && entry.extra?.restoredFrom) {
      lastRestoreIdxByPath.set(String(entry.extra.restoredFrom), idx);
    }
  });
  const stagingDraftNames = new Set(rawDrafts.map((d) => d.name));
  const archiveRootAbs = path.resolve(path.join(skillsRoot, ".archive"));
  const stagingRootAbs = path.resolve(path.join(skillsRoot, STAGING_DIRNAME));
  const [archiveRootStat, stagingRootStat] = await Promise.all([
    fs.lstat(archiveRootAbs).catch(() => null),
    fs.lstat(stagingRootAbs).catch(() => null),
  ]);
  const archiveRootOk = Boolean(archiveRootStat && !archiveRootStat.isSymbolicLink());
  const stagingRootOk = !stagingRootStat || !stagingRootStat.isSymbolicLink();

  const noSymlinkBelow = async (baseAbs, targetAbs) => {
    if (!targetAbs.startsWith(baseAbs + path.sep)) return false;
    const rel = path.relative(baseAbs, targetAbs);
    let cur = baseAbs;
    for (const part of rel.split(path.sep).filter(Boolean)) {
      cur = path.join(cur, part);
      const st = await fs.lstat(cur).catch(() => null);
      if (!st || st.isSymbolicLink()) return false;
    }
    return true;
  };

  const recentOffset = Math.max(0, ledger.length - 50);
  const recentWithIdx = ledger.slice(recentOffset).map((e, i) => ({ e, idx: recentOffset + i })).reverse();
  const recentLedger = await Promise.all(
    recentWithIdx.map(async ({ e, idx }) => {
      let restorable = false;
      let alreadyRestored = false;
      if (e.action === "discard" && e.extra?.archivedPath) {
        const rel = String(e.extra.archivedPath);
        const draftName = String(e.extra?.name ?? e.target ?? "").split("/").pop();
        const restoredAt = lastRestoreIdxByPath.get(rel);
        const abs = path.resolve(path.join(skillsRoot, rel));
        const existsSafe = archiveRootOk && (await noSymlinkBelow(archiveRootAbs, abs));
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
    config: {
      enabled: config.enabled,
      mode: config.mode,
      skillsRoot,
      httpEnabled: config.httpEnabled !== false,
      httpHost: config.httpHost ?? "127.0.0.1",
      httpPort: config.httpPort ?? 18890,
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
    },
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

/**
 * 根据用户的强制批示（comment），调用 AI 分析并修订草稿。
 */
export async function refineDraftWithComment(skillsRoot, name, comment, runFork) {
  if (!isSafeSkillName(name)) return { ok: false, error: "valid skill name is required" };
  const stagingDir = path.join(skillsRoot, STAGING_DIRNAME, name);
  const stagingStat = await fs.lstat(stagingDir).catch(() => null);
  if (!stagingStat || stagingStat.isSymbolicLink()) {
    return { ok: false, error: `草稿 "${name}" 不存在或不是普通目录` };
  }
  const rawMd = await fs.readFile(path.join(stagingDir, "SKILL.md"), "utf8").catch(() => null);
  if (!rawMd) return { ok: false, error: `草稿 "${name}" 不存在` };

  const parsed = parseSkillMarkdown(rawMd);
  const oldBriefing = await readJsonFileSafe(path.join(stagingDir, ".briefing.json"));

  if (typeof runFork !== "function") {
    return { ok: false, error: "AI 复盘通道未就绪" };
  }

  const prompt = `你现在是DSH 进化引擎的「用户批示融合器」。
用户审阅了待审技能草稿 \`${name}\`，并提交了如下调整想法/批示：

【用户的想法/调整指令】：
${comment}

【当前草稿 frontmatter】：
${JSON.stringify(parsed?.frontmatter ?? { name }, null, 2)}

【当前草稿正文 (SKILL.md)】：
${parsed?.body ?? rawMd}

请你保持原草稿本身的风格（即 Hermes 标准格式），仅将【用户的想法/调整指令】精准插入或调整到对应的步骤/规则中。
并同步更新给用户看的可视化中文简报字段（\`briefing\`）与一句简短的中文调整说明（\`aiAnalysis\`）。
只输出一个 fenced JSON 块：

\`\`\`json
{
  "action": "patch",
  "aiAnalysis": "<一句话中文说明：已将您的哪条想法插入到了哪个步骤或规则中>",
  "frontmatter": {
    "name": "${name}",
    "description": "<保持或微调描述>"
  },
  "body": "<融入用户想法后的完整 SKILL.md 正文>",
  "briefing": {
    "titleZh": "<简短中文标题>",
    "triggerZh": "<一句话中文：什么场景下触发该技能>",
    "whatItIs": "<一句话中文：这个技能代表了什么核心经验>",
    "ifApprove": "<同意后的效果说明（中文）>",
    "ifReject": "<不同意后的效果说明（中文）>"
  }
}
\`\`\``;

  const before = await captureSnapshot(skillsRoot, stagingDir);
  const rawOut = await runFork(prompt);
  const block = extractJsonBlock(rawOut);
  if (!block || !block.body) {
    return { ok: false, error: "AI 未能返回合法的修订 JSON" };
  }

  const nextFm = {
    ...(parsed?.frontmatter ?? {}),
    name,
    description: block.frontmatter?.description || parsed?.frontmatter?.description || "",
    metadata: {
      ...(parsed?.frontmatter?.metadata ?? {}),
      createdBy: "agent",
      lastUserDirective: comment,
    },
  };
  const nextMd = renderSkillMarkdown(nextFm, block.body);
  await fs.writeFile(path.join(stagingDir, "SKILL.md"), nextMd, "utf8");

  const nextBriefing = {
    ...(oldBriefing ?? {}),
    ...(block.briefing ?? {}),
    lastUserComment: comment,
    aiAnalysis: block.aiAnalysis || "已根据您的批示完成技能规则修订。",
  };
  await fs.writeFile(path.join(stagingDir, ".briefing.json"), JSON.stringify(nextBriefing, null, 2), "utf8");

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
 * 注册 HTTP 路由。
 *
 * @param {object} ctx
 * @param {object} deps { config, skillsRoot, saveConfig, triggerReview, runConsolidation, runFork }
 */
export function registerEvolutionHttp(ctx, deps) {
  const handleRequest = async (req, res, connection, standalone = false) => {
    try {
      // The host's trust/authentication fence runs before URL, body or private data reads.
      if (typeof connection?.requestRejection === "function") {
        const rejection = connection.requestRejection(req);
        if (rejection === 401 || rejection === 403) {
          sendJson(res, rejection, { ok: false, error: rejection === 401 ? "Unauthorized" : "Forbidden" });
          return;
        }
      }
      // 仅用于解析相对路径，不发起任何网络请求。
      const url = new URL(req.url ?? "/", "http://placeholder.invalid");
      const { config, skillsRoot } = deps;
      // 静态 PWA 资源不含会话数据，允许在带 token 的部署里被浏览器直接取用。
      const publicAsset =
        url.pathname === "/dsh-evolution/manifest.webmanifest" ||
        url.pathname === "/dsh-evolution/sw.js" ||
        url.pathname === "/dsh-evolution/icon.svg" ||
        url.pathname === "/dsh-evolution/icon-180.png";
      if (standalone && config.httpToken && !publicAsset) {
        const bearer = /^Bearer (.+)$/i.exec(req.headers?.authorization ?? "")?.[1];
        if (!tokenMatches(bearer, config.httpToken) && !tokenMatches(url.searchParams.get("token"), config.httpToken)) {
          sendJson(res, 401, { ok: false, error: "Unauthorized" });
          return;
        }
      }
      if (req.method === "GET" && url.pathname === "/dsh-evolution/manifest.webmanifest") {
        sendText(
          res,
          200,
          "application/manifest+json; charset=utf-8",
          JSON.stringify(mobileManifest(url.searchParams.get("token") ?? "")),
        );
        return;
      }
      if (req.method === "GET" && url.pathname === "/dsh-evolution/sw.js") {
        sendText(res, 200, "text/javascript; charset=utf-8", MOBILE_SW);
        return;
      }
      if (req.method === "GET" && url.pathname === "/dsh-evolution/icon.svg") {
        sendText(res, 200, "image/svg+xml; charset=utf-8", MOBILE_ICON_SVG, "public, max-age=86400");
        return;
      }
      if (req.method === "GET" && url.pathname === "/dsh-evolution/icon-180.png") {
        try {
          const buf = await fs.readFile(new URL("../assets/icon-180.png", import.meta.url));
          res.writeHead(200, {
            "content-type": "image/png",
            "cache-control": "public, max-age=86400",
            "content-length": buf.length,
          });
          res.end(buf);
        } catch {
          res.writeHead(404);
          res.end();
        }
        return;
      }
      if (
        req.method === "GET" &&
        (url.pathname === "/" ||
          url.pathname === "/dsh-evolution" ||
          url.pathname === "/dsh-evolution/" ||
          url.pathname === "/dsh-evolution/mobile" ||
          url.pathname === "/dsh-evolution/mobile/")
      ) {
        const token = url.searchParams.get("token") || "";
        const html = MOBILE_HTML.replace(
          'href="/dsh-evolution/manifest.webmanifest"',
          `href="/dsh-evolution/manifest.webmanifest${token ? `?token=${encodeURIComponent(token)}` : ""}"`,
        );
        sendText(res, 200, "text/html; charset=utf-8", html);
        return;
      }
      const prefix = "/dsh-evolution/api/";
      if (!url.pathname.startsWith(prefix)) {
        res.writeHead(404);
        res.end();
        return;
      }
      const action = url.pathname.slice(prefix.length).replace(/\/$/, "");
      // ---- GET ----
      if (req.method === "GET" && action === "status") {
        sendJson(res, 200, await buildSnapshot(skillsRoot, config));
        return;
      }

      if (req.method === "GET" && action === "skills") {
        const snap = await buildSnapshot(skillsRoot, config);
        sendJson(res, 200, { skills: snap.skills });
        return;
      }

      if (req.method === "GET" && action === "drafts") {
        const snap = await buildSnapshot(skillsRoot, config);
        sendJson(res, 200, { drafts: snap.drafts });
        return;
      }

      if (req.method === "GET" && action === "ledger") {
        const limit = Number(url.searchParams.get("limit") ?? 100);
        const entries = await readEntries(skillsRoot, { limit });
        sendJson(res, 200, { entries: entries.reverse() });
        return;
      }

      if (req.method === "GET" && action.startsWith("ledger/")) {
        const id = action.slice("ledger/".length);
        const entries = await readEntries(skillsRoot);
        const entry = entries.find((e) => e.id === id);
        if (!entry) {
          sendJson(res, 404, { ok: false, error: "ledger entry not found" });
          return;
        }
        sendJson(res, 200, { entry });
        return;
      }

      if (req.method === "GET" && action.startsWith("skill/")) {
        const name = decodeURIComponent(action.slice("skill/".length));
        if (!isSafeSkillName(name)) {
          sendJson(res, 400, { ok: false, error: "valid skill name is required" });
          return;
        }
        const detail = await readSkillDetail(skillsRoot, name);
        if (!detail) {
          sendJson(res, 404, { ok: false, error: "skill not found" });
          return;
        }
        sendJson(res, 200, { skill: detail });
        return;
      }

      // ---- POST ----
      if (req.method === "POST" && action === "refine-draft") {
        const { name, comment } = await readJsonBody(req);
        if (!name) {
          sendJson(res, 400, { ok: false, error: "name is required" });
          return;
        }
        if (!comment || !String(comment).trim()) {
          sendJson(res, 400, { ok: false, error: "请先填写您的审阅批示（想法或修改要求）" });
          return;
        }
        const r = await refineDraftWithComment(skillsRoot, name, String(comment).trim(), deps.runFork);
        sendJson(res, r.ok ? 200 : 400, r);
        return;
      }

      if (req.method === "POST" && action === "tidy") {
        const { dryRun, comment, only } = await readJsonBody(req);
        const plan = await planTidy(skillsRoot);
        if (dryRun !== false) {
          sendJson(res, 200, { ok: true, dryRun: true, plan });
          return;
        }
        // UI 可以把「采纳同名升级」与「清理无效草稿」拆成两个独立动作；
        // 不传 only 时保持旧行为，一次处理全部机械动作。
        const scoped =
          only === "auto"
            ? { ...plan, corrupt: [], autoDrop: [] }
            : only === "cleanup"
              ? { ...plan, autoPromote: [] }
              : plan;
        const applied = await applyTidy(skillsRoot, scoped, {
          actor: "user",
          comment: String(comment || (only === "cleanup" ? "清理无效草稿" : "一键整理")),
        });
        const partial = applied.errors.length > 0 && applied.done.length > 0;
        const status = applied.errors.length && !applied.done.length ? 400 : partial ? 207 : 200;
        sendJson(res, status, {
          ok: applied.errors.length === 0 || partial,
          partial,
          dryRun: false,
          plan,
          done: applied.done,
          promoted: applied.promoted ?? [],
          discarded: applied.discarded ?? [],
          errors: applied.errors,
          ...(applied.errors.length ? { error: applied.errors.join("；") } : {}),
          discardedEntryIds: applied.discardedEntryIds ?? [],
        });
        return;
      }

      if (req.method === "POST" && action === "promote-batch") {
        const { names, comment } = await readJsonBody(req);
        const list = [...new Set((Array.isArray(names) && names.length ? names : (await listDrafts(skillsRoot)).map((d) => d.name))
          .map((n) => String(n))
          .filter((n) => isSafeSkillName(n)))];
        if (!list.length) {
          sendJson(res, 400, { ok: false, error: "no valid draft names" });
          return;
        }
        const promoted = [];
        const entryIds = [];
        const errors = [];
        // Preflight the whole batch with the same path/ownership rules as a single promote.
        const preflight = await Promise.all(list.map((n) => preflightPromoteDraft(skillsRoot, n)));
        const blocked = preflight
          .map((r, i) => (r.ok ? null : `${list[i]}: ${r.error}`))
          .filter(Boolean);
        if (blocked.length) {
          sendJson(res, 400, {
            ok: false,
            error: `batch preflight refused: ${blocked.join("; ")}`,
            promoted: [],
            entryIds: [],
            errors: blocked,
          });
          return;
        }
        // 在单次 <50ms 批处理窗口内顺序落盘所有草稿，使 dsh-skill-filesystem 的 200ms watcher 合并为 1 次目录刷新
        for (const n of list) {
          const r = await promoteDraft(skillsRoot, String(n), {
            actor: "user",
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
        sendJson(res, errors.length && !promoted.length ? 400 : partial ? 207 : 200, {
          ok: errors.length === 0 || partial,
          partial,
          promoted,
          entryIds,
          errors,
        });
        return;
      }

      if (req.method === "POST" && action === "promote") {
        const { name, comment, evolveWithComment, replaceExisting } = await readJsonBody(req);
        if (!name || !isSafeSkillName(name)) {
          sendJson(res, 400, { ok: false, error: "valid skill name is required" });
          return;
        }
        const trimmedComment = String(comment ?? "").trim();
        let aiAnalysis = "";
        let refinedContent = null;

        if (evolveWithComment && trimmedComment) {
          if (typeof deps.runFork !== "function") {
            sendJson(res, 400, { ok: false, error: "AI 修订通道未就绪；草稿未入库" });
            return;
          }
          const refined = await refineDraftWithComment(skillsRoot, name, trimmedComment, deps.runFork);
          if (!refined.ok) {
            sendJson(res, 400, { ok: false, error: `AI 修订失败，草稿未入库：${refined.error}` });
            return;
          }
          aiAnalysis = refined.aiAnalysis;
          refinedContent = refined.refinedContent;
        }

        const r = await promoteDraft(skillsRoot, name, {
          actor: "user",
          comment: trimmedComment,
          aiAnalysis,
          refinedContent,
          replaceExisting: replaceExisting === true,
        });
        sendJson(res, r.ok ? 200 : 400, { ...r, aiAnalysis });
        return;
      }

      if (req.method === "POST" && action === "promote-anchor") {
        const { name, anchor, comment, evolveWithComment, replaceExisting } = await readJsonBody(req);
        if (!name || !anchor || !isSafeSkillName(name) || !isSafeSkillName(anchor)) {
          sendJson(res, 400, { ok: false, error: "valid name and anchor are required" });
          return;
        }
        const trimmedComment = String(comment ?? "").trim();
        let refinedContent = null;
        let aiAnalysis = "";
        if (evolveWithComment && trimmedComment) {
          if (typeof deps.runFork !== "function") {
            sendJson(res, 400, { ok: false, error: "AI 修订通道未就绪；草稿未入库" });
            return;
          }
          const refined = await refineDraftWithComment(skillsRoot, name, trimmedComment, deps.runFork);
          if (!refined.ok) {
            sendJson(res, 400, { ok: false, error: `AI 修订失败，草稿未入库：${refined.error}` });
            return;
          }
          refinedContent = refined.refinedContent;
          aiAnalysis = refined.aiAnalysis;
        }
        const r =
          String(anchor) !== String(name)
            ? await promoteDraftAsPatch(skillsRoot, String(name), String(anchor), {
                actor: "user",
                comment: trimmedComment,
              })
            : await promoteDraft(skillsRoot, String(name), {
                actor: "user",
                comment: trimmedComment,
                refinedContent,
                aiAnalysis,
                replaceExisting: replaceExisting === true,
              });
        sendJson(res, r.ok ? 200 : 400, { ...r, aiAnalysis });
        return;
      }

      if (req.method === "POST" && action === "discard") {
        const { name, comment } = await readJsonBody(req);
        if (!name || !isSafeSkillName(name)) {
          sendJson(res, 400, { ok: false, error: "valid skill name is required" });
          return;
        }
        const r = await discardDraft(skillsRoot, String(name), {
          actor: "user",
          comment: String(comment ?? ""),
        });
        sendJson(res, r.ok ? 200 : 400, r);
        return;
      }

      if (req.method === "POST" && action === "restore-draft") {
        const { id } = await readJsonBody(req);
        if (!id) {
          sendJson(res, 400, { ok: false, error: "id is required" });
          return;
        }
        const r = await restoreDiscardedDraft(skillsRoot, String(id));
        sendJson(res, r.ok ? 200 : 400, r);
        return;
      }

      if (req.method === "POST" && action === "rollback") {
        const { id } = await readJsonBody(req);
        if (!id) {
          sendJson(res, 400, { ok: false, error: "id is required" });
          return;
        }
        const entries = await readEntries(skillsRoot);
        const target = entries.find((e) => e.id === id);
        if (target?.action === "discard") {
          sendJson(res, 400, { ok: false, error: "驳回的草稿请用「恢复草稿」撤销，不要回滚到正式库" });
          return;
        }
        const r = await rollbackEntry(skillsRoot, id);
        sendJson(res, r.ok ? 200 : 400, r);
        return;
      }

      if (req.method === "POST" && action === "pin") {
        const { name, pinned } = await readJsonBody(req);
        if (!name || !isSafeSkillName(name)) {
          sendJson(res, 400, { ok: false, error: "valid skill name is required" });
          return;
        }
        const r = await setUsageFlag(skillsRoot, name, { pinned: Boolean(pinned) });
        sendJson(res, 200, { ok: true, usage: r });
        return;
      }

      if (req.method === "POST" && action === "adopt") {
        const { name } = await readJsonBody(req);
        if (!name || !isSafeSkillName(name)) {
          sendJson(res, 400, { ok: false, error: "valid skill name is required" });
          return;
        }
        const r = await adoptSkill(skillsRoot, name);
        sendJson(res, r.ok ? 200 : 400, r);
        return;
      }

      if (req.method === "POST" && action === "disown") {
        const { name } = await readJsonBody(req);
        if (!name || !isSafeSkillName(name)) {
          sendJson(res, 400, { ok: false, error: "valid skill name is required" });
          return;
        }
        const r = await disownSkill(skillsRoot, name);
        sendJson(res, r.ok ? 200 : 400, r);
        return;
      }

      if (req.method === "POST" && action === "consolidate") {
        const body = await readJsonBody(req);
        const dryRun = body.dryRun !== false;
        const r = await deps.runConsolidation({ dryRun });
        sendJson(res, r.ok ? 200 : 400, r);
        return;
      }

      if (req.method === "GET" && action === "candidates") {
        const c = await listConsolidationCandidates(skillsRoot);
        sendJson(res, 200, { candidates: c });
        return;
      }

      if (req.method === "POST" && action === "config") {
        const raw = await readJsonBody(req);
        const patch = raw && typeof raw === "object" && !Array.isArray(raw) ? { ...raw } : {};
        if (patch.httpEnabled !== undefined) patch.httpEnabled = Boolean(patch.httpEnabled);
        if (patch.httpHost !== undefined) patch.httpHost = String(patch.httpHost).trim();
        if (patch.httpToken !== undefined) patch.httpToken = String(patch.httpToken).trim();
        for (const numKey of [
          "httpPort",
          "minTurnsBetween",
          "minMinutesBetween",
          "maxMessages",
          "maxChars",
          "reviewTimeoutSeconds",
          "staleAfterDays",
          "archiveAfterDays",
        ]) {
          if (patch[numKey] !== undefined) {
            const n = Number(patch[numKey]);
            if (!Number.isFinite(n)) {
              sendJson(res, 400, { ok: false, error: `参数 ${numKey} 必须是有效数字` });
              return;
            }
            patch[numKey] = n;
          }
        }
        if (patch.httpHost !== undefined || patch.httpToken !== undefined || (patch.httpEnabled !== undefined && patch.httpEnabled !== false)) {
          const nextEnabled = patch.httpEnabled !== undefined ? patch.httpEnabled : config.httpEnabled !== false;
          const nextHost = String(patch.httpHost !== undefined ? patch.httpHost : (config.httpHost ?? "127.0.0.1")).trim();
          const nextToken = String(patch.httpToken !== undefined ? patch.httpToken : (config.httpToken ?? "")).trim();
          if (nextEnabled && (!nextHost || !isLoopbackHost(nextHost)) && !nextToken) {
            sendJson(res, 400, { ok: false, error: "非本机回环地址监听必须设置访问令牌" });
            return;
          }
        }
        const prevHttp = {
          enabled: config.httpEnabled !== false,
          host: String(config.httpHost ?? "127.0.0.1"),
          port: Number(config.httpPort ?? 18890),
        };
        deps.saveConfig(patch);
        const nextSnap = (await buildSnapshot(skillsRoot, config)).config;
        const restartRequired =
          prevHttp.enabled !== (nextSnap.httpEnabled !== false) ||
          prevHttp.host !== String(nextSnap.httpHost ?? "127.0.0.1") ||
          prevHttp.port !== Number(nextSnap.httpPort ?? 18890);
        sendJson(res, 200, { ok: true, config: nextSnap, restartRequired });
        return;
      }

      if (req.method === "POST" && action === "review") {
        const r = await deps.triggerReview();
        sendJson(res, r.ok ? 200 : 400, r);
        return;
      }

      sendJson(res, 404, { ok: false, error: `unknown action: ${action}` });
    } catch (error) {
      sendJson(res, 500, { ok: false, error: String(error?.message ?? error) });
    }
  };

  // 1. 挂载到 DSH 主 WebServer
  ctx.inject(["webServer"], (webCtx) => {
    const mount = (routeCtx) => routeCtx.effect(() =>
      routeCtx.webServer.register({
        kind: "prefix",
        path: "/dsh-evolution",
        handler: (req, res) => handleRequest(req, res, connectionOf(routeCtx), false),
      }),
    );
    // A required connection injection would prevent mounting on older hosts.
    // Still look it up per request so a service arriving later cannot bypass it.
    if (connectionOf(webCtx)) webCtx.inject(["webServer", "connection"], mount);
    else mount(webCtx);
  });

  // 2. 独立服务默认仅回环可达；LAN / Tailscale 暴露必须显式配置令牌。
  ctx.effect(() => {
    const { config } = deps;
    if (config.httpEnabled === false) return;
    const host = config.httpHost ?? "127.0.0.1";
    const needsToken = !isLoopbackHost(host);
    if (needsToken && !config.httpToken) {
      ctx.logger?.warn?.("[dsh-evolution] standalone HTTP listener not started: non-loopback httpHost requires a non-empty httpToken");
      return;
    }
    const fixedPort = Number(process.env.DSH_EVOLUTION_PORT || (config.httpPort ?? 18890));
    const srv = http.createServer((req, res) => {
      // Config can be changed live: removing the token must never open a LAN listener.
      if (needsToken && !config.httpToken) {
        sendJson(res, 401, { ok: false, error: "Non-loopback HTTP requires httpToken" });
        return;
      }
      void handleRequest(req, res, undefined, true);
    });
    srv.on("error", (error) => {
      ctx.logger?.warn?.(`[dsh-evolution] standalone HTTP listener failed: ${error.code ?? "unknown error"}`);
    });
    srv.listen(fixedPort, host);
    srv.unref?.();
    return () => {
      try {
        srv.close();
      } catch {
        /* ignore */
      }
    };
  });
}
