/**
 * DSH 进化（dsh-evolution）插件装配入口
 *
 * 让 DSH 拥有 Hermes 的 closed learning loop：
 *   回合结束 → 采集快照 → fork 只读复盘 → 蒸馏成技能 → 闸门校验 → 落盘草稿 → 记账
 *
 * 设计原则：
 *   1. 不侵入 DSH 内核 —— 纯插件，不改宿主
 *   2. 复用而非重造 —— 技能格式/注册表/热更新全部复用 DSH 现有能力
 *   3. 默认保守 —— 只产草稿到 .staging/，不自动落盘
 *   4. 可回滚 —— 每次变更记账，支持单条回滚
 *   5. 不污染 —— 绝不自动写权威记忆层
 */

import path from "node:path";
import z from "@deepseek-ai/schemastery";

import { Throttle } from "./lib/collector.js";
import { registerEvolutionCommands } from "./lib/commands.js";
import {
  CONFIG_DEFAULTS,
  applyEnvOverrides,
  loadPersistedConfig,
  resolveSkillsRoot,
  savePersistedConfig,
} from "./lib/config.js";
import { runConsolidation } from "./lib/consolidation.js";
import { THROTTLE_FILENAME, isSafeSkillName } from "./lib/fs-guard.js";
import { registerEvolutionHttp } from "./lib/http-api.js";
import { gcBlobs, maybeRotateLedger } from "./lib/ledger.js";
import { activeReviewChildIds } from "./lib/reflector.js";
import {
  createPromptForkRunner,
  handleTurnEnd,
  triggerManualReview,
} from "./lib/review-runner.js";
import { applyAutomaticTransitions, bumpUsage } from "./lib/usage.js";

export const name = "dsh-evolution";
export const inject = ["agents", "subagents", "commands", "tools"];

export const Config = z.object({
  enabled: z.boolean().default(false).description("是否启用 DSH 进化复盘（默认关闭，确认费用与隐私后启用）"),

  httpEnabled: z.boolean().default(CONFIG_DEFAULTS.httpEnabled).description("是否启动独立 HTTP 手机审批服务"),
  httpHost: z.string().default(CONFIG_DEFAULTS.httpHost).description("独立 HTTP 监听地址；非回环地址必须设置 httpToken"),
  httpPort: z.number().default(CONFIG_DEFAULTS.httpPort).description("独立 HTTP 端口；DSH_EVOLUTION_PORT 可覆盖"),
  httpToken: z.string().default(CONFIG_DEFAULTS.httpToken).description("HTTP 访问令牌；设置后所有 API 和手机页面均需认证"),

  skillsRoot: z
    .string()
    .default(CONFIG_DEFAULTS.skillsRoot)
    .description("技能根目录（留空则用 ~/.dsh/skills）；账本、草稿、遥测都放这里"),

  mode: z
    .union(["draft", "apply"])
    .default(CONFIG_DEFAULTS.mode)
    .description("draft=只写 .staging/ 等人工审阅（推荐）；apply=通过闸门后直接落盘"),

  minTurnsBetween: z.number().default(CONFIG_DEFAULTS.minTurnsBetween).description("两次复盘之间至少间隔多少个回合"),
  minMinutesBetween: z.number().default(CONFIG_DEFAULTS.minMinutesBetween).description("两次复盘之间至少间隔多少分钟"),

  maxMessages: z.number().default(CONFIG_DEFAULTS.maxMessages).description("快照保留的最近消息条数"),
  maxChars: z.number().default(CONFIG_DEFAULTS.maxChars).description("快照总字符上限"),

  reviewTimeoutSeconds: z.number().default(CONFIG_DEFAULTS.reviewTimeoutSeconds).description("单次复盘超时（秒）"),

  reviewModel: z
    .object({
      provider: z.string().default(CONFIG_DEFAULTS.reviewModel.provider),
      model: z.string().default(CONFIG_DEFAULTS.reviewModel.model),
      reasoningEffort: z.string().default(CONFIG_DEFAULTS.reviewModel.reasoningEffort),
    })
    .default({ ...CONFIG_DEFAULTS.reviewModel })
    .description("复盘专用模型；留空继承当前会话模型，也可指定更便宜的辅助模型"),

  curatorEnabled: z.boolean().default(CONFIG_DEFAULTS.curatorEnabled).description("是否启用技能生命周期维护（active/stale/archived）"),
  consolidate: z.boolean().default(CONFIG_DEFAULTS.consolidate).description("是否启用 LLM 建伞合并（把多个窄技能合并成类级别伞技能）"),
  consolidateDryRun: z.boolean().default(CONFIG_DEFAULTS.consolidateDryRun).description("合并时只分析不执行（默认 true，确认无误后再关掉）"),
  staleAfterDays: z.number().default(CONFIG_DEFAULTS.staleAfterDays).description("多少天未使用标记为 stale"),
  archiveAfterDays: z.number().default(CONFIG_DEFAULTS.archiveAfterDays).description("多少天未使用归档（永不删除）"),
});

export function apply(ctx, rawConfig = {}) {
  const config = { ...Config(rawConfig) };
  loadPersistedConfig(config);
  applyEnvOverrides(config);

  const skillsRoot = resolveSkillsRoot(config);
  const throttle = new Throttle({
    minTurnsBetween: config.minTurnsBetween,
    minMinutesBetween: config.minMinutesBetween,
    persistPath: path.join(skillsRoot, THROTTLE_FILENAME),
  });

  /** 每个会话的事件缓冲：sessionId -> events[] */
  const buffers = new Map();
  /** 每个会话正在跑的复盘：sessionId -> AbortController */
  const inflight = new Map();
  /** 每个会话正在跑的复盘 Promise（供 session/flush 在进程退出前等待）：sessionId -> Promise */
  const inflightPromises = new Map();

  const runPromptFork = createPromptForkRunner(ctx, config);
  const triggerReview = (targetAgent = null) =>
    triggerManualReview(ctx, { targetAgent, buffers, config, skillsRoot, throttle, inflight });
  const triggerConsolidation = ({ dryRun = true } = {}) =>
    runConsolidation(skillsRoot, { dryRun, runFork: runPromptFork });

  ctx.logger?.info?.(`[dsh-evolution] loaded · enabled=${config.enabled} · skillsRoot=${skillsRoot} · mode=${config.mode}`);

  // ---- 1. 采集：订阅会话事件，缓冲到回合结束 ----
  const offEvent = ctx.on("session/event", (session, event) => {
    if (!config.enabled) return;
    if (!session?.id || !event) return;
    // 子代理会话（含复盘 fork 自身）绝不触发复盘，防止无限递归
    if (session.header?.origin === "subagent" || activeReviewChildIds.has(session.id)) return;

    const type = event.type ?? event.kind;
    if (!type) return;

    if (type === "turn/start") {
      if (!buffers.has(session.id)) buffers.set(session.id, []);
      // 新回合到来时打断同一会话上一次未完成的复盘
      inflight.get(session.id)?.abort();
      return;
    }

    let buf = buffers.get(session.id);
    if (!buf) {
      buf = [];
      buffers.set(session.id, buf);
    }

    if (type === "turn/end") {
      const snapshotEvents = [...buf];
      const p = handleTurnEnd(session, snapshotEvents, ctx, {
        config,
        skillsRoot,
        throttle,
        inflight,
        bypassThrottle: false,
      }).finally(() => {
        if (inflightPromises.get(session.id) === p) inflightPromises.delete(session.id);
      });
      inflightPromises.set(session.id, p);
      return;
    }

    // 只缓冲我们关心的类型，避免内存膨胀
    if (
      type === "user/message" ||
      type === "assistant/message" ||
      type === "tool/call" ||
      type === "tool/result"
    ) {
      buf.push(event);
      // 硬上限：单会话最多缓冲 500 条
      if (buf.length > 500) buf.splice(0, buf.length - 500);

      // 当模型在真实会话中调用 `skill` 工具加载某个技能时，实时累加 .usage.json 的 useCount 与 lastUsedAt
      if (type === "tool/call") {
        const d = event.data && typeof event.data === "object" ? event.data : event;
        const toolName = d.name ?? d.toolName ?? event.toolName ?? event.name;
        if (toolName === "skill") {
          let argObj = d.arguments ?? event.arguments;
          if (typeof argObj === "string") {
            try {
              argObj = JSON.parse(argObj);
            } catch {
              argObj = null;
            }
          }
          const loadedName = typeof (argObj?.name ?? argObj?.skill) === "string"
            ? (argObj.name ?? argObj.skill).trim()
            : "";
          if (isSafeSkillName(loadedName)) {
            void bumpUsage(skillsRoot, loadedName);
          }
        }
      }
    }
  });

  // ---- 1b. Flush 屏障：保证 headless 等短生命周期进程在退出前等待正在进行的复盘落盘 ----
  const offFlush = ctx.on("session/flush", async (session) => {
    if (!session?.id) return;
    const pending = inflightPromises.get(session.id);
    if (pending) {
      try {
        await pending;
      } catch {
        /* 复盘内部已自行捕获，不阻塞 session flush */
      }
    }
  });

  // ---- 2. 会话销毁时清理 ----
  const offDisposed = ctx.on("session/disposed", (session) => {
    if (!session?.id) return;
    buffers.delete(session.id);
    inflight.get(session.id)?.abort();
    inflight.delete(session.id);
    inflightPromises.delete(session.id);
  });

  // ---- 3. 定时 curator：生命周期维护 + LLM 建伞合并 + 账本轮转 + blob GC ----
  let curatorStartTimer;
  let curatorInterval;
  if (config.curatorEnabled) {
    const runCurator = async () => {
      if (!config.enabled || !config.curatorEnabled) return;
      try {
        const counts = await applyAutomaticTransitions(skillsRoot, {
          staleAfterDays: config.staleAfterDays,
          archiveAfterDays: config.archiveAfterDays,
        });
        if (counts.marked_stale || counts.archived || counts.reactivated) {
          ctx.logger?.info?.(
            `[dsh-evolution] curator: stale=${counts.marked_stale} archived=${counts.archived} reactivated=${counts.reactivated}`,
          );
        }

        if (config.consolidate) {
          const result = await triggerConsolidation({ dryRun: config.consolidateDryRun });
          if (result.done?.length) {
            ctx.logger?.info?.(`[dsh-evolution] curator consolidated: ${result.done.join("; ")}`);
          } else if (result.planned?.length) {
            ctx.logger?.info?.(`[dsh-evolution] curator (dry-run) planned: ${result.planned.join("; ")}`);
          } else if (result.skipped) {
            ctx.logger?.info?.(`[dsh-evolution] curator: ${result.reason}`);
          } else if (result.errors?.length) {
            ctx.logger?.warn?.(`[dsh-evolution] curator consolidation rejected: ${result.errors.join("; ")}`);
          }
        }

        await maybeRotateLedger(skillsRoot);
        await gcBlobs(skillsRoot);
      } catch (error) {
        ctx.logger?.warn?.(`[dsh-evolution] curator failed: ${error?.message ?? error}`);
      }
    };
    // 启动 60 秒后跑一次，之后每 6 小时一次
    curatorStartTimer = setTimeout(() => {
      void runCurator();
      curatorInterval = setInterval(() => void runCurator(), 6 * 3600 * 1000);
      curatorInterval?.unref?.();
    }, 60_000);
    curatorStartTimer?.unref?.();
  }

  // ---- 4. 注册 /evolution 命令与 evolution_review_center 工具 ----
  const offCommands = registerEvolutionCommands(ctx, {
    config,
    skillsRoot,
    triggerReview,
    triggerConsolidation,
    runFork: runPromptFork,
  });

  // ---- 5. 注册 HTTP API 与独立手机审批服务 ----
  const saveConfig = (patch) => {
    if (!patch || typeof patch !== "object") return;
    savePersistedConfig(config, patch, { logger: ctx.logger });
    throttle.updateLimits?.({
      minTurnsBetween: config.minTurnsBetween,
      minMinutesBetween: config.minMinutesBetween,
    });
  };

  registerEvolutionHttp(ctx, {
    config,
    skillsRoot,
    saveConfig,
    triggerReview: () => triggerReview(null),
    runConsolidation: triggerConsolidation,
    runFork: runPromptFork,
  });

  // ---- 6. 清理 ----
  return () => {
    offEvent?.();
    offFlush?.();
    offDisposed?.();
    offCommands?.();
    if (curatorStartTimer) clearTimeout(curatorStartTimer);
    if (curatorInterval) clearInterval(curatorInterval);
    for (const c of inflight.values()) c.abort();
    inflight.clear();
    inflightPromises.clear();
    buffers.clear();
  };
}
