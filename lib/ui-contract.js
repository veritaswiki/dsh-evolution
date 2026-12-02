/**
 * 前后端共享 UI 契约（UI Contract SSOT）
 *
 * 桌面工作台（client.js）与手机 PWA（lib/mobile-page.js）共用的权威规范：
 *   - 统一 Apple 动效曲线与节奏（MOTION_TOKENS）
 *   - 快捷批示预设（QUICK_IDEAS）
 *   - 账本动作中文映射（LEDGER_ACTION_LABELS）
 *   - 复盘状态中文映射（REVIEW_STATUS_LABELS）
 *   - 错误信息友好化规则（FRIENDLY_ERROR_RULES / formatFriendlyError）
 *
 * `lib/mobile-page.js` 直接导入并在渲染时注入；`client.js` 保持零构建独立执行，
 * 其内置契约块由 `tools/verify-architecture.mjs` 在 CI 中自动校验与本文件 100% 同步。
 */

export const MOTION_TOKENS = Object.freeze({
  easeOut: "cubic-bezier(0.22, 1, 0.36, 1)",
  easeApple: "cubic-bezier(0.32, 0.72, 0, 1)",
  easeSpring: "cubic-bezier(0.34, 1.24, 0.64, 1)",
  easeIn: "cubic-bezier(0.4, 0, 1, 1)",
  dInstant: "90ms",
  dFast: "150ms",
  dMid: "240ms",
  dSlow: "320ms",
});

export const QUICK_IDEAS = Object.freeze([
  Object.freeze({
    id: "backup",
    label: "改前先备份",
    text: "补充要求：修改任何文件或配置前必须先创建备份",
  }),
  Object.freeze({
    id: "readonly",
    label: "先只读诊断",
    text: "补充要求：必须先通过只读命令确认根因证据再修改",
  }),
  Object.freeze({
    id: "concise",
    label: "精简步骤",
    text: "精简描述，只保留最核心的可执行命令与判断条件",
  }),
]);

export const LEDGER_ACTION_LABELS = Object.freeze({
  create: "新建",
  promote: "入库",
  patch: "补丁",
  rollback: "回滚",
  discard: "驳回",
  restore_draft: "恢复草稿",
  draft_create: "新建草稿",
  draft_patch: "更新草稿",
  draft_refine: "草稿修订",
  draft_update: "更新草稿",
  draft_add_reference: "新增引用",
  curator_create: "维护新建",
  curator_patch: "维护补丁",
  curator_write_file: "维护写入",
  curator_archive: "维护归档",
  adopt: "纳管",
  pin: "固定",
  disown: "脱离",
  consolidate: "建伞合并",
  tidy: "整理",
});

export const REVIEW_STATUS_LABELS = Object.freeze({
  saved: "已保存新草稿",
  applied: "已直接写入正式技能库",
  nothing: "本回合没有值得复盘的新技能",
  skipped: "本回合没有值得复盘的信号",
  throttled: "本回合被节流跳过",
  running: "正在复盘中",
  error: "上次复盘未成功，可稍后重试",
  rejected: "模型输出未通过安全校验",
  apply_failed: "写入技能文件时出错",
});

export const FRIENDLY_ERROR_FALLBACK = "操作未能完成，请稍后重试";

/** 序列化友好的错误翻译规则（按顺序匹配，大小写不敏感）。 */
export const FRIENDLY_ERROR_RULES = Object.freeze([
  Object.freeze({
    pattern: "Failed to fetch|NetworkError|Load failed",
    message: "暂时连不上服务，请检查网络或 DSH 是否正在运行",
  }),
  Object.freeze({
    pattern: "Unauthorized|HTTP 401",
    message: "访问令牌未通过验证，请重新打开带令牌的链接",
  }),
  Object.freeze({
    pattern: "Forbidden|HTTP 403",
    message: "当前连接没有操作权限",
  }),
  Object.freeze({
    pattern: "user-owned",
    message: "同名技能是你手写或外部导入的，已拦截自动覆盖；如需替换请单条确认",
  }),
  Object.freeze({
    pattern: "already back in \\.staging",
    message: "这份草稿已经回到待审列表了",
  }),
  Object.freeze({
    pattern: "archived draft is missing",
    message: "归档文件已不存在，无法重复恢复",
  }),
  Object.freeze({
    pattern: "symbolic link|symlink",
    message: "目标路径包含符号链接，出于安全限制已拒绝写入",
  }),
  Object.freeze({
    pattern: "batch preflight refused",
    message: "批量采纳已自动中止：组内存在受保护的同名技能，已保持 0 改动",
  }),
  Object.freeze({
    pattern: "request body too large",
    message: "提交内容过大，请精简后再试",
  }),
]);

const COMPILED_ERROR_RULES = Object.freeze(
  FRIENDLY_ERROR_RULES.map((rule) => Object.freeze({ re: new RegExp(rule.pattern, "i"), message: rule.message })),
);

export function formatFriendlyError(raw) {
  const msg = String(raw?.message || raw || "").trim();
  if (!msg) return FRIENDLY_ERROR_FALLBACK;
  for (const rule of COMPILED_ERROR_RULES) {
    if (rule.re.test(msg)) return rule.message;
  }
  return msg;
}

/** 供注入进 HTML `<script>` 的安全 JSON 契约包。 */
export function serializeUiContractForScript() {
  return JSON.stringify({
    quickIdeas: QUICK_IDEAS,
    actionLabels: LEDGER_ACTION_LABELS,
    reviewStatusLabels: REVIEW_STATUS_LABELS,
    errorRules: FRIENDLY_ERROR_RULES,
    errorFallback: FRIENDLY_ERROR_FALLBACK,
  }).replace(/</g, "\\u003c");
}
