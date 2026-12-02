/**
 * 复盘执行与整理编排器（Review Runner）
 *
 * 封装从会话事件流到技能草稿落盘的完整闭环：
 *   - 轨迹回读与事件收集（extractSessionEvents / collectTurnEvents）
 *   - 原子写入 .last_review.json（保留最近一次 saved 记录）
 *   - 单一 Prompt Fork 执行通道（createPromptForkRunner，消除 3 处重复）
 *   - 回合结束异步复盘（handleTurnEnd）与手动触发（triggerReview / triggerConsolidation）
 */

import fs from "node:fs";
import path from "node:path";

import { applySynthesis, listSkills } from "./applier.js";
import { buildSnapshot } from "./collector.js";
import { runConsolidation } from "./consolidation.js";
import { LAST_REVIEW_FILENAME, atomicWriteFileSync } from "./fs-guard.js";
import { runReview } from "./reflector.js";
import { synthesize } from "./synthesizer.js";

/** 从 live Session 读取持久化的相关事件（当内存缓冲为空时兜底）。 */
export function extractSessionEvents(session) {
  if (!session || typeof session.seq !== "number" || typeof session.eventAt !== "function") return [];
  const out = [];
  const start = Math.max(0, session.seq - 240);
  for (let seq = start; seq < session.seq; seq += 1) {
    try {
      const ev = session.eventAt(seq);
      if (!ev) continue;
      const t = ev.type ?? ev.kind;
      if (t === "user/message" || t === "assistant/message" || t === "tool/call" || t === "tool/result") {
        out.push(ev);
      }
    } catch {
      /* ignore */
    }
  }
  return out;
}

export function collectTurnEvents(events, session) {
  if (Array.isArray(events) && events.length > 0) return events;
  return extractSessionEvents(session);
}

/** 原子写入 .last_review.json，并保留最近一次 status=saved 的历史记录供 UI 展示。 */
export function writeLastReviewState(skillsRoot, data) {
  try {
    const file = path.join(skillsRoot, LAST_REVIEW_FILENAME);
    let prev = null;
    try {
      prev = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      prev = null;
    }
    const now = new Date().toISOString();
    const lastSaved =
      data.status === "saved"
        ? { ts: now, ...data }
        : prev?.status === "saved"
          ? prev
          : prev?.lastSaved ?? null;
    atomicWriteFileSync(
      file,
      JSON.stringify({ ts: now, ...data, ...(lastSaved ? { lastSaved } : {}) }, null, 2),
      "utf8",
    );
  } catch {
    /* ignore telemetry write failure */
  }
}

/** 创建统一的只读 Prompt Fork 执行器（供批示修订、定时合并、手动合并共用）。 */
export function createPromptForkRunner(ctx, config) {
  return async (prompt) => {
    const agents = ctx.agents?.list?.() ?? [];
    const host = agents.find((a) => a?.session?.id) ?? null;
    const r = await runReview(ctx, {
      parent: host ?? null,
      transcript: "",
      promptOverride: prompt,
      timeoutMs: config.reviewTimeoutSeconds * 1000,
    });
    return r.raw ?? "";
  };
}

/**
 * 回合结束处理：判定 → 节流 → 复盘 → 蒸馏 → 落盘。
 * 全程异步，绝不阻塞主对话；在 session/flush 时由 flush 屏障等待落盘完成。
 */
export async function handleTurnEnd(
  session,
  events,
  ctx,
  { config, skillsRoot, throttle, inflight, bypassThrottle = false },
) {
  try {
    const snapshot = buildSnapshot(collectTurnEvents(events, session), {
      maxMessages: config.maxMessages,
      maxChars: config.maxChars,
    });

    const allowed = bypassThrottle ? true : throttle.tick({ worth: snapshot.worth });
    if (!snapshot.worth) {
      writeLastReviewState(skillsRoot, {
        status: "skipped",
        sessionId: session.id,
        reason: snapshot.reason,
        chars: snapshot.stats?.chars ?? 0,
      });
      return { ok: true, action: "skipped", reason: snapshot.reason };
    }
    if (!allowed) {
      writeLastReviewState(skillsRoot, {
        status: "throttled",
        sessionId: session.id,
        reason: "throttled by turn/time window",
        signals: snapshot.signals,
      });
      return { ok: true, action: "throttled", reason: "throttled by turn/time window" };
    }

    writeLastReviewState(skillsRoot, {
      status: "running",
      sessionId: session.id,
      signals: snapshot.signals,
      chars: snapshot.stats.chars,
    });
    // 新回合到来时放弃上一次未完成的复盘
    inflight.get(session.id)?.abort();
    const controller = new AbortController();
    inflight.set(session.id, controller);

    const skills = await listSkills(skillsRoot);
    const skillCatalog = skills.map((s) => `- ${s.name}: ${s.description}`);

    const reviewModel = config.reviewModel?.model
      ? {
          provider: config.reviewModel.provider,
          model: config.reviewModel.model,
          reasoningEffort: config.reviewModel.reasoningEffort || undefined,
        }
      : null;

    const parentAgent = ctx.agents?.get?.(session.id) ?? null;

    const result = await runReview(ctx, {
      parent: parentAgent,
      transcript: snapshot.transcript,
      signals: snapshot.signals,
      skillCatalog,
      model: reviewModel,
      timeoutMs: config.reviewTimeoutSeconds * 1000,
      signal: controller.signal,
    });

    if (controller.signal.aborted) {
      return { ok: false, action: "aborted", reason: "aborted by newer turn" };
    }
    if (!result.ok) {
      writeLastReviewState(skillsRoot, {
        status: "error",
        sessionId: session.id,
        error: result.error ?? "no JSON in output",
        rawPreview: (result.raw || "").slice(0, 400),
      });
      ctx.logger?.warn?.(`[dsh-evolution] review failed: ${result.error ?? "no JSON in output"}`);
      return { ok: false, action: "error", reason: result.error ?? "no JSON in output" };
    }

    const existingNames = new Set(skills.map((s) => s.name));
    const target = String(result.review?.target ?? "").trim();
    const synthesized = synthesize(result.review, {
      existingSkill: target ? existingNames.has(target) : undefined,
    });

    if (!synthesized.ok) {
      writeLastReviewState(skillsRoot, {
        status: "rejected",
        sessionId: session.id,
        errors: synthesized.errors,
        review: result.review,
      });
      ctx.logger?.warn?.(`[dsh-evolution] gate rejected: ${synthesized.errors.join("; ")}`);
      return { ok: false, action: "rejected", reason: synthesized.errors.join("; ") };
    }
    if (synthesized.action === "nothing") {
      writeLastReviewState(skillsRoot, {
        status: "nothing",
        sessionId: session.id,
        rationale: synthesized.meta?.rationale || "nothing to save",
      });
      ctx.logger?.info?.("[dsh-evolution] review found nothing to save");
      return { ok: true, action: "nothing", reason: synthesized.meta?.rationale || "nothing to save" };
    }

    const applied = await applySynthesis(skillsRoot, synthesized, {
      mode: config.mode,
      actor: "curator",
      extra: { signals: snapshot.signals, sessionId: session.id },
    });

    if (applied.ok) {
      writeLastReviewState(skillsRoot, {
        status: "saved",
        sessionId: session.id,
        mode: applied.mode,
        action: synthesized.action,
        target: synthesized.meta.target,
        written: applied.written,
        entryId: applied.entryId,
        rationale: synthesized.meta.rationale,
      });
      ctx.logger?.info?.(
        `[dsh-evolution] ${applied.mode} ${synthesized.action} "${synthesized.meta.target}" → ${applied.written.join(", ")}`,
      );
      return {
        ok: true,
        action: `${applied.mode}_${synthesized.action}`,
        target: synthesized.meta.target,
        written: applied.written,
        entryId: applied.entryId,
      };
    }
    ctx.logger?.warn?.(`[dsh-evolution] apply failed: ${applied.errors.join("; ")}`);
    return { ok: false, action: "apply_failed", reason: applied.errors.join("; ") };
  } catch (error) {
    ctx.logger?.warn?.(`[dsh-evolution] turn-end handling failed: ${error?.message ?? error}`);
    return { ok: false, action: "exception", reason: String(error?.message ?? error) };
  } finally {
    inflight.delete(session.id);
  }
}

/** 手动触发一次复盘：用指定或当前活跃会话的最近事件。 */
export async function triggerManualReview(ctx, { targetAgent = null, buffers, config, skillsRoot, throttle, inflight }) {
  const agents = ctx.agents?.list?.() ?? [];
  const rootAgents = agents.filter((a) => a?.session?.id && a.session.header?.origin !== "subagent");
  const agent = targetAgent ?? rootAgents[rootAgents.length - 1] ?? agents.find((a) => a?.session?.id) ?? null;
  if (!agent?.session) return { ok: false, error: "没有活跃会话可供复盘" };
  const events = collectTurnEvents(buffers.get(agent.session.id), agent.session);
  if (!events.length) {
    return { ok: false, error: "当前会话没有可复盘的回合事件（需要至少一个含工具调用或纠正的回合）" };
  }
  throttle.force();
  const res = await handleTurnEnd(agent.session, events, ctx, {
    config,
    skillsRoot,
    throttle,
    inflight,
    bypassThrottle: true,
  });
  return {
    ok: true,
    message: res?.written?.length
      ? `复盘完成：${res.action} "${res.target}" → ${res.written.join(", ")}`
      : `复盘完成：${res?.action ?? "nothing"}（${res?.reason ?? "无新增技能"}）`,
    detail: res,
  };
}

/** 供 UI / 命令 / 定时器触发的 LLM 建伞合并 pass。 */
export async function triggerConsolidationPass(skillsRoot, { dryRun = true, runFork }) {
  return runConsolidation(skillsRoot, { dryRun, runFork });
}
