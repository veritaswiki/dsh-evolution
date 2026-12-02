/**
 * HTTP API 传输适配器（Transport Adapter）
 *
 * 仅负责鉴权、路由分发、PWA 静态资源输出与独立监听生命周期；
 * 全部领域只读快照与磁盘写入均委托给 lib/status.js / lib/applier.js / lib/config.js。
 *
 * 路由前缀 `/dsh-evolution/api/`：
 *   GET  status        整体状态（技能、草稿、账本、lastReview、throttle、tidyPlan、配置）
 *   GET  skills        技能列表
 *   GET  drafts        待审阅草稿
 *   GET  ledger        账本记录（分页）
 *   GET  ledger/:id    单条记录详情
 *   GET  skill/:name   单个正式技能详情
 *   GET  candidates    可参与建伞合并的候选技能
 *   POST refine-draft  按批示修订草稿与中文简报
 *   POST promote       提升草稿 → 正式技能目录（支持先融合批示再落盘）
 *   POST promote-anchor 按锚点补丁或同名提升草稿
 *   POST promote-batch 批量 preflight + 采纳草稿
 *   POST discard       驳回并归档草稿（可恢复）
 *   POST restore-draft 恢复被驳回的草稿
 *   POST tidy          整理计划预览与执行
 *   POST rollback      回滚某条账本记录
 *   POST pin           固定 / 取消固定技能
 *   POST adopt         纳管无 provenance 标记的技能
 *   POST disown        取消纳管技能
 *   POST consolidate   执行 LLM 建伞合并（dryRun / apply）
 *   POST review        手动触发一次复盘
 *   POST config        校验并保存配置
 */

import fs from "node:fs/promises";
import http from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";

import {
  discardDraft,
  promoteBatchDrafts,
  promoteDraftWithDirective,
  refineDraftWithComment,
  restoreDiscardedDraft,
} from "./applier.js";
import {
  CONFIG_DEFAULTS,
  httpListenerChanged,
  httpListenerSignature,
  isLoopbackHost,
  resolveHttpPort,
  toPublicConfig,
  validateConfigPatch,
} from "./config.js";
import { listConsolidationCandidates } from "./consolidation.js";
import { isSafeSkillName } from "./fs-guard.js";
import { readEntries, rollbackEntry } from "./ledger.js";
import { MOBILE_HTML, MOBILE_ICON_SVG, MOBILE_SW, mobileManifest } from "./mobile-page.js";
import { buildStatusSnapshot, readSkillDetail } from "./status.js";
import { applyTidy, planTidy } from "./tidy.js";
import { adoptSkill, disownSkill, setUsageFlag } from "./usage.js";

const API_PREFIX = "/dsh-evolution/api/";

const PUBLIC_PWA_PATHS = new Set([
  "/dsh-evolution/manifest.webmanifest",
  "/dsh-evolution/sw.js",
  "/dsh-evolution/icon.svg",
  "/dsh-evolution/icon-180.png",
]);

const MOBILE_SHELL_PATHS = new Set([
  "/",
  "/dsh-evolution",
  "/dsh-evolution/",
  "/dsh-evolution/mobile",
  "/dsh-evolution/mobile/",
]);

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

async function servePublicPwaAsset(res, url) {
  if (url.pathname === "/dsh-evolution/manifest.webmanifest") {
    sendText(
      res,
      200,
      "application/manifest+json; charset=utf-8",
      JSON.stringify(mobileManifest(url.searchParams.get("token") ?? "")),
    );
    return true;
  }
  if (url.pathname === "/dsh-evolution/sw.js") {
    sendText(res, 200, "text/javascript; charset=utf-8", MOBILE_SW);
    return true;
  }
  if (url.pathname === "/dsh-evolution/icon.svg") {
    sendText(res, 200, "image/svg+xml; charset=utf-8", MOBILE_ICON_SVG, "public, max-age=86400");
    return true;
  }
  if (url.pathname === "/dsh-evolution/icon-180.png") {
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
    return true;
  }
  return false;
}

/**
 * 注册 HTTP 路由与独立手机审批监听。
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
      const publicAsset = PUBLIC_PWA_PATHS.has(url.pathname);
      if (standalone && config.httpToken && !publicAsset) {
        const bearer = /^Bearer (.+)$/i.exec(req.headers?.authorization ?? "")?.[1];
        if (!tokenMatches(bearer, config.httpToken) && !tokenMatches(url.searchParams.get("token"), config.httpToken)) {
          sendJson(res, 401, { ok: false, error: "Unauthorized" });
          return;
        }
      }
      if (req.method === "GET" && (await servePublicPwaAsset(res, url))) return;
      if (req.method === "GET" && MOBILE_SHELL_PATHS.has(url.pathname)) {
        const token = url.searchParams.get("token") || "";
        const html = MOBILE_HTML.replace(
          'href="/dsh-evolution/manifest.webmanifest"',
          `href="/dsh-evolution/manifest.webmanifest${token ? `?token=${encodeURIComponent(token)}` : ""}"`,
        );
        sendText(res, 200, "text/html; charset=utf-8", html);
        return;
      }
      if (!url.pathname.startsWith(API_PREFIX)) {
        res.writeHead(404);
        res.end();
        return;
      }
      const action = url.pathname.slice(API_PREFIX.length).replace(/\/$/, "");

      // ---- GET ----
      if (req.method === "GET" && action === "status") {
        sendJson(res, 200, await buildStatusSnapshot(skillsRoot, config));
        return;
      }
      if (req.method === "GET" && action === "skills") {
        const snap = await buildStatusSnapshot(skillsRoot, config);
        sendJson(res, 200, { skills: snap.skills });
        return;
      }
      if (req.method === "GET" && action === "drafts") {
        const snap = await buildStatusSnapshot(skillsRoot, config);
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
      if (req.method === "GET" && action === "candidates") {
        const candidates = await listConsolidationCandidates(skillsRoot);
        sendJson(res, 200, { candidates });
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
        const r = await promoteBatchDrafts(skillsRoot, { names, comment, actor: "user" });
        const status = !r.ok ? 400 : r.partial ? 207 : 200;
        sendJson(res, status, r);
        return;
      }

      if (req.method === "POST" && action === "promote") {
        const { name, comment, evolveWithComment, replaceExisting } = await readJsonBody(req);
        const r = await promoteDraftWithDirective(skillsRoot, name, {
          actor: "user",
          comment,
          evolveWithComment: Boolean(evolveWithComment),
          replaceExisting: replaceExisting === true,
          runFork: deps.runFork,
        });
        sendJson(res, r.ok ? 200 : 400, r);
        return;
      }

      if (req.method === "POST" && action === "promote-anchor") {
        const { name, anchor, comment, evolveWithComment, replaceExisting } = await readJsonBody(req);
        if (!name || !anchor) {
          sendJson(res, 400, { ok: false, error: "valid name and anchor are required" });
          return;
        }
        const r = await promoteDraftWithDirective(skillsRoot, name, {
          anchor,
          actor: "user",
          comment,
          evolveWithComment: Boolean(evolveWithComment),
          replaceExisting: replaceExisting === true,
          runFork: deps.runFork,
        });
        sendJson(res, r.ok ? 200 : 400, r);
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

      if (req.method === "POST" && action === "config") {
        const raw = await readJsonBody(req);
        const validated = validateConfigPatch(raw, config);
        if (!validated.ok) {
          sendJson(res, 400, { ok: false, error: validated.error });
          return;
        }
        const prevHttp = httpListenerSignature(config);
        deps.saveConfig(validated.patch);
        const nextSnap = toPublicConfig(config, skillsRoot);
        const restartRequired = httpListenerChanged(prevHttp, httpListenerSignature(nextSnap));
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
    const mount = (routeCtx) =>
      routeCtx.effect(() =>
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
    const host = config.httpHost ?? CONFIG_DEFAULTS.httpHost;
    const needsToken = !isLoopbackHost(host);
    if (needsToken && !config.httpToken) {
      ctx.logger?.warn?.(
        "[dsh-evolution] standalone HTTP listener not started: non-loopback httpHost requires a non-empty httpToken",
      );
      return;
    }
    const fixedPort = resolveHttpPort(config);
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
