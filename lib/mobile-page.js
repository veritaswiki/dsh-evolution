/**
 * 手机 / PWA 审批台。
 *
 * 与桌面工作台共用同一套产品与动效语言：
 *   - 持久化壳层（顶栏与底栏常驻不重建），局域状态原地切换，零整页闪烁、零输入法弹跳；
 *   - 与桌面共用同一组苹果曲线（ease-out / ease-apple / ease-spring）与节奏（90/150/240/320ms）；
 *   - 底部确认弹窗与提示条支持跟手拖拽关闭与可打断出入场；
 *   - 展开/收起统一使用 grid-template-rows 过渡，卡片离场平顺收合，数值变动轻滚；
 *   - 全程尊重 prefers-reduced-motion，兼容窄屏与深浅色模式。
 *
 * 这个文件只产出静态壳；会话数据一律由 /dsh-evolution/api/* 读取。
 */

export const MOBILE_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
  <path d="M12 3a9 9 0 1 0 9 9"/>
  <path d="M12 3a9 9 0 0 1 9 9"/>
  <path d="M12 7v5l3 3"/>
  <path d="M17 3l3 3-3 3"/>
</svg>`;

export function mobileManifest(token = "") {
  const query = token ? `?token=${encodeURIComponent(token)}` : "";
  return {
    name: "DSH 进化",
    short_name: "DSH 进化",
    description: "回合结束后复盘会话，把可复用的经验整理成技能草稿；审阅、采纳、回滚都在一个地方。",
    lang: "zh-CN",
    start_url: `/dsh-evolution/mobile${query}`,
    scope: "/dsh-evolution/",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#0b0b0f",
    theme_color: "#0b0b0f",
    icons: [
      { src: "/dsh-evolution/icon-180.png", sizes: "180x180", type: "image/png", purpose: "any" },
      { src: "/dsh-evolution/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
  };
}

export const MOBILE_SW = `/* DSH 进化 PWA：只缓存静态壳，API 永远走网络。 */
const CACHE = "dsh-evolution-shell-v2";
const SHELL = ["/dsh-evolution/mobile", "/dsh-evolution/icon.svg", "/dsh-evolution/icon-180.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("dsh-evolution-shell-") && key !== CACHE).map((key) => caches.delete(key))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.pathname.startsWith("/dsh-evolution/api/")) return;
  if (event.request.method !== "GET") return;
  event.respondWith(
    fetch(event.request).catch(() =>
      caches.match(event.request).then((hit) => hit || caches.match("/dsh-evolution/mobile"))
    )
  );
});
`;

export const MOBILE_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="color-scheme" content="light dark" />
  <meta name="theme-color" content="#f6f6f8" media="(prefers-color-scheme: light)" />
  <meta name="theme-color" content="#0b0b0f" media="(prefers-color-scheme: dark)" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="default" />
  <meta name="apple-mobile-web-app-title" content="DSH 进化" />
  <meta name="format-detection" content="telephone=no" />
  <title>DSH 进化</title>
  <link rel="manifest" id="manifest-link" href="/dsh-evolution/manifest.webmanifest" />
  <link rel="apple-touch-icon" href="/dsh-evolution/icon-180.png" />
  <link rel="icon" href="/dsh-evolution/icon.svg" type="image/svg+xml" />
  <style>
    :root {
      color-scheme: light dark;
      --bg: #f6f6f8;
      --surface: #ffffff;
      --surface-2: #ececf1;
      --surface-3: #e2e2e9;
      --code-bg: #f2f2f6;
      --code-text: #27272e;
      --text: #141418;
      --sub: #6b6b76;
      --tertiary: #9a9aa5;
      --line: rgba(20, 20, 24, 0.1);
      --line-strong: rgba(20, 20, 24, 0.18);
      --brand: #5b4bdb;
      --brand-soft: rgba(91, 75, 219, 0.12);
      --ok: #0b7a4b;
      --ok-soft: rgba(11, 122, 75, 0.1);
      --warn: #9a5b00;
      --warn-soft: rgba(154, 91, 0, 0.12);
      --err: #b3261e;
      --err-soft: rgba(179, 38, 30, 0.1);
      --shadow: 0 8px 26px rgba(20, 20, 30, 0.06);
      --shadow-lift: 0 18px 46px rgba(20, 20, 30, 0.14);
      --r-sm: 10px;
      --r-md: 14px;
      --r-lg: 20px;
      /* 统一动效语言：与桌面工作台完全一致 */
      --ease-out: cubic-bezier(0.22, 1, 0.36, 1);
      --ease-apple: cubic-bezier(0.32, 0.72, 0, 1);
      --ease-spring: cubic-bezier(0.34, 1.24, 0.64, 1);
      --ease-in: cubic-bezier(0.4, 0, 1, 1);
      --d-instant: 90ms;
      --d-fast: 150ms;
      --d-mid: 240ms;
      --d-slow: 320ms;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #0b0b0f;
        --surface: #15151b;
        --surface-2: #1e1e26;
        --surface-3: #272730;
        --code-bg: #101016;
        --code-text: #d8d8e0;
        --text: #f4f4f7;
        --sub: #9b9ba8;
        --tertiary: #6f6f7c;
        --line: rgba(255, 255, 255, 0.1);
        --line-strong: rgba(255, 255, 255, 0.18);
        --brand: #a99bff;
        --brand-soft: rgba(169, 155, 255, 0.16);
        --ok: #4ade80;
        --ok-soft: rgba(74, 222, 128, 0.12);
        --warn: #fbbf24;
        --warn-soft: rgba(251, 191, 36, 0.14);
        --err: #f87171;
        --err-soft: rgba(248, 113, 113, 0.14);
        --shadow: 0 8px 26px rgba(0, 0, 0, 0.32);
        --shadow-lift: 0 18px 46px rgba(0, 0, 0, 0.52);
      }
    }
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    html { background: var(--bg); }
    body {
      margin: 0;
      min-height: 100dvh;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Helvetica Neue", sans-serif;
      font-size: 15px;
      line-height: 1.5;
      padding: calc(10px + env(safe-area-inset-top, 0px)) 14px calc(114px + env(safe-area-inset-bottom, 0px));
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
      overflow-x: clip;
    }
    button, input, textarea { font: inherit; color: inherit; }
    button { cursor: pointer; }
    button:focus-visible, input:focus-visible, textarea:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
    a { color: var(--brand); }
    .wrap { max-width: 560px; margin: 0 auto; }

    /* 持久化顶栏：毛玻璃常驻不闪 */
    .head {
      position: sticky; top: 0; z-index: 20;
      display: flex; align-items: center; gap: 10px;
      margin: -10px -14px 12px; padding: calc(12px + env(safe-area-inset-top, 0px)) 14px 10px;
      background: color-mix(in srgb, var(--bg) 86%, transparent);
      backdrop-filter: saturate(1.8) blur(20px);
      -webkit-backdrop-filter: saturate(1.8) blur(20px);
      border-bottom: 0.5px solid transparent;
      transition: border-color var(--d-mid) var(--ease-out), box-shadow var(--d-mid) var(--ease-out);
    }
    .head.scrolled { border-bottom-color: var(--line); box-shadow: 0 4px 16px rgba(0, 0, 0, 0.04); }
    .logo {
      width: 34px; height: 34px; flex: none; border-radius: 11px;
      display: grid; place-items: center;
      background: var(--brand-soft); color: var(--brand);
    }
    .logo svg { width: 20px; height: 20px; }
    .head-main { min-width: 0; flex: 1; }
    .head-title { margin: 0; font-size: 19px; font-weight: 700; letter-spacing: -0.02em; line-height: 1.25; }
    .head-sub { margin: 1px 0 0; font-size: 11.5px; color: var(--sub); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .head-actions { display: flex; align-items: center; gap: 6px; flex: none; }
    .icon-btn {
      width: 38px; height: 38px; border: 1px solid var(--line); border-radius: 12px;
      background: var(--surface); color: var(--sub); display: grid; place-items: center; padding: 0;
      transition: background-color var(--d-fast) var(--ease-out), color var(--d-fast) var(--ease-out), transform var(--d-instant) var(--ease-out), border-color var(--d-fast) var(--ease-out);
    }
    .icon-btn:active { transform: scale(0.92); background: var(--surface-2); }
    .icon-btn:disabled { opacity: 0.45; }
    .icon-btn[data-pinned="1"] { color: var(--brand); background: var(--brand-soft); border-color: color-mix(in srgb, var(--brand) 28%, transparent); }
    .icon-btn.is-done { color: var(--ok); background: var(--ok-soft); border-color: color-mix(in srgb, var(--ok) 30%, transparent); }
    .icon-btn svg { width: 17px; height: 17px; }
    .refresh-rotor { display: inline-flex; transition: transform 420ms var(--ease-apple); }
    .icon-btn.is-spinning .refresh-rotor { animation: spin 0.72s linear infinite; }
    .icon-btn.is-done .ico-pop { animation: badge-pop 200ms var(--ease-spring) both; }
    .pin-pop svg { animation: pin-tilt 280ms var(--ease-spring) both; }
    @keyframes pin-tilt {
      0% { transform: scale(1) rotate(0deg); }
      45% { transform: scale(1.16) rotate(-14deg); }
      100% { transform: scale(1) rotate(0deg); }
    }
    @keyframes spin { to { transform: rotate(360deg); } }

    .chip {
      display: inline-flex; align-items: center; gap: 5px;
      height: 26px; padding: 0 9px; border-radius: 999px;
      border: 1px solid var(--line); background: var(--surface); color: var(--sub);
      font-size: 11.5px; font-weight: 600; white-space: nowrap;
      transition: background-color var(--d-mid) var(--ease-out), color var(--d-mid) var(--ease-out), border-color var(--d-mid) var(--ease-out);
    }
    .chip .dot { position: relative; width: 6px; height: 6px; border-radius: 50%; background: var(--tertiary); flex: none; }
    .chip.ok { color: var(--ok); border-color: color-mix(in srgb, var(--ok) 30%, transparent); background: var(--ok-soft); }
    .chip.ok .dot { background: var(--ok); }
    .chip.ok .dot::after {
      content: ""; position: absolute; inset: 0; border-radius: 50%; background: var(--ok); opacity: 0;
      animation: dot-pulse 2.8s var(--ease-out) infinite;
    }
    @keyframes dot-pulse {
      0% { transform: scale(1); opacity: 0.42; }
      70%, 100% { transform: scale(2.4); opacity: 0; }
    }
    .chip.warn { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 32%, transparent); background: var(--warn-soft); }
    .chip.brand { color: var(--brand); border-color: color-mix(in srgb, var(--brand) 30%, transparent); background: var(--brand-soft); }
    .chip.err { color: var(--err); border-color: color-mix(in srgb, var(--err) 32%, transparent); background: var(--err-soft); }

    .offline-bar, .paused-bar {
      display: flex; align-items: center; gap: 10px;
      padding: 11px 13px; margin-bottom: 12px;
      border-radius: var(--r-md); border: 1px solid var(--line); background: var(--surface);
      font-size: 12.5px; color: var(--sub);
    }
    .offline-bar { border-color: color-mix(in srgb, var(--err) 30%, transparent); background: var(--err-soft); color: var(--err); }
    .paused-bar .bar-body, .offline-bar .bar-body { flex: 1; min-width: 0; }
    .paused-bar strong { color: var(--text); font-weight: 650; }

    /* 方向感知视图容器（仅切换动画期间启用合成层提示，结束立即释放） */
    .view-pane.dir-right, .view-pane.dir-left, .view-pane.dir-fade { will-change: transform, opacity; }
    .view-pane.dir-right { animation: view-from-right var(--d-mid) var(--ease-apple) both; }
    .view-pane.dir-left { animation: view-from-left var(--d-mid) var(--ease-apple) both; }
    .view-pane.dir-fade { animation: view-fade var(--d-mid) var(--ease-apple) both; }
    @keyframes view-from-right { from { opacity: 0; transform: translate3d(14px, 0, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } }
    @keyframes view-from-left { from { opacity: 0; transform: translate3d(-14px, 0, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } }
    @keyframes view-fade { from { opacity: 0; transform: translate3d(0, 5px, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } }

    /* 列表项零跳变离场收合与纯合成层恢复高亮 */
    .collapse-wrap {
      display: grid; grid-template-rows: 1fr;
      transition: grid-template-rows 210ms var(--ease-apple), opacity 170ms var(--ease-in), transform 210ms var(--ease-apple), margin-top 210ms var(--ease-apple);
    }
    .collapse-inner { min-height: 0; overflow: hidden; }
    .collapse-wrap + .collapse-wrap { margin-top: 10px; }
    .group-members > .collapse-wrap + .collapse-wrap { margin-top: 8px; }
    .collapse-wrap.is-leaving { grid-template-rows: 0fr; opacity: 0; margin-top: 0 !important; pointer-events: none; }
    .collapse-wrap.is-leaving .card, .collapse-wrap.is-leaving .member { border-color: transparent; box-shadow: none; }
    .collapse-wrap.is-leaving-approve { transform: translate3d(0, -8px, 0); }
    .collapse-wrap.is-leaving-discard { transform: scale(0.975); }
    .is-restored { position: relative; }
    .is-restored::after {
      content: ""; position: absolute; inset: 0; border-radius: inherit;
      border: 2px solid var(--brand); background: var(--brand-soft);
      pointer-events: none;
      animation: restored-wash 2.2s var(--ease-out) forwards;
    }
    @keyframes restored-wash {
      0% { opacity: 1; }
      100% { opacity: 0; }
    }

    /* 平滑可打断展开/收起原语（替代生硬跳变的 details） */
    .reveal {
      display: grid; grid-template-rows: 0fr; opacity: 0; visibility: hidden;
      transition: grid-template-rows var(--d-mid) var(--ease-apple), opacity var(--d-fast) var(--ease-out), visibility 0s linear var(--d-mid);
    }
    .reveal.open {
      grid-template-rows: 1fr; opacity: 1; visibility: visible;
      transition: grid-template-rows var(--d-mid) var(--ease-apple), opacity var(--d-mid) var(--ease-out), visibility 0s linear 0s;
    }
    .reveal-inner {
      overflow: hidden; min-height: 0;
      transform: translate3d(0, -4px, 0);
      transition: transform var(--d-mid) var(--ease-apple);
    }
    .reveal.open > .reveal-inner { transform: translate3d(0, 0, 0); }

    .section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; margin: 16px 2px 8px; }
    .section-head:first-child { margin-top: 2px; }
    .section-title { margin: 0; font-size: 13px; font-weight: 700; color: var(--sub); }
    .section-meta { font-size: 11.5px; color: var(--tertiary); font-variant-numeric: tabular-nums; }

    .card, .group {
      background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-lg);
      padding: 16px; box-shadow: var(--shadow);
    }
    .group { padding: 14px; }
    .card + .card, .card + .group, .group + .card, .group + .group, .group + .collapse-wrap, .collapse-wrap + .group { margin-top: 10px; }
    .enter { animation: rise var(--d-slow) var(--ease-apple) both; animation-delay: var(--delay, 0ms); }
    @keyframes rise { from { opacity: 0; transform: translate3d(0, 7px, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } }

    .group-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .group-title { font-size: 15px; font-weight: 700; letter-spacing: -0.01em; }
    .group-reason { margin: 4px 0 10px; font-size: 12px; color: var(--sub); }
    .group-members { display: flex; flex-direction: column; }
    .member {
      border: 1px solid var(--line); border-radius: var(--r-md); background: var(--bg);
      overflow: hidden;
    }
    .member-head {
      display: flex; align-items: center; gap: 8px; min-height: 52px; padding: 8px 10px 8px 12px;
    }
    .member-toggle {
      display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0;
      border: 0; background: transparent; padding: 2px 0; text-align: left;
    }
    .member-main { min-width: 0; flex: 1; }
    .member-title-row { display: flex; align-items: center; gap: 6px; min-width: 0; flex-wrap: wrap; }
    .member-name { font-size: 13px; font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .member-desc { margin-top: 2px; font-size: 11.5px; color: var(--sub); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .member-body { padding: 4px 12px 12px; border-top: 1px solid var(--line); }
    .chevron { width: 16px; height: 16px; color: var(--tertiary); transition: transform var(--d-mid) var(--ease-apple); flex: none; }
    .is-open > .member-head .chevron,
    .is-open > .row-trigger .chevron,
    .is-open > .source-toggle .chevron { transform: rotate(90deg); }
    .ico { width: 16px; height: 16px; flex: none; }

    .badge {
      display: inline-flex; align-items: center; height: 22px; padding: 0 8px;
      border-radius: 999px; border: 1px solid var(--line); color: var(--sub);
      font-size: 10.5px; font-weight: 650; white-space: nowrap; font-variant-numeric: tabular-nums;
    }
    .badge.brand { color: var(--brand); border-color: color-mix(in srgb, var(--brand) 30%, transparent); background: var(--brand-soft); }
    .badge.info { color: var(--brand); border-color: color-mix(in srgb, var(--brand) 28%, transparent); }
    .badge.warn { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 34%, transparent); background: var(--warn-soft); }
    .badge.ok { color: var(--ok); border-color: color-mix(in srgb, var(--ok) 32%, transparent); background: var(--ok-soft); }
    .badge.err { color: var(--err); border-color: color-mix(in srgb, var(--err) 32%, transparent); background: var(--err-soft); }

    .draft-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .draft-name { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; color: var(--sub); }
    .draft-title { margin: 8px 0 0; font-size: 17.5px; line-height: 1.3; font-weight: 700; letter-spacing: -0.02em; }
    .draft-summary { margin: 6px 0 0; font-size: 13.5px; color: var(--sub); }
    .trigger {
      margin-top: 10px; padding: 9px 12px; border-radius: var(--r-md);
      background: var(--brand-soft); color: var(--text); font-size: 12.5px;
    }
    .trigger b { color: var(--brand); font-weight: 700; }
    .steps { margin: 12px 0 0; padding: 0; list-style: none; counter-reset: step; }
    .steps li {
      counter-increment: step; position: relative; padding: 9px 0 9px 32px;
      border-top: 1px solid var(--line); font-size: 13px;
    }
    .steps li::before {
      content: counter(step); position: absolute; left: 0; top: 9px;
      width: 21px; height: 21px; border-radius: 50%;
      display: grid; place-items: center; background: var(--surface-2); color: var(--sub);
      font-size: 10.5px; font-weight: 700; font-variant-numeric: tabular-nums;
    }
    .pitfalls { margin: 10px 0 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 6px; }
    .pitfalls li { position: relative; padding-left: 16px; font-size: 12px; color: var(--sub); }
    .pitfalls li::before { content: ""; position: absolute; left: 2px; top: 7px; width: 5px; height: 5px; border-radius: 50%; background: var(--warn); }
    .outcomes { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 12px; }
    .outcome { border-radius: var(--r-md); padding: 10px 12px; background: var(--bg); border: 1px solid var(--line); }
    .outcome b { display: block; font-size: 11px; margin-bottom: 3px; }
    .outcome.ok b { color: var(--ok); }
    .outcome.err b { color: var(--err); }
    .outcome p { margin: 0; font-size: 11.5px; color: var(--sub); }
    .ai-note { margin-top: 10px; padding: 9px 11px; border-radius: var(--r-sm); background: var(--surface-2); font-size: 12px; color: var(--sub); }
    .ai-note b { color: var(--text); }

    .actions { display: flex; gap: 8px; margin-top: 14px; flex-wrap: wrap; }
    .btn {
      min-height: 44px; padding: 0 15px; border-radius: 12px;
      border: 1px solid var(--line); background: var(--surface-2); color: var(--text);
      font-size: 14px; font-weight: 650; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      transition: transform var(--d-instant) var(--ease-out), background-color var(--d-fast) var(--ease-out), opacity var(--d-fast) var(--ease-out), border-color var(--d-fast) var(--ease-out);
      flex: 1 1 auto; white-space: nowrap;
    }
    .btn:active:not(:disabled) { transform: scale(0.97); }
    .btn:disabled { opacity: 0.42; }
    .btn.primary { background: var(--brand); border-color: transparent; color: #fff; }
    @media (prefers-color-scheme: dark) { .btn.primary { color: #14101f; } }
    .btn.primary:active:not(:disabled) { background: color-mix(in srgb, var(--brand) 86%, #000); }
    .btn.ghost { background: transparent; }
    .btn.danger { background: transparent; border-color: color-mix(in srgb, var(--err) 30%, transparent); color: var(--err); }
    .btn.danger:active:not(:disabled) { background: var(--err-soft); }
    .btn.small { min-height: 36px; padding: 0 12px; font-size: 12.5px; border-radius: 10px; flex: 0 0 auto; }
    .btn svg { width: 16px; height: 16px; }

    /* 批示区：原地平滑展开，快捷标签可多选切换且绝不清空用户手打文字 */
    .composer-inner { margin-top: 12px; border-top: 1px solid var(--line); padding-top: 12px; }
    .quick-row { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 6px; scrollbar-width: none; }
    .quick-row::-webkit-scrollbar { display: none; }
    .quick {
      flex: none; min-height: 32px; padding: 0 11px; border-radius: 999px;
      border: 1px solid var(--line); background: var(--bg); color: var(--sub);
      font-size: 12px; font-weight: 600; white-space: nowrap;
      transition: background-color var(--d-fast) var(--ease-out), border-color var(--d-fast) var(--ease-out), color var(--d-fast) var(--ease-out), transform var(--d-instant) var(--ease-out);
    }
    .quick:active { transform: scale(0.96); }
    .quick[aria-pressed="true"] { border-color: color-mix(in srgb, var(--brand) 42%, transparent); background: var(--brand-soft); color: var(--brand); }
    textarea {
      width: 100%; min-height: 76px; resize: vertical; margin-top: 6px;
      border: 1px solid var(--line-strong); border-radius: 12px;
      background: var(--bg); color: var(--text); padding: 10px 12px;
      font-size: 16px; line-height: 1.45; outline: none;
      transition: border-color var(--d-fast) var(--ease-out), box-shadow var(--d-fast) var(--ease-out);
    }
    textarea:focus { border-color: var(--brand); box-shadow: 0 0 0 3px var(--brand-soft); }
    .composer-actions { display: flex; gap: 8px; margin-top: 8px; }
    .composer-actions .btn { flex: 1; }

    .source-wrap { margin-top: 10px; }
    .source-toggle {
      display: inline-flex; align-items: center; gap: 6px; min-height: 34px; padding: 0;
      border: 0; background: transparent; color: var(--sub); font-size: 12px; font-weight: 600;
    }
    pre {
      margin: 6px 0 0; padding: 12px; border-radius: 12px;
      background: var(--code-bg); color: var(--code-text); border: 1px solid var(--line);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; line-height: 1.55;
      overflow: auto; max-height: 300px; white-space: pre-wrap; word-break: break-word;
    }

    .empty { text-align: center; padding: 34px 18px; }
    .empty-icon { width: 46px; height: 46px; margin: 0 auto 12px; border-radius: 15px; display: grid; place-items: center; background: var(--surface-2); color: var(--sub); }
    .empty-icon svg { width: 24px; height: 24px; }
    .empty h2 { margin: 0; font-size: 17px; font-weight: 700; letter-spacing: -0.01em; }
    .empty p { margin: 6px auto 0; max-width: 30ch; font-size: 12.5px; color: var(--sub); }
    .empty .btn { margin-top: 16px; max-width: 260px; margin-left: auto; margin-right: auto; }

    .hero {
      padding: 22px 18px; border-radius: var(--r-lg); border: 1px solid var(--line);
      background: linear-gradient(160deg, var(--brand-soft), transparent 62%), var(--surface);
      box-shadow: var(--shadow);
    }
    .hero-icon {
      width: 46px; height: 46px; border-radius: 15px; display: grid; place-items: center;
      background: var(--brand-soft); color: var(--brand);
      border: 1px solid color-mix(in srgb, var(--brand) 28%, transparent);
      margin-bottom: 14px;
    }
    .hero-icon svg { width: 24px; height: 24px; }
    .hero h2 { margin: 0; font-size: 22px; line-height: 1.25; letter-spacing: -0.03em; }
    .hero > p { margin: 8px 0 0; font-size: 13.5px; color: var(--sub); }
    .bullets { margin: 14px 0 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 9px; }
    .bullets li { display: flex; gap: 9px; font-size: 13px; }
    .bullets .tick { width: 18px; height: 18px; flex: none; border-radius: 50%; display: grid; place-items: center; background: var(--ok-soft); color: var(--ok); margin-top: 1px; }
    .bullets .tick svg { width: 11px; height: 11px; }
    .hero .btn { width: 100%; margin-top: 18px; }
    .fine { margin: 12px 0 0; font-size: 11px; line-height: 1.55; color: var(--tertiary); }

    /* 技能与设置行 */
    .search-wrap { position: relative; margin-bottom: 10px; }
    .search-wrap > svg { position: absolute; left: 12px; top: 50%; transform: translateY(-50%); width: 16px; height: 16px; color: var(--tertiary); pointer-events: none; }
    .search-input {
      width: 100%; height: 40px; padding: 0 36px 0 36px;
      border-radius: 12px; border: 1px solid var(--line); background: var(--surface); color: var(--text);
      font-size: 15px; outline: none;
      transition: border-color var(--d-fast) var(--ease-out), box-shadow var(--d-fast) var(--ease-out);
    }
    .search-input:focus { border-color: var(--brand); box-shadow: 0 0 0 3px var(--brand-soft); }
    .search-clear {
      position: absolute; right: 8px; top: 50%; transform: translateY(-50%);
      width: 24px; height: 24px; border: 0; border-radius: 50%; padding: 0;
      display: grid; place-items: center; background: var(--surface-2); color: var(--sub);
    }
    .row-item { border-bottom: 1px solid var(--line); }
    .row-item:last-child { border-bottom: 0; }
    .row {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      min-height: 52px; padding: 10px 0;
    }
    .row-trigger {
      display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0;
      border: 0; background: transparent; padding: 0; text-align: left;
    }
    .row-main { min-width: 0; flex: 1; }
    .row-label { font-size: 13.5px; font-weight: 600; overflow-wrap: anywhere; }
    .row-sub { margin-top: 2px; font-size: 11.5px; color: var(--sub); overflow-wrap: anywhere; }
    .row-end { flex: none; display: flex; align-items: center; gap: 6px; }
    .row-drawer { padding: 2px 0 12px; }
    .skill-drawer-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 10px; flex-wrap: wrap; }
    .skill-drawer-foot .row-sub { margin: 0; flex: 1; }

    /* 滑动式分段控件（与桌面一致） */
    .segmented {
      position: relative; display: inline-grid; grid-template-columns: repeat(2, minmax(0, 1fr));
      padding: 2px; border-radius: 10px; border: 1px solid var(--line); background: var(--surface-2);
    }
    .seg-thumb {
      position: absolute; top: 2px; bottom: 2px; left: 2px; width: calc(50% - 2px);
      border-radius: 8px; background: var(--surface); box-shadow: 0 1px 3px rgba(0,0,0,0.1);
      transform: translate3d(calc(var(--seg-idx, 0) * 100%), 0, 0);
      transition: transform var(--d-mid) var(--ease-apple); pointer-events: none;
    }
    .seg-btn {
      position: relative; z-index: 1; min-height: 30px; padding: 0 10px; border: 0; border-radius: 8px;
      background: transparent; color: var(--sub); font-size: 12px; font-weight: 600; white-space: nowrap;
      transition: color var(--d-fast) var(--ease-out);
    }
    .seg-btn[aria-pressed="true"] { color: var(--text); }

    /* 苹果风格开关：按压圆点微伸展 + 轻回弹 */
    .sw {
      position: relative; width: 48px; height: 28px; border: 0; border-radius: 999px;
      background: var(--surface-3); transition: background-color var(--d-mid) var(--ease-out);
    }
    .sw::after {
      content: ""; position: absolute; top: 3px; left: 3px; width: 22px; height: 22px; border-radius: 999px;
      background: #fff; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.24);
      transition: transform var(--d-mid) var(--ease-spring), width var(--d-instant) var(--ease-out);
    }
    .sw[aria-checked="true"] { background: var(--brand); }
    .sw[aria-checked="true"]::after { transform: translate3d(20px, 0, 0); }
    .sw:active:not(:disabled)::after { width: 26px; }
    .sw[aria-checked="true"]:active:not(:disabled)::after { transform: translate3d(16px, 0, 0); }

    /* 账本行与差异表 */
    .ledger-row { border-bottom: 1px solid var(--line); }
    .ledger-row:last-child { border-bottom: 0; }
    .ledger-item { display: flex; align-items: flex-start; gap: 10px; padding: 12px 0; }
    .ledger-main { flex: 1; min-width: 0; }
    .ledger-title { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .ledger-target { font-size: 13px; font-weight: 650; overflow-wrap: anywhere; }
    .ledger-desc { margin-top: 3px; font-size: 11.5px; color: var(--sub); overflow-wrap: anywhere; }
    .ledger-end { display: flex; flex-direction: column; align-items: flex-end; gap: 6px; flex: none; }
    .ledger-time { font-size: 10.5px; color: var(--tertiary); white-space: nowrap; font-variant-numeric: tabular-nums; }
    .ledger-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
    .diff-list { display: flex; flex-direction: column; gap: 6px; padding: 4px 0 12px; }
    .diff-row {
      display: flex; align-items: center; gap: 8px; font-size: 11.5px;
      padding: 6px 9px; border-radius: var(--r-sm); background: var(--bg); border: 1px solid var(--line);
    }
    .diff-path { flex: 1; min-width: 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .diff-size { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--tertiary); white-space: nowrap; }

    /* 纯 GPU 合成骨架屏 */
    .skeleton {
      position: relative; overflow: hidden; height: 92px; border-radius: var(--r-lg);
      background: var(--surface-2); margin-bottom: 10px;
    }
    .skeleton::after {
      content: ""; position: absolute; inset: 0;
      background: linear-gradient(100deg, transparent 25%, color-mix(in srgb, var(--surface) 75%, transparent) 50%, transparent 75%);
      transform: translate3d(-100%, 0, 0);
      animation: shimmer-x 1.3s var(--ease-out) infinite;
    }
    @keyframes shimmer-x { to { transform: translate3d(100%, 0, 0); } }

    /* 提示条：transition 驱动出入场，保证手势拖拽 1:1 跟手且不被 animation 级联锁死 */
    .toast {
      position: fixed; left: 14px; right: 14px; bottom: calc(78px + env(safe-area-inset-bottom, 0px)); z-index: 80;
      max-width: 532px; margin: 0 auto; padding: 11px 12px;
      border-radius: 14px; border: 1px solid var(--line-strong); background: var(--surface); box-shadow: var(--shadow-lift);
      display: flex; align-items: center; gap: 10px; font-size: 12.5px; font-weight: 600;
      touch-action: pan-x;
      opacity: 0;
      transform: translate3d(0, 12px, 0) scale(0.97);
      transition: transform var(--d-mid) var(--ease-apple), opacity var(--d-mid) var(--ease-out);
    }
    .toast.is-in { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
    .toast.err { border-color: color-mix(in srgb, var(--err) 38%, transparent); }
    .toast.err.is-shake { animation: toast-shake 240ms var(--ease-out); }
    .toast.is-dragging { transition: none !important; animation: none !important; }
    .toast.is-leaving { opacity: 0 !important; pointer-events: none; transition: transform 170ms var(--ease-in), opacity 150ms var(--ease-in); }
    .toast-ico {
      width: 22px; height: 22px; border-radius: 50%; flex: none;
      display: grid; place-items: center; background: var(--ok-soft); color: var(--ok);
    }
    .toast.err .toast-ico { background: var(--err-soft); color: var(--err); }
    .toast-ico svg { width: 13px; height: 13px; }
    .toast .msg { flex: 1; min-width: 0; }
    .toast .act { flex: none; border: 0; background: var(--brand-soft); color: var(--brand); border-radius: 9px; min-height: 32px; padding: 0 11px; font-size: 12px; font-weight: 700; }
    .toast .act:active { transform: scale(0.96); }
    @keyframes toast-shake {
      0% { transform: translate3d(0, 0, 0); }
      35% { transform: translate3d(-4px, 0, 0); }
      70% { transform: translate3d(3px, 0, 0); }
      100% { transform: translate3d(0, 0, 0); }
    }

    /* 底部确认弹窗：关闭态立即释放点击穿透，拖拽时蒙层 1:1 跟随 */
    .backdrop {
      position: fixed; inset: 0; z-index: 90; background: rgba(0, 0, 0, 0.36);
      backdrop-filter: blur(3px); -webkit-backdrop-filter: blur(3px);
      opacity: 0; pointer-events: none;
      transition: opacity var(--d-mid) var(--ease-out);
    }
    .backdrop.is-open { opacity: 1; pointer-events: auto; }
    .backdrop.is-dragging { transition: none !important; }
    .sheet {
      position: fixed; left: 0; right: 0; bottom: 0; z-index: 91;
      max-width: 560px; margin: 0 auto; padding: 10px 18px calc(18px + env(safe-area-inset-bottom, 0px));
      background: var(--surface); border-radius: 22px 22px 0 0; border: 1px solid var(--line);
      box-shadow: var(--shadow-lift);
      transform: translate3d(0, 100%, 0);
      pointer-events: none;
      transition: transform var(--d-slow) var(--ease-apple);
      touch-action: none;
    }
    .sheet.is-open { transform: translate3d(0, 0, 0); pointer-events: auto; }
    .sheet.is-dragging { transition: none !important; }
    .sheet-grabber { width: 38px; height: 4px; border-radius: 999px; background: var(--line-strong); margin: 0 auto 14px; }
    .sheet h3 { margin: 0; font-size: 17px; font-weight: 700; letter-spacing: -0.01em; }
    .sheet p { margin: 6px 0 0; font-size: 12.5px; color: var(--sub); }
    .sheet .actions { margin-top: 16px; }

    /* 持久化底部导航：毛玻璃 + 连续滑动指示胶囊 */
    .nav {
      position: fixed; left: 0; right: 0; bottom: 0; z-index: 30;
      padding: 6px 10px calc(6px + env(safe-area-inset-bottom, 0px));
      background: color-mix(in srgb, var(--bg) 86%, transparent);
      backdrop-filter: saturate(1.8) blur(20px);
      -webkit-backdrop-filter: saturate(1.8) blur(20px);
      border-top: 0.5px solid var(--line);
    }
    .nav.is-hidden { display: none; }
    .nav-inner {
      position: relative; max-width: 560px; margin: 0 auto;
      display: grid; grid-template-columns: repeat(var(--nav-cols, 2), minmax(0, 1fr)); gap: 0;
    }
    .nav-indicator {
      position: absolute; top: 0; bottom: 0; left: 0;
      width: calc(100% / var(--nav-cols, 2));
      border-radius: 13px; background: var(--brand-soft);
      transform: translate3d(calc(var(--nav-idx, 0) * 100%), 0, 0);
      transition: transform var(--d-mid) var(--ease-apple), width var(--d-mid) var(--ease-apple);
      pointer-events: none;
    }
    .nav-btn {
      position: relative; z-index: 1;
      min-height: 50px; border: 0; border-radius: 13px; background: transparent; color: var(--sub);
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px;
      font-size: 10.5px; font-weight: 650;
      transition: color var(--d-fast) var(--ease-out), transform var(--d-instant) var(--ease-out);
    }
    .nav-btn svg { width: 20px; height: 20px; }
    .nav-btn[aria-current="page"] { color: var(--brand); }
    .nav-btn:active { transform: scale(0.95); }
    .nav-count {
      position: absolute; top: 4px; right: calc(50% - 25px);
      min-width: 16px; height: 16px; padding: 0 4px; border-radius: 999px;
      background: var(--brand); color: #fff; font-size: 9.5px; line-height: 16px;
      text-align: center; font-weight: 700; font-variant-numeric: tabular-nums;
    }
    .nav-count.pop { animation: badge-pop 220ms var(--ease-spring) both; }
    @keyframes badge-pop { 0% { transform: scale(0.75); } 65% { transform: scale(1.12); } 100% { transform: scale(1); } }
    @media (prefers-color-scheme: dark) { .nav-count { color: #14101f; } }

    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation-duration: 0.01ms !important;
        animation-delay: 0ms !important;
        animation-iteration-count: 1 !important;
        transition-duration: 0.01ms !important;
      }
      .chip.ok .dot::after, .skeleton::after { animation: none !important; opacity: 0 !important; }
      .nav-indicator, .seg-thumb { transition: none !important; }
    }
    @media (max-width: 380px) {
      .outcomes { grid-template-columns: 1fr; }
      .actions .btn { flex: 1 1 100%; }
    }
  </style>
</head>
<body>
  <div id="app">
    <div class="wrap">
      <header class="head" id="shell-head"></header>
      <main id="shell-main"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></main>
    </div>
    <nav class="nav is-hidden" id="shell-nav" aria-label="主导航"></nav>
  </div>
  <div id="toast-host"></div>
  <div id="sheet-host"></div>
  <script>
    (function () {
      var API = "/dsh-evolution/api";
      var token = new URL(window.location.href).searchParams.get("token") || "";
      // 测试/预渲染环境没有 DOM：只暴露 API 调用器，便于验证 token 转发。
      if (typeof document === "undefined") {
        this.callApi = call;
        return;
      }

      var QUICK_IDEAS = [
        { id: "backup", label: "改前先备份", text: "补充要求：修改任何文件或配置前必须先创建备份" },
        { id: "readonly", label: "先只读诊断", text: "补充要求：必须先通过只读命令确认根因证据再修改" },
        { id: "concise", label: "精简步骤", text: "精简描述，只保留最核心的可执行命令与判断条件" }
      ];

      var state = {
        data: null,
        tab: "drafts",
        tabDir: 0,
        busy: null,
        refreshing: false,
        refreshTurns: 0,
        refreshDone: false,
        refreshDoneTimer: null,
        toast: null,
        toastTimer: null,
        toastExitTimer: null,
        toastRemainingMs: 0,
        toastStartedAt: 0,
        comments: {},
        selectedQuicks: {},
        openKeys: {},
        skillQuery: "",
        confirm: null,
        plan: null,
        error: null,
        loading: true,
        fingerprint: "",
        prevCounts: {},
        animatedTabs: {},
        restoredNames: {},
        restoredTimers: Object.create(null),
        composerFocusTimer: null,
        loadSeq: 0,
        appliedLoadSeq: 0,
        pollPaused: 0
      };

      var headEl = document.getElementById("shell-head");
      var mainEl = document.getElementById("shell-main");
      var navEl = document.getElementById("shell-nav");
      var toastHost = document.getElementById("toast-host");
      var sheetHost = document.getElementById("sheet-host");
      var sheetOpen = false;
      var sheetClosingTimer = null;
      var previousFocus = null;

      function reducedMotion() {
        return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
      }

      function scrollBehavior() {
        return reducedMotion() ? "auto" : "smooth";
      }

      function esc(value) {
        return String(value == null ? "" : value)
          .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
      }

      function formatHostForUrl(host) {
        var h = String(host || "127.0.0.1").trim();
        if (h.indexOf(":") >= 0 && h.charAt(0) !== "[") return "[" + h + "]";
        return h;
      }

      function friendlyError(raw) {
        var msg = String((raw && raw.message) || raw || "").trim();
        if (!msg) return "操作未能完成，请稍后重试";
        if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return "暂时连不上服务，请检查网络或 DSH 状态";
        if (/Unauthorized|HTTP 401/i.test(msg)) return "访问令牌未通过验证，请重新打开带令牌的链接";
        if (/user-owned/i.test(msg)) return "同名技能是用户手写的，已阻止自动覆盖；如需替换请单条确认";
        if (/already back in \\.staging/i.test(msg)) return "这份草稿已经回到待审列表了";
        if (/archived draft is missing/i.test(msg)) return "归档文件已不存在，无法重复恢复";
        if (/symbolic link|symlink/i.test(msg)) return "目标路径包含符号链接，已拒绝写入";
        if (/batch preflight refused/i.test(msg)) return "批量采纳已自动中止：组内含受保护的用户技能，已保持 0 改动";
        return msg;
      }

      function formatBytes(n) {
        var v = Number(n || 0);
        var abs = Math.abs(v);
        var sign = v < 0 ? "-" : "";
        return abs >= 1024 ? sign + (abs / 1024).toFixed(1) + " KB" : sign + abs + " B";
      }

      function icon(name, extraClass) {
        var paths = {
          refresh: '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>',
          check: '<path d="M20 6 9 17l-5-5"/>',
          x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
          undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>',
          play: '<path d="M6 4l14 8-14 8V4z"/>',
          pause: '<path d="M10 4H6v16h4V4z"/><path d="M18 4h-4v16h4V4z"/>',
          spark: '<path d="M12 3v4"/><path d="M12 17v4"/><path d="M3 12h4"/><path d="M17 12h4"/><path d="m5.6 5.6 2.8 2.8"/><path d="m15.6 15.6 2.8 2.8"/><path d="m18.4 5.6-2.8 2.8"/><path d="m8.4 15.6-2.8 2.8"/>',
          clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>',
          search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
          book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
          gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
          pin: '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
          chevron: '<path d="m9 18 6-6-6-6"/>',
          alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/>'
        };
        return '<svg class="ico' + (extraClass ? " " + extraClass : "") + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (paths[name] || paths.spark) + "</svg>";
      }

      function call(path, options) {
        options = options || {};
        return fetch(API + path, {
          method: options.method || "GET",
          headers: Object.assign({ "content-type": "application/json" }, token ? { Authorization: "Bearer " + token } : {}, options.headers || {}),
          body: options.body
        }).then(function (response) {
          return response.json().catch(function () { return {}; }).then(function (data) {
            if (!response.ok || data.ok === false) throw new Error(data.error || ("HTTP " + response.status));
            return data;
          });
        });
      }

      function combinedDirective(name) {
        var picked = state.selectedQuicks[name] || [];
        var typed = (state.comments[name] || "").trim();
        return picked.concat(typed ? [typed] : []).join("；");
      }

      function isUserCollision(draft) {
        return !!(draft && draft.isPatch && draft.existingCreatedBy !== "agent");
      }

      function visibleTabs(data) {
        var stats = (data && data.stats) || {};
        var list = [{ id: "drafts", label: "待审", icon: "check", count: stats.drafts || 0 }];
        if ((stats.skills || 0) > 0) list.push({ id: "skills", label: "技能", icon: "book", count: stats.skills || 0 });
        if ((stats.ledger || 0) > 0) list.push({ id: "ledger", label: "账本", icon: "clock", count: stats.ledger || 0 });
        list.push({ id: "info", label: "参数", icon: "gear", count: 0 });
        return list;
      }

      function scheduleToastTimer(ms) {
        if (state.toastTimer) clearTimeout(state.toastTimer);
        state.toastRemainingMs = Math.max(800, ms);
        state.toastStartedAt = Date.now();
        state.toastTimer = setTimeout(function () { dismissToast(0); }, state.toastRemainingMs);
      }

      function dismissToast(draggedY) {
        if (state.toastTimer) { clearTimeout(state.toastTimer); state.toastTimer = null; }
        if (state.toastExitTimer) { clearTimeout(state.toastExitTimer); state.toastExitTimer = null; }
        state.toast = null;
        var el = toastHost.querySelector(".toast");
        if (!el || reducedMotion()) {
          toastHost.innerHTML = "";
          return;
        }
        el.classList.remove("is-dragging", "is-shake");
        if (draggedY && draggedY > 0) {
          el.classList.add("is-leaving");
          el.style.transform = "translate3d(0," + (draggedY + 42) + "px,0)";
        } else {
          el.style.transform = "";
          el.style.opacity = "";
          el.classList.remove("is-in");
          el.classList.add("is-leaving");
        }
        state.toastExitTimer = setTimeout(function () {
          state.toastExitTimer = null;
          if (!state.toast) toastHost.innerHTML = "";
        }, 190);
      }

      function showToast(message, tone, action) {
        if (state.toastTimer) { clearTimeout(state.toastTimer); state.toastTimer = null; }
        if (state.toastExitTimer) { clearTimeout(state.toastExitTimer); state.toastExitTimer = null; }
        state.toast = { message: message, tone: tone || "ok", action: action || null };
        var isErr = state.toast.tone === "err";
        toastHost.innerHTML =
          '<div class="toast ' + (isErr ? "err" : "") + '" role="' + (isErr ? "alert" : "status") + '">' +
          '<span class="toast-ico">' + icon(isErr ? "alert" : "check") + "</span>" +
          '<span class="msg">' + esc(state.toast.message) + "</span>" +
          (state.toast.action ? '<button class="act" data-action="toast-action">' + esc(state.toast.action.label) + "</button>" : "") +
          "</div>";
        var el = toastHost.querySelector(".toast");
        bindToastSwipe(el);
        if (el) {
          if (reducedMotion()) {
            el.classList.add("is-in");
          } else {
            requestAnimationFrame(function () {
              requestAnimationFrame(function () {
                if (!el.isConnected || !state.toast) return;
                el.classList.add("is-in");
                if (isErr) el.classList.add("is-shake");
              });
            });
          }
        }
        scheduleToastTimer(action ? 5400 : 3200);
      }

      function bindToastSwipe(el) {
        if (!el) return;
        var startY = 0;
        var dy = 0;
        var active = false;
        el.addEventListener("pointerdown", function (e) {
          if (e.target.closest("button")) return;
          active = true;
          startY = e.clientY;
          dy = 0;
          if (state.toastTimer) {
            clearTimeout(state.toastTimer);
            state.toastTimer = null;
            state.toastRemainingMs = Math.max(800, state.toastRemainingMs - (Date.now() - state.toastStartedAt));
          }
          el.classList.remove("is-shake");
          el.classList.add("is-dragging");
          if (el.setPointerCapture) try { el.setPointerCapture(e.pointerId); } catch (_) {}
        });
        el.addEventListener("pointermove", function (e) {
          if (!active) return;
          dy = Math.max(-12, e.clientY - startY);
          el.style.transform = "translate3d(0," + dy + "px,0)";
          el.style.opacity = String(Math.max(0.25, 1 - Math.max(0, dy) / 90));
        });
        var finish = function () {
          if (!active) return;
          active = false;
          el.classList.remove("is-dragging");
          if (dy > 34) {
            dismissToast(dy);
          } else {
            el.style.transform = "";
            el.style.opacity = "";
            if (state.toast) scheduleToastTimer(Math.max(1200, state.toastRemainingMs));
          }
        };
        el.addEventListener("pointerup", finish);
        el.addEventListener("pointercancel", finish);
      }

      function cssEsc(s) {
        if (typeof CSS !== "undefined" && typeof CSS.escape === "function") return CSS.escape(String(s));
        return String(s).replace(/([^a-zA-Z0-9_-])/g, "\\\\$1");
      }

      function animateCardExit(names, kind) {
        if (!names || !names.length || reducedMotion()) return Promise.resolve();
        var matched = [];
        names.forEach(function (name) {
          var nodes = mainEl.querySelectorAll('[data-leave-key="' + cssEsc(name) + '"]');
          nodes.forEach(function (n) {
            n.classList.add("is-leaving", kind === "discard" ? "is-leaving-discard" : "is-leaving-approve");
            matched.push(n);
          });
        });
        if (!matched.length) return Promise.resolve();
        return new Promise(function (resolve) { setTimeout(resolve, 215); });
      }

      function clearCardExit(names) {
        if (!names || !names.length) return;
        names.forEach(function (name) {
          mainEl.querySelectorAll('[data-leave-key="' + cssEsc(name) + '"]').forEach(function (n) {
            n.classList.remove("is-leaving", "is-leaving-approve", "is-leaving-discard");
          });
        });
      }

      function markRestored(names) {
        (Array.isArray(names) ? names : [names]).forEach(function (n) {
          if (!n) return;
          state.restoredNames[n] = true;
          if (state.restoredTimers[n]) clearTimeout(state.restoredTimers[n]);
          state.restoredTimers[n] = setTimeout(function () {
            delete state.restoredTimers[n];
            delete state.restoredNames[n];
          }, 2400);
        });
      }

      function act(key, fn, message, actionOf, leaveSpec, opts) {
        if (state.busy) return Promise.resolve(null);
        state.busy = key;
        state.pollPaused += 1;
        state.appliedLoadSeq = ++state.loadSeq;
        updateBusyDom(key, true);
        return fn().then(function (result) {
          var afterLeave = leaveSpec && leaveSpec.names && leaveSpec.names.length
            ? animateCardExit(leaveSpec.names, leaveSpec.kind)
            : Promise.resolve();
          return afterLeave.then(function () {
            var msg = typeof message === "function" ? message(result) : message;
            if (msg) showToast(msg, "ok", actionOf ? actionOf(result) : null);
            return load(true, false);
          });
        }).catch(function (error) {
          if (leaveSpec && leaveSpec.names && leaveSpec.names.length) clearCardExit(leaveSpec.names);
          if (opts && typeof opts.onError === "function") {
            try { opts.onError(error); } catch (_) {}
          }
          showToast(friendlyError(error), "err");
        }).then(function () {
          state.pollPaused = Math.max(0, state.pollPaused - 1);
          state.busy = null;
          updateBusyDom(key, false);
        });
      }

      function setButtonBusy(btn, busy, busyLabel) {
        if (!btn) return;
        btn.disabled = busy;
        if (busyLabel) {
          if (busy) {
            if (!btn.hasAttribute("data-orig-html")) btn.setAttribute("data-orig-html", btn.innerHTML);
            btn.textContent = busyLabel;
          } else if (btn.hasAttribute("data-orig-html")) {
            btn.innerHTML = btn.getAttribute("data-orig-html");
            btn.removeAttribute("data-orig-html");
          }
        }
      }

      function updateBusyDom(key, busy) {
        if (!key) return;
        if (key === "review") {
          headEl.querySelectorAll('[data-action="review"]').forEach(function (b) { b.disabled = busy; });
          mainEl.querySelectorAll('[data-action="review"]').forEach(function (b) { setButtonBusy(b, busy, "正在复盘…"); });
          return;
        }
        if (key === "enable") {
          mainEl.querySelectorAll('[data-action="enable"]').forEach(function (b) { setButtonBusy(b, busy, "正在开启…"); });
          return;
        }
        if (key.indexOf("d:") === 0) {
          var name = key.slice(2);
          mainEl.querySelectorAll('[data-name="' + cssEsc(name) + '"][data-action="promote"], [data-name="' + cssEsc(name) + '"][data-action="promote-anchor"], [data-name="' + cssEsc(name) + '"][data-action="discard"], [data-name="' + cssEsc(name) + '"][data-action="refine"], [data-name="' + cssEsc(name) + '"][data-action="promote-comment"]').forEach(function (b) {
            var a = b.getAttribute("data-action");
            var lbl = a === "refine" ? "修订中…" : (a === "promote" || a === "promote-anchor" || a === "promote-comment") ? "入库中…" : "";
            setButtonBusy(b, busy, lbl);
          });
          return;
        }
        if (key === "group") {
          mainEl.querySelectorAll('[data-action="group-promote"]').forEach(function (b) { setButtonBusy(b, busy, "采纳中…"); });
          return;
        }
        if (key === "tidy-auto") {
          mainEl.querySelectorAll('[data-action="tidy-auto"]').forEach(function (b) { setButtonBusy(b, busy, "升级中…"); });
          return;
        }
        if (key === "tidy-cleanup") {
          mainEl.querySelectorAll('[data-action="tidy-cleanup"]').forEach(function (b) { setButtonBusy(b, busy, "归档中…"); });
          return;
        }
        if (key.indexOf("r:") === 0) {
          var rid = key.slice(2);
          mainEl.querySelectorAll('[data-action="rollback"][data-id="' + cssEsc(rid) + '"]').forEach(function (b) { setButtonBusy(b, busy, "回滚中…"); });
          return;
        }
        if (key.indexOf("restore:") === 0) {
          var rsid = key.slice(8);
          mainEl.querySelectorAll('[data-action="restore"][data-id="' + cssEsc(rsid) + '"]').forEach(function (b) { setButtonBusy(b, busy, "恢复中…"); });
          return;
        }
        if (key.indexOf("skill:") === 0) {
          var sname = key.slice(6);
          mainEl.querySelectorAll('[data-name="' + cssEsc(sname) + '"][data-action="adopt"], [data-name="' + cssEsc(sname) + '"][data-action="disown"]').forEach(function (b) {
            setButtonBusy(b, busy, "处理中…");
          });
          return;
        }
        if (key === "config") {
          mainEl.querySelectorAll('[data-action="toggle-enabled"], [data-action="set-mode"]').forEach(function (b) { b.disabled = busy; });
        }
      }

      function syncRefreshButton() {
        var btn = headEl.querySelector('[data-action="refresh"]');
        if (!btn) return;
        btn.disabled = !!state.refreshing;
        btn.classList.toggle("is-spinning", !!state.refreshing);
        btn.classList.toggle("is-done", !!state.refreshDone);
        btn.setAttribute("aria-label", state.refreshDone ? "已同步最新状态" : "刷新");
        if (state.refreshDone) {
          btn.innerHTML = icon("check", "ico-pop");
        } else {
          var rotorStyle = !state.refreshing && state.refreshTurns > 0 ? ' style="transform:rotate(' + (state.refreshTurns * 360) + 'deg)"' : "";
          btn.innerHTML = '<span class="refresh-rotor"' + rotorStyle + ">" + icon("refresh") + "</span>";
        }
      }

      function load(force, manual) {
        if (!force && !manual && state.pollPaused > 0) return Promise.resolve();
        var mySeq = ++state.loadSeq;
        if (manual) {
          if (state.refreshDoneTimer) { clearTimeout(state.refreshDoneTimer); state.refreshDoneTimer = null; }
          state.refreshDone = false;
          state.refreshing = true;
          state.refreshTurns += 1;
          syncRefreshButton();
        }
        var ok = false;
        var nextData = null;
        var nextPlan = null;
        var nextErr = null;
        return call("/status").then(function (data) {
          nextData = data;
          if (Object.prototype.hasOwnProperty.call(data, "tidyPlan")) {
            nextPlan = data.tidyPlan || null;
            ok = true;
            return;
          }
          if ((data.drafts || []).length) {
            return call("/tidy", { method: "POST", body: JSON.stringify({ dryRun: true }) })
              .then(function (result) { nextPlan = result.plan || null; ok = true; })
              .catch(function () { nextPlan = null; ok = true; });
          }
          nextPlan = null;
          ok = true;
        }).catch(function (error) {
          nextErr = friendlyError(error);
        }).then(function () {
          // 忽略在变更或更新的请求之后才返回的陈旧轮询结果
          if (mySeq < state.appliedLoadSeq) {
            if (manual && mySeq === state.loadSeq) {
              state.refreshing = false;
              syncRefreshButton();
            }
            return;
          }
          state.appliedLoadSeq = mySeq;
          if (ok) {
            state.data = nextData;
            state.plan = nextPlan;
            state.error = null;
          } else {
            state.error = nextErr;
          }
          state.loading = false;
          if (mySeq === state.loadSeq) state.refreshing = false;
          if (manual && ok) {
            state.refreshDone = true;
            if (state.refreshDoneTimer) clearTimeout(state.refreshDoneTimer);
            state.refreshDoneTimer = setTimeout(function () {
              state.refreshDoneTimer = null;
              state.refreshDone = false;
              syncRefreshButton();
            }, 1050);
          }
          var fingerprint = JSON.stringify({ data: state.data, plan: state.plan, err: state.error });
          var changed = fingerprint !== state.fingerprint;
          if (force || changed) {
            state.fingerprint = fingerprint;
            renderShell(changed || force, false);
          } else if (manual) {
            syncRefreshButton();
          }
        });
      }

      function renderHeader() {
        var data = state.data;
        if (!data) {
          headEl.innerHTML = '<div class="logo">' + icon("spark") + '</div><div class="head-main"><h1 class="head-title">DSH 进化</h1><div class="head-sub">' + (state.error ? "连接异常" : "正在连接…") + "</div></div>";
          return;
        }
        var config = data.config || {};
        var enabled = !!config.enabled;
        var rotorStyle = !state.refreshing && state.refreshTurns > 0 ? ' style="transform:rotate(' + (state.refreshTurns * 360) + 'deg)"' : "";
        var subText = enabled
          ? (config.mode === "apply" ? "自动复盘 · 直接落盘" : "自动复盘 · 草稿审阅")
          : "自动复盘已停用";
        var refreshInner = state.refreshDone
          ? icon("check", "ico-pop")
          : '<span class="refresh-rotor"' + rotorStyle + ">" + icon("refresh") + "</span>";
        headEl.innerHTML =
          '<div class="logo">' + icon("spark") + "</div>" +
          '<div class="head-main"><h1 class="head-title">DSH 进化</h1><div class="head-sub">' + esc(subText) + "</div></div>" +
          '<div class="head-actions">' +
          '<span class="chip ' + (enabled ? "ok" : "") + '"><span class="dot"></span>' + (enabled ? "运行中" : "已停用") + "</span>" +
          (enabled ? '<button class="icon-btn" data-action="review" aria-label="立即复盘"' + (state.busy === "review" ? " disabled" : "") + ">" + icon("play") + "</button>" : "") +
          '<button class="icon-btn' + (state.refreshing ? " is-spinning" : "") + (state.refreshDone ? " is-done" : "") + '" data-action="refresh" aria-label="' + (state.refreshDone ? "已同步最新状态" : "刷新") + '"' + (state.refreshing ? " disabled" : "") + ">" + refreshInner + "</button>" +
          "</div>";
      }

      function renderNav(showApp) {
        if (!showApp || !state.data) {
          navEl.classList.add("is-hidden");
          return;
        }
        var tabs = visibleTabs(state.data);
        if (!tabs.some(function (t) { return t.id === state.tab; })) {
          state.tab = "drafts";
        }
        var activeIdx = Math.max(0, tabs.findIndex(function (t) { return t.id === state.tab; }));
        navEl.classList.remove("is-hidden");
        var keySig = tabs.map(function (t) { return t.id; }).join("|");
        var inner = navEl.querySelector(".nav-inner");
        if (!inner || inner.getAttribute("data-tabs") !== keySig) {
          navEl.innerHTML =
            '<div class="nav-inner" data-tabs="' + esc(keySig) + '" style="--nav-cols:' + tabs.length + ";--nav-idx:" + activeIdx + '">' +
            '<span class="nav-indicator" aria-hidden="true"></span>' +
            tabs.map(function (tab) {
              return '<button class="nav-btn" data-action="tab" data-tab="' + tab.id + '"' + (state.tab === tab.id ? ' aria-current="page"' : "") + ">" +
                icon(tab.icon) +
                "<span>" + esc(tab.label) + "</span>" +
                (tab.count ? '<span class="nav-count" data-count-for="' + tab.id + '">' + tab.count + "</span>" : "") +
                "</button>";
            }).join("") +
            "</div>";
        } else {
          // 原地更新索引与徽标数字，让 .nav-indicator 连续丝滑滑过
          inner.style.setProperty("--nav-cols", String(tabs.length));
          inner.style.setProperty("--nav-idx", String(activeIdx));
          tabs.forEach(function (tab) {
            var btn = inner.querySelector('[data-tab="' + tab.id + '"]');
            if (!btn) return;
            if (state.tab === tab.id) btn.setAttribute("aria-current", "page");
            else btn.removeAttribute("aria-current");
            var badge = btn.querySelector(".nav-count");
            var prev = state.prevCounts[tab.id];
            if (tab.count > 0) {
              if (!badge) {
                badge = document.createElement("span");
                badge.className = "nav-count pop";
                badge.setAttribute("data-count-for", tab.id);
                badge.textContent = String(tab.count);
                btn.appendChild(badge);
              } else if (badge.textContent !== String(tab.count)) {
                badge.textContent = String(tab.count);
                badge.classList.remove("pop");
                void badge.offsetWidth;
                badge.classList.add("pop");
              }
            } else if (badge) {
              badge.remove();
            }
            if (prev !== tab.count) state.prevCounts[tab.id] = tab.count;
          });
        }
        tabs.forEach(function (tab) { state.prevCounts[tab.id] = tab.count; });
      }

      function draftCard(draft, delay, opts) {
        opts = opts || {};
        var inGroup = !!opts.inGroup;
        var previewOnly = !!opts.previewOnly;
        var animate = !!opts.animate;
        var b = draft.briefing || {};
        var steps = Array.isArray(b.stepsZh) && b.stepsZh.length ? b.stepsZh : (Array.isArray(b.keyRules) ? b.keyRules : []);
        var pitfalls = Array.isArray(b.pitfallsZh) ? b.pitfallsZh : [];
        var composerKey = "composer:" + draft.name;
        var composerOpen = !!state.openKeys[composerKey];
        var sourceKey = "source:" + draft.name;
        var sourceOpen = !!state.openKeys[sourceKey];
        var comment = state.comments[draft.name] || "";
        var picked = state.selectedQuicks[draft.name] || [];
        var hasDirective = combinedDirective(draft.name).length > 0;
        var busy = state.busy === "d:" + draft.name;
        var userCollision = isUserCollision(draft);
        var restoredCls = state.restoredNames[draft.name] ? " is-restored" : "";

        var inner = "";
        if (!inGroup && !previewOnly) {
          inner += '<div class="draft-top"><span class="badge ' + (userCollision ? "warn" : "brand") + '">' + (userCollision ? "覆盖用户技能" : draft.isPatch ? "升级补丁" : "新技能") + '</span><span class="draft-name">' + esc(draft.name) + "</span></div>";
          inner += '<h2 class="draft-title">' + esc(b.titleZh || draft.name) + "</h2>";
        }
        inner += '<p class="draft-summary">' + esc(b.whatItIs || draft.description || "（无摘要）") + "</p>";
        if (b.triggerZh) inner += '<div class="trigger"><b>什么时候用</b> · ' + esc(b.triggerZh) + "</div>";
        if (steps.length) {
          inner += '<ol class="steps">' + steps.slice(0, 5).map(function (step) {
            return "<li>" + esc(String(step).replace(/^\\d+\\.\\s*/, "")) + "</li>";
          }).join("") + "</ol>";
        }
        if (pitfalls.length) {
          inner += '<ul class="pitfalls">' + pitfalls.slice(0, 4).map(function (pitfall) {
            return "<li>" + esc(pitfall) + "</li>";
          }).join("") + "</ul>";
        }
        inner += '<div class="outcomes">';
        inner += '<div class="outcome ok"><b>采纳后</b><p>' + esc(b.ifApprove || "写入正式技能库并立即生效，可在账本回滚。") + "</p></div>";
        inner += '<div class="outcome err"><b>驳回后</b><p>' + esc(b.ifReject || "草稿移入归档，正式技能库保持 0 改动，可撤销。") + "</p></div>";
        inner += "</div>";
        if (b.aiAnalysis) inner += '<div class="ai-note"><b>AI 修订说明</b> · ' + esc(b.aiAnalysis) + "</div>";

        if (!previewOnly) {
          inner += '<div class="actions">';
          if (!inGroup) {
            inner += '<button class="btn primary" data-action="promote" data-name="' + esc(draft.name) + '"' + (userCollision ? ' data-patch="1"' : "") + (busy ? " disabled" : "") + ">" + icon("check") + (busy ? "入库中…" : userCollision ? "替换正文" : "采纳") + "</button>";
          }
          inner += '<button class="btn ghost" data-action="toggle-reveal" data-key="' + esc(composerKey) + '" data-composer-btn="' + esc(draft.name) + '" aria-expanded="' + (composerOpen ? "true" : "false") + '">' + (composerOpen ? "收起批示" : "补充批示") + "</button>";
          inner += '<button class="btn danger" data-action="discard" data-name="' + esc(draft.name) + '"' + (busy ? " disabled" : "") + ">" + icon("x") + "驳回</button>";
          inner += "</div>";

          inner += '<div class="reveal' + (composerOpen ? " open" : "") + '" data-reveal="' + esc(composerKey) + '" aria-hidden="' + (composerOpen ? "false" : "true") + '"><div class="reveal-inner"><div class="composer-inner" data-composer="' + esc(draft.name) + '">';
          inner += '<div class="quick-row">' + QUICK_IDEAS.map(function (item) {
            var active = picked.indexOf(item.text) >= 0;
            return '<button type="button" class="quick" data-action="quick" data-name="' + esc(draft.name) + '" data-text="' + esc(item.text) + '" aria-pressed="' + (active ? "true" : "false") + '">' + esc(item.label) + "</button>";
          }).join("") + "</div>";
          inner += '<textarea data-comment="' + esc(draft.name) + '" aria-label="补充批示" placeholder="可选：写下你想补充或调整的地方">' + esc(comment) + "</textarea>";
          inner += '<div class="composer-actions">';
          inner += '<button class="btn ghost" data-action="refine" data-name="' + esc(draft.name) + '" data-needs-comment="1"' + (!hasDirective || busy ? " disabled" : "") + ">按批示改草稿</button>";
          inner += '<button class="btn primary" data-action="promote-comment" data-name="' + esc(draft.name) + '" data-needs-comment="1"' + (userCollision ? ' data-patch="1"' : "") + (!hasDirective || busy ? " disabled" : "") + ">采纳并融合</button>";
          inner += "</div></div></div></div>";
        }

        inner += '<div class="source-wrap' + (sourceOpen ? " is-open" : "") + '" data-wrap="' + esc(sourceKey) + '">';
        inner += '<button type="button" class="source-toggle" data-action="toggle-reveal" data-key="' + esc(sourceKey) + '" aria-expanded="' + (sourceOpen ? "true" : "false") + '">' + icon("chevron", "chevron") + "查看 SKILL.md 源码</button>";
        inner += '<div class="reveal' + (sourceOpen ? " open" : "") + '" data-reveal="' + esc(sourceKey) + '" aria-hidden="' + (sourceOpen ? "false" : "true") + '"><div class="reveal-inner"><pre>' + esc(draft.body || "") + "</pre></div></div></div>";

        if (inGroup || previewOnly) return inner;
        return '<div class="collapse-wrap" data-leave-key="' + esc(draft.name) + '"><div class="collapse-inner"><article class="card' + (animate ? " enter" : "") + restoredCls + '" style="--delay:' + (delay || 0) + 'ms" data-draft="' + esc(draft.name) + '">' + inner + "</article></div></div>";
      }

      function groupCard(group, delay, animate) {
        var drafts = (state.data && state.data.drafts) || [];
        var members = (group.members || []).map(function (name) {
          return drafts.filter(function (item) { return item.name === name; })[0];
        }).filter(Boolean);
        if (!members.length) return "";
        var safeMembers = members.filter(function (m) { return !isUserCollision(m); });
        var hasCollision = safeMembers.length < members.length;

        var html = '<section class="group' + (animate ? " enter" : "") + '" style="--delay:' + (delay || 0) + 'ms">';
        html += '<div class="group-head"><span class="group-title">' + esc(group.theme) + '</span><span class="badge brand">' + members.length + " 份同类</span></div>";
        html += '<p class="group-reason">' + esc(group.reason || "建议一起收下，也可以逐份展开审阅。") + "</p>";
        html += '<div class="group-members">';
        html += members.map(function (draft) {
          var b = draft.briefing || {};
          var memberKey = "member:" + draft.name;
          var isOpen = !!state.openKeys[memberKey];
          var collision = isUserCollision(draft);
          var restoredCls = state.restoredNames[draft.name] ? " is-restored" : "";
          return '<div class="collapse-wrap" data-leave-key="' + esc(draft.name) + '"><div class="collapse-inner"><div class="member' + (isOpen ? " is-open" : "") + restoredCls + '" data-wrap="' + esc(memberKey) + '">' +
            '<div class="member-head">' +
            '<button type="button" class="member-toggle" data-action="toggle-reveal" data-key="' + esc(memberKey) + '" aria-expanded="' + (isOpen ? "true" : "false") + '">' +
            '<div class="member-main"><div class="member-title-row"><span class="member-name">' + esc(b.titleZh || draft.name) + "</span>" + (collision ? '<span class="badge warn">覆盖用户技能</span>' : "") + '</div><div class="member-desc">' + esc(b.whatItIs || draft.description || draft.name) + "</div></div>" +
            icon("chevron", "chevron") + "</button>" +
            '<button class="btn small primary" data-action="promote" data-name="' + esc(draft.name) + '"' + (collision ? ' data-patch="1"' : "") + ">" + (collision ? "替换正文" : "采纳") + "</button>" +
            "</div>" +
            '<div class="reveal' + (isOpen ? " open" : "") + '" data-reveal="' + esc(memberKey) + '" aria-hidden="' + (isOpen ? "false" : "true") + '"><div class="reveal-inner"><div class="member-body">' + draftCard(draft, 0, { inGroup: true }) + "</div></div></div>" +
            "</div></div></div>";
        }).join("");
        html += "</div>";
        if (safeMembers.length > 0) {
          html += '<div class="actions"><button class="btn primary" data-action="group-promote" data-names="' + esc(JSON.stringify(safeMembers.map(function (m) { return m.name; }))) + '">' + icon("check") + (hasCollision ? "采纳其余 " + safeMembers.length + " 份新技能" : "全部采纳 · " + safeMembers.length + " 份") + "</button></div>";
        }
        html += "</section>";
        return html;
      }

      function renderDrafts(data, animate) {
        var config = data.config || {};
        var drafts = data.drafts || [];
        var html = "";
        if (!config.enabled) {
          html += '<div class="paused-bar">' + icon("pause") + '<div class="bar-body"><strong>后台复盘已暂停</strong> · 现有草稿与账本仍可操作</div><button class="btn small primary" data-action="enable">重新开启</button></div>';
        }
        if (!drafts.length) {
          return html + '<section class="card empty"><div class="empty-icon">' + icon("check") + "</div><h2>没有待审草稿</h2><p>" + (config.enabled ? "下一回合结束后会自动复盘，也可以现在手动跑一次。" : "开启自动复盘后，回合结束会自动沉淀新技能草稿。") + "</p>" + (config.enabled ? '<button class="btn primary" data-action="review">' + icon("play") + (state.busy === "review" ? "正在复盘…" : "立即复盘当前会话") + "</button>" : "") + "</section>";
        }
        var plan = state.plan;
        var used = Object.create(null);
        var junk = [];
        var staggerIdx = 0;
        if (plan) {
          if ((plan.autoPromote || []).length) {
            html += '<section class="group' + (animate ? " enter" : "") + '"><div class="group-head"><span class="group-title">同名升级</span><span class="badge info">' + plan.autoPromote.length + ' 份</span></div><p class="group-reason">这些草稿对应已有 AI 技能，可直接升级；旧版本会存入账本。</p><div class="group-members">';
            html += plan.autoPromote.map(function (item) {
              used[item.name] = true;
              var draft = drafts.filter(function (entry) { return entry.name === item.name; })[0];
              if (!draft) return "";
              var memberKey = "member:" + item.name;
              var isOpen = !!state.openKeys[memberKey];
              var restoredCls = state.restoredNames[item.name] ? " is-restored" : "";
              var b = draft.briefing || {};
              return '<div class="collapse-wrap" data-leave-key="' + esc(item.name) + '"><div class="collapse-inner"><div class="member' + (isOpen ? " is-open" : "") + restoredCls + '" data-wrap="' + esc(memberKey) + '">' +
                '<div class="member-head">' +
                '<button type="button" class="member-toggle" data-action="toggle-reveal" data-key="' + esc(memberKey) + '" aria-expanded="' + (isOpen ? "true" : "false") + '">' +
                '<div class="member-main"><div class="member-name">' + esc(b.titleZh || item.name) + '</div><div class="member-desc">' + esc(item.reason || "同名补丁") + "</div></div>" +
                icon("chevron", "chevron") + "</button>" +
                '<button class="btn small primary" data-action="promote-anchor" data-name="' + esc(item.name) + '" data-anchor="' + esc(item.anchor || item.name) + '">升级</button>' +
                "</div>" +
                '<div class="reveal' + (isOpen ? " open" : "") + '" data-reveal="' + esc(memberKey) + '" aria-hidden="' + (isOpen ? "false" : "true") + '"><div class="reveal-inner"><div class="member-body">' + draftCard(draft, 0, { previewOnly: true }) + '<div class="actions"><button class="btn danger" data-action="discard" data-name="' + esc(item.name) + '">' + icon("x") + "驳回</button></div></div></div></div>" +
                "</div></div></div>";
            }).join("");
            html += "</div>" + (plan.autoPromote.length >= 2 ? '<div class="actions"><button class="btn primary" data-action="tidy-auto">' + icon("check") + "全部采纳升级 · " + plan.autoPromote.length + " 份</button></div>" : "") + "</section>";
            staggerIdx += 1;
          }
          junk = (plan.corrupt || []).concat(plan.autoDrop || []);
          junk.forEach(function (item) { used[item.name] = true; });
          (plan.groups || []).forEach(function (group) {
            var names = (group.members || []).filter(function (name) { return !used[name]; });
            if (names.length > 1) {
              names.forEach(function (name) { used[name] = true; });
              staggerIdx += 1;
              html += groupCard({ theme: group.theme, reason: group.reason, members: names }, Math.min(staggerIdx, 4) * 28, animate);
            }
          });
        }
        drafts.forEach(function (draft) {
          if (used[draft.name]) return;
          staggerIdx += 1;
          html += draftCard(draft, Math.min(staggerIdx, 4) * 28, { animate: animate });
        });
        if (junk.length) {
          html += '<section class="group"><div class="group-head"><span class="group-title">无效草稿</span><span class="badge">' + junk.length + ' 份</span></div><p class="group-reason">缺少正文或内容过短，移入归档区，不删除且可撤销。</p><div class="group-members">';
          html += junk.map(function (item) {
            return '<div class="collapse-wrap" data-leave-key="' + esc(item.name) + '"><div class="collapse-inner"><div class="member"><div class="member-head"><div class="member-main"><div class="member-name">' + esc(item.name) + '</div><div class="member-desc">' + esc(item.reason || "无效草稿") + "</div></div></div></div></div></div>";
          }).join("");
          html += '</div><div class="actions"><button class="btn ghost" data-action="tidy-cleanup">清理到归档</button></div></section>';
        }
        return html;
      }

      function renderSkillsList(skills, unmanaged) {
        unmanaged = unmanaged || [];
        var q = skills.length > 6 ? (state.skillQuery || "").trim().toLowerCase() : "";
        var filtered = q ? skills.filter(function (s) {
          return s.name.toLowerCase().indexOf(q) >= 0 || String(s.description || "").toLowerCase().indexOf(q) >= 0;
        }) : skills;
        if (!filtered.length) {
          return '<section class="card empty"><div class="empty-icon">' + icon("search") + '</div><h2>没有匹配的技能</h2><p>试试换个关键词，或清空搜索条件。</p><button class="btn ghost" data-action="clear-search">清空筛选</button></section>';
        }
        return '<section class="card">' + filtered.map(function (skill) {
          var isUnmanaged = unmanaged.indexOf(skill.name) >= 0;
          var stateLabel = { active: "活跃", stale: "陈旧", archived: "归档" }[skill.state] || skill.state || "活跃";
          var key = "skill:" + skill.name;
          var isOpen = !!state.openKeys[key];
          var useCount = Number(skill.useCount || 0) || 0;
          return '<div class="row-item' + (isOpen ? " is-open" : "") + '" data-wrap="' + esc(key) + '">' +
            '<div class="row">' +
            '<button type="button" class="row-trigger" data-action="toggle-reveal" data-key="' + esc(key) + '" aria-expanded="' + (isOpen ? "true" : "false") + '">' +
            '<div class="row-main"><div class="row-label">' + esc(skill.name) + '</div><div class="row-sub">' + esc(skill.description || "—") + "</div></div>" +
            icon("chevron", "chevron") + "</button>" +
            '<div class="row-end">' +
            (isUnmanaged
              ? '<button class="btn small ghost" data-action="adopt" data-name="' + esc(skill.name) + '">计入使用统计</button>'
              : '<span class="chip">' + esc(stateLabel) + " · 使用 " + useCount + ' 次</span><button class="icon-btn" data-action="pin" data-name="' + esc(skill.name) + '" data-pinned="' + (skill.pinned ? "1" : "0") + '" aria-pressed="' + (skill.pinned ? "true" : "false") + '" aria-label="' + (skill.pinned ? "取消固定" : "固定") + '">' + icon("pin") + "</button>") +
            "</div>" +
            "</div>" +
            '<div class="reveal' + (isOpen ? " open" : "") + '" data-reveal="' + esc(key) + '" aria-hidden="' + (isOpen ? "false" : "true") + '"><div class="reveal-inner"><div class="row-drawer"><pre>' + esc(skill.body || "（无正文）") + "</pre>" +
            '<div class="skill-drawer-foot">' +
            (skill.createdBy === "agent"
              ? '<span class="row-sub">脱离后不再自动改写或归档，技能文件保留。</span><button class="btn small danger" data-action="disown" data-name="' + esc(skill.name) + '">脱离纳管</button>'
              : '<span class="row-sub">' + (isUnmanaged ? "手写或外部导入技能；计入统计只记使用次数，绝不自动改写正文。" : "手写或外部导入技能，默认受保护，绝不自动改写。") + "</span>") +
            "</div></div></div></div></div>";
        }).join("") + "</section>";
      }

      function renderSkills(data) {
        var skills = data.skills || [];
        var unmanaged = data.unmanaged || [];
        if (!skills.length) return '<section class="card empty"><div class="empty-icon">' + icon("book") + "</div><h2>还没有正式技能</h2><p>采纳第一份草稿后，它会出现在这里。</p></section>";
        var html = "";
        if (skills.length > 6) {
          html += '<div class="search-wrap">' + icon("search") + '<input class="search-input" type="search" aria-label="搜索技能" data-skill-search="1" placeholder="搜索技能名称或描述…" value="' + esc(state.skillQuery) + '"/><button type="button" class="search-clear" data-action="clear-search" aria-label="清空搜索" style="' + (state.skillQuery ? "" : "display:none") + '">' + icon("x") + "</button></div>";
        }
        html += '<div id="skills-list-host">' + renderSkillsList(skills, unmanaged) + "</div>";
        return html;
      }

      function renderDiffList(beforeFiles, afterFiles) {
        var mapB = Object.create(null);
        var mapA = Object.create(null);
        (beforeFiles || []).forEach(function (f) { mapB[f.relPath] = f; });
        (afterFiles || []).forEach(function (f) { mapA[f.relPath] = f; });
        var allMap = Object.create(null);
        Object.keys(mapB).forEach(function (k) { allMap[k] = true; });
        Object.keys(mapA).forEach(function (k) { allMap[k] = true; });
        var paths = Object.keys(allMap).sort();
        if (!paths.length) return '<div class="row-sub" style="padding:4px 0 10px">本次操作无文件变更快照</div>';
        return '<div class="diff-list">' + paths.map(function (p) {
          var b = mapB[p];
          var a = mapA[p];
          var label = !b ? "新增" : !a ? "移除" : b.sha === a.sha ? "未变" : "修改";
          var tone = !b ? "ok" : !a ? "err" : b.sha === a.sha ? "" : "brand";
          var size = a ? formatBytes(a.size) : b ? "-" + formatBytes(b.size) : "0 B";
          return '<div class="diff-row"><span class="badge ' + tone + '">' + label + '</span><span class="diff-path">' + esc(p) + '</span><span class="diff-size">' + esc(size) + "</span></div>";
        }).join("") + "</div>";
      }

      function renderLedger(data) {
        var ledger = data.recentLedger || [];
        if (!ledger.length) return '<section class="card empty"><div class="empty-icon">' + icon("clock") + "</div><h2>账本还是空的</h2><p>每次采纳、回滚、归档都会在这里留下可回滚的记录。</p></section>";
        var total = Number((data.stats && data.stats.ledger) || ledger.length) || ledger.length;
        var visible = ledger.slice(0, 30);
        var labels = { create: "新建", promote: "入库", patch: "补丁", rollback: "回滚", discard: "驳回", restore_draft: "恢复草稿", draft_create: "新建草稿", draft_patch: "更新草稿", draft_refine: "草稿修订", draft_update: "更新草稿", draft_add_reference: "新增引用", curator_create: "维护新建", curator_patch: "维护补丁", curator_write_file: "维护写入", curator_archive: "维护归档", adopt: "纳管", pin: "固定", disown: "脱离", consolidate: "建伞合并", tidy: "整理" };
        var head = total > visible.length
          ? '<div class="section-head"><h2 class="section-title">变更账本</h2><span class="section-meta">最近 ' + visible.length + " 条 / 共 " + total + " 条</span></div>"
          : "";
        return head + '<section class="card">' + visible.map(function (entry) {
          var canUndo = entry.action !== "rollback" && entry.action !== "restore_draft" && entry.action !== "discard" && entry.action.indexOf("draft_") !== 0 && entry.before && Array.isArray(entry.before.files);
          var hasArchive = entry.action === "discard" && entry.extra && entry.extra.archivedPath;
          var canRestore = hasArchive && entry.restorable !== false;
          var alreadyRestored = hasArchive && !!entry.alreadyRestored;
          var title = entry.extra && entry.extra.name ? entry.extra.name : entry.target;
          var diffKey = "ledger:" + entry.id;
          var isOpen = !!state.openKeys[diffKey];
          var hasFiles = ((entry.before && entry.before.files && entry.before.files.length) || 0) + ((entry.after && entry.after.files && entry.after.files.length) || 0) > 0;
          var tone = entry.action === "promote" || entry.action === "create" ? "ok" : entry.action === "rollback" || entry.action === "patch" ? "brand" : "";
          return '<div class="ledger-row' + (isOpen ? " is-open" : "") + '" data-wrap="' + esc(diffKey) + '"><div class="ledger-item">' +
            '<div class="ledger-main"><div class="ledger-title"><span class="chip ' + tone + '">' + esc(labels[entry.action] || entry.action) + '</span><span class="ledger-target">' + esc(title) + "</span>" + (alreadyRestored ? '<span class="badge">已恢复</span>' : "") + '</div><div class="ledger-desc">' + esc(entry.userComment || entry.rationale || (Number(entry.files || 0) + " 个文件")) + "</div></div>" +
            '<div class="ledger-end"><span class="ledger-time">' + esc(new Date(entry.ts).toLocaleString("zh-CN", { hour12: false })) + '</span><div class="ledger-actions">' +
            (hasFiles ? '<button class="btn small ghost" data-action="toggle-reveal" data-key="' + esc(diffKey) + '" aria-expanded="' + (isOpen ? "true" : "false") + '">' + (isOpen ? "收起" : "差异") + "</button>" : "") +
            (canUndo ? '<button class="btn small ghost" data-action="rollback" data-id="' + esc(entry.id) + '" data-target="' + esc(title) + '">回滚</button>' : "") +
            (canRestore ? '<button class="btn small ghost" data-action="restore" data-id="' + esc(entry.id) + '" data-target="' + esc(title) + '">恢复草稿</button>' : "") +
            "</div></div></div>" +
            (hasFiles ? '<div class="reveal' + (isOpen ? " open" : "") + '" data-reveal="' + esc(diffKey) + '" aria-hidden="' + (isOpen ? "false" : "true") + '"><div class="reveal-inner">' + renderDiffList(entry.before && entry.before.files, entry.after && entry.after.files) + "</div></div>" : "") +
            "</div>";
        }).join("") + "</section>";
      }

      function renderInfo(data) {
        var config = data.config || {};
        var last = data.lastReview;
        var statusMap = {
          saved: "已保存新草稿",
          applied: "已直接写入正式库",
          nothing: "无新技能信号",
          skipped: "无新技能信号",
          throttled: "节流跳过",
          running: "正在复盘",
          error: "上次复盘未成功",
          rejected: "输出未通过安全校验",
          apply_failed: "写入技能文件出错"
        };
        var lastText = last && last.ts
          ? new Date(last.ts).toLocaleString("zh-CN", { hour12: false }) + (last.status ? " · " + (statusMap[last.status] || last.status) : "")
          : "还没有运行";
        var host = String(config.httpHost || "127.0.0.1").trim() || "127.0.0.1";
        var displayHost = (host === "0.0.0.0" || host === "::" || host === "[::]") ? "<电脑局域网 IP>" : formatHostForUrl(host);
        var port = Number(config.httpPort != null ? config.httpPort : 18890) || 18890;
        var httpUrl = "http://" + displayHost + ":" + port + "/dsh-evolution/mobile";
        var modeIdx = config.mode === "apply" ? 1 : 0;
        var minTurns = Number(config.minTurnsBetween != null ? config.minTurnsBetween : 1);
        var minMinutes = Number(config.minMinutesBetween != null ? config.minMinutesBetween : 2);
        if (!Number.isFinite(minTurns)) minTurns = 1;
        if (!Number.isFinite(minMinutes)) minMinutes = 2;

        var html = '<section class="card">';
        html += '<div class="row-item"><div class="row"><div class="row-main"><div class="row-label">启用后台复盘采集</div><div class="row-sub">回合结束后自动提取可复用经验</div></div><div class="row-end"><button class="sw" role="switch" aria-checked="' + (config.enabled ? "true" : "false") + '" data-action="toggle-enabled" aria-label="启用后台复盘采集"></button></div></div></div>';
        html += '<div class="row-item"><div class="row"><div class="row-main"><div class="row-label">落盘模式</div><div class="row-sub" data-mode-hint="1">' + (config.mode === "apply" ? "通过四道闸门后立即写入正式库" : "先写入暂存区等你审阅决定") + '</div></div><div class="row-end"><div class="segmented" data-mode-seg="1" style="--seg-idx:' + modeIdx + '"><span class="seg-thumb" aria-hidden="true"></span><button type="button" class="seg-btn" data-action="set-mode" data-mode="draft" aria-pressed="' + (config.mode !== "apply" ? "true" : "false") + '">草稿审阅</button><button type="button" class="seg-btn" data-action="set-mode" data-mode="apply" aria-pressed="' + (config.mode === "apply" ? "true" : "false") + '">直接落盘</button></div></div></div></div>';
        if (config.enabled) {
          html += '<div class="row-item"><div class="row"><div class="row-main"><div class="row-label">立即复盘</div><div class="row-sub">不等下一回合，现在提取一次</div></div><div class="row-end"><button class="btn small primary" data-action="review"' + (state.busy === "review" ? " disabled" : "") + ">" + (state.busy === "review" ? "正在复盘…" : "立即复盘") + "</button></div></div></div>";
        }
        html += '<div class="row-item"><div class="row"><div class="row-main"><div class="row-label">节流</div><div class="row-sub">每 ' + esc(minTurns) + " 回合 / " + esc(minMinutes) + " 分钟最多一次</div></div></div></div>";
        html += '<div class="row-item"><div class="row"><div class="row-main"><div class="row-label">最近复盘</div><div class="row-sub">' + esc(lastText) + "</div></div></div></div>";
        html += '<div class="row-item"><div class="row"><div class="row-main"><div class="row-label">手机访问</div><div class="row-sub">' + esc(httpUrl) + (config.httpTokenSet ? "（已开启访问令牌）" : "") + "</div></div></div></div>";
        html += '<div class="row-item"><div class="row"><div class="row-main"><div class="row-label">技能目录</div><div class="row-sub">' + esc(config.skillsRoot || "~/.dsh/skills") + "</div></div></div></div>";
        html += "</section>";
        html += '<section class="card"><div class="row"><div class="row-main"><div class="row-label">装到主屏幕</div><div class="row-sub">Safari 分享 → 添加到主屏幕；Android Chrome 菜单 → 安装应用。安装后全屏打开，不经过浏览器地址栏。</div></div></div></section>';
        return html;
      }

      function renderOnboarding() {
        var cfg = (state.data && state.data.config) || {};
        var maxMsgs = Number(cfg.maxMessages || 24) || 24;
        var maxChars = Number(cfg.maxChars || 24000) || 24000;
        var root = esc(cfg.skillsRoot || "~/.dsh/skills");
        return '<section class="hero enter"><div class="hero-icon">' + icon("spark") + '</div><h2>把每次踩坑，<br/>变成下一次的本能</h2><p>回合结束后，DSH 进化会只读复盘这次会话，把可复用的流程整理成技能草稿。你只需要决定收不收。</p><ul class="bullets"><li><span class="tick">' + icon("check") + '</span><span>只读复盘，不改正式技能库</span></li><li><span class="tick">' + icon("check") + '</span><span>先草稿，后入库；采纳才生效</span></li><li><span class="tick">' + icon("check") + '</span><span>每次写入都有账本，可单条回滚</span></li></ul><button class="btn primary" data-action="enable">' + icon("play") + (state.busy === "enable" ? "正在开启…" : "开启 DSH 进化") + '</button><p class="fine">开启后会把最近 ' + esc(maxMsgs) + " 条消息（最多 " + esc(maxChars) + " 字符）发给当前会话模型做复盘。默认只写 " + root + '/.staging，确认后才进正式库。</p></section><p class="fine" style="text-align:center;margin-top:16px">开启后可随时在「参数」里关闭；关闭不会删除已生成的草稿。</p>';
      }

      function renderShell(updateMain, isTabSwitch) {
        var data = state.data;
        renderHeader();
        if (!data) {
          renderNav(false);
          if (state.error) {
            mainEl.innerHTML = '<section class="card empty"><div class="empty-icon">' + icon("alert") + "</div><h2>连接失败</h2><p>" + esc(state.error) + '</p><button class="btn primary" data-action="retry">重试连接</button></section>';
          }
          return;
        }
        var config = data.config || {};
        var stats = data.stats || {};
        var enabled = !!config.enabled;
        var hasData = (data.drafts || []).length > 0 || (data.skills || []).length > 0 || (stats.ledger || 0) > 0;
        var showApp = enabled || hasData;
        renderNav(showApp);

        if (updateMain) {
          var shouldStagger = !state.animatedTabs[state.tab];
          state.animatedTabs[state.tab] = true;
          var body = "";
          if (state.error) {
            body += '<div class="offline-bar">' + icon("alert") + '<div class="bar-body">同步暂时中断，当前显示上次状态</div><button class="btn small ghost" data-action="retry">重试</button></div>';
          }
          if (!showApp) {
            body += renderOnboarding();
          } else if (state.tab === "drafts") {
            body += renderDrafts(data, shouldStagger);
          } else if (state.tab === "skills") {
            body += renderSkills(data);
          } else if (state.tab === "ledger") {
            body += renderLedger(data);
          } else {
            body += renderInfo(data);
          }
          var dirCls = isTabSwitch ? (state.tabDir > 0 ? " dir-right" : state.tabDir < 0 ? " dir-left" : " dir-fade") : "";
          mainEl.innerHTML = '<div class="view-pane' + dirCls + '">' + body + "</div>";
          if (dirCls) {
            var pane = mainEl.firstElementChild;
            if (pane) {
              pane.addEventListener("animationend", function () {
                pane.classList.remove("dir-right", "dir-left", "dir-fade");
              }, { once: true });
            }
          }
        }

        var link = document.getElementById("manifest-link");
        if (link) link.href = "/dsh-evolution/manifest.webmanifest" + (token ? "?token=" + encodeURIComponent(token) : "");
        document.title = enabled ? "DSH 进化" : "DSH 进化 · 未开启";
      }

      function syncModeSegInPlace(nextMode) {
        var seg = mainEl.querySelector("[data-mode-seg]");
        if (seg) {
          seg.style.setProperty("--seg-idx", nextMode === "apply" ? "1" : "0");
          seg.querySelectorAll('[data-action="set-mode"]').forEach(function (b) {
            b.setAttribute("aria-pressed", b.getAttribute("data-mode") === nextMode ? "true" : "false");
          });
        }
        var hint = mainEl.querySelector("[data-mode-hint]");
        if (hint) {
          hint.textContent = nextMode === "apply" ? "通过四道闸门后立即写入正式库" : "先写入暂存区等你审阅决定";
        }
      }

      // ---------- 跟手可拖拽底部确认弹窗 ----------
      function openSheet(kind, payload) {
        if (sheetClosingTimer) { clearTimeout(sheetClosingTimer); sheetClosingTimer = null; }
        previousFocus = document.activeElement && typeof document.activeElement.focus === "function" ? document.activeElement : null;
        state.confirm = Object.assign({ kind: kind }, payload || {});
        var targetName = state.confirm.name || state.confirm.target || "";
        var copy = {
          discard: { title: targetName ? "驳回草稿「" + targetName + "」？" : "驳回这份草稿？", body: "草稿会移入归档区，不会删除；正式技能库保持 0 改动，可撤销。", confirm: "驳回并归档", danger: true },
          replace: { title: targetName ? "替换「" + targetName + "」正文？" : "替换用户手写技能正文？", body: "该技能不是由 AI 创建。替换后旧版本会写入账本，可随时回滚。", confirm: "确认替换", danger: true },
          rollback: { title: targetName ? "回滚「" + targetName + "」的变更？" : "回滚这次变更？", body: "会先把当前状态安全捕获，再恢复到变更前；捕获失败会拒绝执行。", confirm: "确认回滚", danger: true },
          cleanup: { title: "清理无效草稿？", body: "缺少正文或内容过短的草稿会移入 .archive 并记账，不删除且可撤销。", confirm: "清理到归档", danger: false },
          disown: { title: "脱离纳管「" + targetName + "」？", body: "脱离后不再自动改写或归档，技能文件保留且可撤销。", confirm: "确认脱离", danger: true },
          mode: { title: "切换为直接落盘？", body: "之后通过四道闸门的技能会立即进入正式库，不再等你审阅。仍可在账本单条回滚。", confirm: "确认切换", danger: true }
        }[state.confirm.kind] || { title: "确认操作？", body: "", confirm: "确认", danger: false };

        sheetHost.innerHTML =
          '<div class="backdrop" data-action="close-sheet"></div>' +
          '<div class="sheet" role="dialog" aria-modal="true" aria-label="' + esc(copy.title) + '">' +
          '<div class="sheet-grabber" aria-hidden="true"></div>' +
          "<h3>" + esc(copy.title) + "</h3><p>" + esc(copy.body) + "</p>" +
          '<div class="actions"><button class="btn ghost" data-action="close-sheet">取消</button>' +
          '<button class="btn ' + (copy.danger ? "danger" : "primary") + '" data-action="confirm">' + esc(copy.confirm) + "</button></div></div>";

        var backdrop = sheetHost.querySelector(".backdrop");
        var sheet = sheetHost.querySelector(".sheet");
        sheetOpen = true;
        bindSheetDrag(sheet, backdrop);
        var focusTarget = sheet && sheet.querySelector('[data-action="close-sheet"]');
        requestAnimationFrame(function () {
          requestAnimationFrame(function () {
            if (!sheetOpen) return;
            if (backdrop) backdrop.classList.add("is-open");
            if (sheet) sheet.classList.add("is-open");
            if (focusTarget && typeof focusTarget.focus === "function") focusTarget.focus();
          });
        });
      }

      function closeSheet() {
        if (!state.confirm && !sheetOpen) return;
        state.confirm = null;
        sheetOpen = false;
        var restoreEl = previousFocus;
        previousFocus = null;
        var backdrop = sheetHost.querySelector(".backdrop");
        var sheet = sheetHost.querySelector(".sheet");
        if (!sheet || reducedMotion()) {
          sheetHost.innerHTML = "";
          if (restoreEl && restoreEl.isConnected && typeof restoreEl.focus === "function") restoreEl.focus();
          return;
        }
        sheet.classList.remove("is-dragging", "is-open");
        sheet.style.transform = "";
        if (backdrop) {
          backdrop.classList.remove("is-dragging", "is-open");
          backdrop.style.opacity = "";
        }
        if (restoreEl && restoreEl.isConnected && typeof restoreEl.focus === "function") restoreEl.focus();
        sheetClosingTimer = setTimeout(function () {
          if (!sheetOpen) sheetHost.innerHTML = "";
          sheetClosingTimer = null;
        }, 320);
      }

      function bindSheetDrag(sheet, backdrop) {
        if (!sheet) return;
        var dragging = false;
        var startY = 0;
        var lastY = 0;
        var lastTs = 0;
        var velocity = 0;
        var currentDy = 0;

        sheet.addEventListener("pointerdown", function (e) {
          if (e.target.closest("button")) return;
          dragging = true;
          startY = lastY = e.clientY;
          lastTs = Date.now();
          velocity = 0;
          currentDy = 0;
          sheet.classList.add("is-dragging");
          if (backdrop) backdrop.classList.add("is-dragging");
          if (sheet.setPointerCapture) try { sheet.setPointerCapture(e.pointerId); } catch (_) {}
        });

        sheet.addEventListener("pointermove", function (e) {
          if (!dragging) return;
          var now = Date.now();
          var rawDy = e.clientY - startY;
          // 向上拖带轻柔橡皮筋阻尼，向下拖 1:1 跟手
          currentDy = rawDy < 0 ? rawDy * 0.18 : rawDy;
          var dt = Math.max(1, now - lastTs);
          velocity = (e.clientY - lastY) / dt;
          lastY = e.clientY;
          lastTs = now;
          sheet.style.transform = "translate3d(0," + currentDy + "px,0)";
          if (backdrop) {
            backdrop.style.opacity = String(Math.max(0, 1 - Math.max(0, currentDy) / 280));
          }
        });

        var release = function () {
          if (!dragging) return;
          dragging = false;
          sheet.classList.remove("is-dragging");
          if (backdrop) backdrop.classList.remove("is-dragging");
          var recentFlick = currentDy > 18 && velocity > 0.45 && (Date.now() - lastTs) < 100;
          if (currentDy > 72 || recentFlick) {
            closeSheet();
          } else {
            sheet.style.transform = "";
            if (backdrop) backdrop.style.opacity = "";
          }
        };

        sheet.addEventListener("pointerup", release);
        sheet.addEventListener("pointercancel", release);
      }

      function confirmAction() {
        var pending = state.confirm;
        if (!pending) return;
        closeSheet();
        if (pending.kind === "discard") {
          act("d:" + pending.name, function () {
            return call("/discard", { method: "POST", body: JSON.stringify({ name: pending.name, comment: pending.comment || "" }) });
          }, "已驳回并归档「" + pending.name + "」", function (result) {
            return result.entryId ? { label: "撤销", type: "restore", id: result.entryId, name: pending.name } : null;
          }, { names: [pending.name], kind: "discard" });
          return;
        }
        if (pending.kind === "replace") {
          var replaceBody = { name: pending.name, replaceExisting: true };
          if (pending.comment) {
            replaceBody.comment = pending.comment;
            replaceBody.evolveWithComment = true;
          }
          act("d:" + pending.name, function () {
            return call("/promote", { method: "POST", body: JSON.stringify(replaceBody) });
          }, "已替换「" + pending.name + "」正文", function () {
            return { label: "查看账本", type: "tab", tab: "ledger" };
          }, { names: [pending.name], kind: "approve" });
          return;
        }
        if (pending.kind === "rollback") {
          act("r:" + pending.id, function () {
            return call("/rollback", { method: "POST", body: JSON.stringify({ id: pending.id }) });
          }, "已回滚「" + pending.target + "」");
          return;
        }
        if (pending.kind === "cleanup") {
          var junkNames = ((state.plan && state.plan.corrupt) || []).concat((state.plan && state.plan.autoDrop) || []).map(function (i) { return i.name; });
          act("tidy-cleanup", function () {
            return call("/tidy", { method: "POST", body: JSON.stringify({ dryRun: false, only: "cleanup" }) });
          }, function (result) {
            var done = Array.isArray(result && result.discarded) ? result.discarded.length : junkNames.length;
            var errCnt = Array.isArray(result && result.errors) ? result.errors.length : 0;
            return errCnt ? "已归档 " + done + " 份无效草稿；" + errCnt + " 份未处理" : "已把 " + done + " 份无效草稿移入归档";
          }, function (result) {
            var ids = Array.isArray(result && result.discardedEntryIds) ? result.discardedEntryIds : [];
            var restoredNames = Array.isArray(result && result.discarded) ? result.discarded : junkNames;
            return ids.length ? { label: "撤销", type: "restore-many", ids: ids, names: restoredNames } : { label: "查看账本", type: "tab", tab: "ledger" };
          }, { names: junkNames, kind: "discard" });
          return;
        }
        if (pending.kind === "disown") {
          act("skill:" + pending.name, function () {
            return call("/disown", { method: "POST", body: JSON.stringify({ name: pending.name }) });
          }, "已脱离纳管「" + pending.name + "」", function () {
            return { label: "撤销", type: "adopt", name: pending.name };
          });
          return;
        }
        if (pending.kind === "mode") {
          syncModeSegInPlace("apply");
          act("config", function () {
            return call("/config", { method: "POST", body: JSON.stringify({ mode: "apply" }) });
          }, "已切换为直接落盘", function () {
            return { label: "撤销", type: "config", config: { mode: "draft" } };
          }, null, {
            onError: function () { syncModeSegInPlace("draft"); }
          });
        }
      }

      function runToastAction() {
        var toast = state.toast;
        if (!toast || !toast.action) return;
        var action = toast.action;
        if (action.type !== "tab" && state.busy) return;
        dismissToast(0);
        if (action.type === "restore") {
          act("restore", function () {
            return call("/restore-draft", { method: "POST", body: JSON.stringify({ id: action.id }) }).then(function (r) {
              markRestored(action.name);
              return r;
            });
          }, "已恢复草稿");
          return;
        }
        if (action.type === "restore-many") {
          act("restore", function () {
            return action.ids.reduce(function (p, id) {
              return p.then(function () { return call("/restore-draft", { method: "POST", body: JSON.stringify({ id: id }) }); });
            }, Promise.resolve()).then(function () { markRestored(action.names || []); });
          }, "已恢复 " + action.ids.length + " 份草稿");
          return;
        }
        if (action.type === "pin") {
          act("pin", function () {
            return call("/pin", { method: "POST", body: JSON.stringify({ name: action.name, pinned: action.pinned }) });
          }, action.pinned ? "已固定" : "已取消固定");
          return;
        }
        if (action.type === "adopt") {
          act("skill:" + action.name, function () {
            return call("/adopt", { method: "POST", body: JSON.stringify({ name: action.name }) });
          }, "已重新计入统计");
          return;
        }
        if (action.type === "disown") {
          act("skill:" + action.name, function () {
            return call("/disown", { method: "POST", body: JSON.stringify({ name: action.name }) });
          }, "已取消统计");
          return;
        }
        if (action.type === "config") {
          if (action.config && action.config.mode) syncModeSegInPlace(action.config.mode);
          act("config", function () {
            return call("/config", { method: "POST", body: JSON.stringify(action.config) });
          }, "已撤销");
          return;
        }
        if (action.type === "tab") {
          switchTab(action.tab || "ledger");
        }
      }

      function switchTab(nextTab) {
        if (!nextTab || nextTab === state.tab) return;
        var tabs = visibleTabs(state.data || {});
        var prevIdx = tabs.findIndex(function (t) { return t.id === state.tab; });
        var nextIdx = tabs.findIndex(function (t) { return t.id === nextTab; });
        state.tabDir = nextIdx > prevIdx ? 1 : nextIdx < prevIdx ? -1 : 0;
        state.tab = nextTab;
        renderShell(true, true);
        window.scrollTo({ top: 0, behavior: scrollBehavior() });
      }

      // 原地切换 Reveal，绝不重绘整页
      function toggleRevealInPlace(key, triggerEl) {
        var nextOpen = !state.openKeys[key];
        state.openKeys[key] = nextOpen;
        var panel = mainEl.querySelector('[data-reveal="' + cssEsc(key) + '"]');
        if (panel) {
          panel.classList.toggle("open", nextOpen);
          panel.setAttribute("aria-hidden", nextOpen ? "false" : "true");
        }
        var wrap = mainEl.querySelector('[data-wrap="' + cssEsc(key) + '"]');
        if (wrap) wrap.classList.toggle("is-open", nextOpen);
        if (triggerEl) {
          triggerEl.setAttribute("aria-expanded", nextOpen ? "true" : "false");
          if (triggerEl.hasAttribute("data-composer-btn")) {
            triggerEl.textContent = nextOpen ? "收起批示" : "补充批示";
          } else if (key.indexOf("ledger:") === 0) {
            triggerEl.textContent = nextOpen ? "收起" : "差异";
          }
        }
        if (key.indexOf("composer:") === 0) {
          if (state.composerFocusTimer) { clearTimeout(state.composerFocusTimer); state.composerFocusTimer = null; }
          if (nextOpen) {
            var draftName = key.slice("composer:".length);
            state.composerFocusTimer = setTimeout(function () {
              state.composerFocusTimer = null;
              if (!state.openKeys[key]) return;
              var box = mainEl.querySelector('textarea[data-comment="' + cssEsc(draftName) + '"]');
              if (box) { box.focus(); box.scrollIntoView({ block: "center", behavior: scrollBehavior() }); }
            }, 90);
          }
        }
      }

      function syncComposerButtons(name) {
        var hasText = combinedDirective(name).length > 0;
        var composer = mainEl.querySelector('[data-composer="' + cssEsc(name) + '"]');
        if (!composer) return;
        composer.querySelectorAll("[data-needs-comment]").forEach(function (btn) {
          btn.disabled = !hasText || state.busy === "d:" + name;
        });
      }

      function updateSkillsSearchInPlace() {
        var host = document.getElementById("skills-list-host");
        if (host && state.data) host.innerHTML = renderSkillsList(state.data.skills || [], state.data.unmanaged || []);
        var clearBtn = mainEl.querySelector(".search-clear");
        if (clearBtn) clearBtn.style.display = state.skillQuery ? "" : "none";
      }

      document.addEventListener("click", function (event) {
        var element = event.target.closest("[data-action]");
        if (!element) return;
        var action = element.getAttribute("data-action");
        if (state.busy && ["tab", "toast-action", "close-sheet", "refresh", "retry", "toggle-reveal", "clear-search"].indexOf(action) < 0) return;
        var name = element.getAttribute("data-name") || "";
        var id = element.getAttribute("data-id") || "";
        var target = element.getAttribute("data-target") || "";

        if (action === "tab") { switchTab(element.getAttribute("data-tab")); return; }
        if (action === "toggle-reveal") { toggleRevealInPlace(element.getAttribute("data-key") || "", element); return; }
        if (action === "refresh" || action === "retry") { load(true, true); return; }
        if (action === "clear-search") {
          state.skillQuery = "";
          var inp = mainEl.querySelector("[data-skill-search]");
          if (inp) { inp.value = ""; inp.focus(); }
          updateSkillsSearchInPlace();
          return;
        }
        if (action === "enable") {
          act("enable", function () { return call("/config", { method: "POST", body: JSON.stringify({ enabled: true }) }); }, "已开启 DSH 进化", function () {
            return { label: "撤销", type: "config", config: { enabled: false } };
          });
          return;
        }
        if (action === "toggle-enabled") {
          var enabled = !!((state.data && state.data.config) || {}).enabled;
          element.setAttribute("aria-checked", enabled ? "false" : "true");
          act("config", function () { return call("/config", { method: "POST", body: JSON.stringify({ enabled: !enabled }) }); }, enabled ? "已暂停后台复盘" : "已开启后台复盘", function () {
            return { label: "撤销", type: "config", config: { enabled: enabled } };
          }, null, {
            onError: function () { element.setAttribute("aria-checked", enabled ? "true" : "false"); }
          });
          return;
        }
        if (action === "set-mode") {
          var mode = element.getAttribute("data-mode");
          var curMode = ((state.data && state.data.config) || {}).mode || "draft";
          if (mode === curMode) return;
          if (mode === "apply") {
            openSheet("mode");
          } else {
            syncModeSegInPlace("draft");
            act("config", function () { return call("/config", { method: "POST", body: JSON.stringify({ mode: "draft" }) }); }, "已切换为草稿审阅", function () {
              return { label: "撤销", type: "config", config: { mode: "apply" } };
            }, null, {
              onError: function () { syncModeSegInPlace(curMode); }
            });
          }
          return;
        }
        if (action === "review") {
          var curApply = ((state.data && state.data.config) || {}).mode === "apply";
          act("review", function () {
            return call("/review", { method: "POST", body: JSON.stringify({}) }).then(function (r) {
              if (r && ((r.detail && r.detail.ok === false) || (r.result && r.result.ok === false))) {
                throw new Error((r.detail && r.detail.error) || (r.result && r.result.error) || "复盘执行失败");
              }
              return r;
            });
          }, function (result) {
            var t = (result && result.detail && result.detail.target) || (result && result.result && result.result.target);
            var w = (result && result.detail && result.detail.written && result.detail.written.length);
            if (w == null) w = (result && result.result && result.result.written && result.result.written.length);
            if (t && w !== 0) {
              return curApply ? "复盘完成：已写入技能「" + t + "」" : "复盘完成：已生成草稿「" + t + "」";
            }
            return "复盘完成：当前会话没有新的可复用技能信号";
          }, function (result) {
            var t = (result && result.detail && result.detail.target) || (result && result.result && result.result.target);
            var w = (result && result.detail && result.detail.written && result.detail.written.length);
            if (w == null) w = (result && result.result && result.result.written && result.result.written.length);
            if (!t || w === 0) return null;
            return curApply ? { label: "查看技能", type: "tab", tab: "skills" } : { label: "去审阅", type: "tab", tab: "drafts" };
          });
          return;
        }
        if (action === "quick") {
          // 原地多选切换，绝不重建 textarea 或打断输入法
          var text = element.getAttribute("data-text") || "";
          var list = state.selectedQuicks[name] || [];
          var idx = list.indexOf(text);
          if (idx >= 0) list.splice(idx, 1);
          else list.push(text);
          state.selectedQuicks[name] = list;
          element.setAttribute("aria-pressed", idx < 0 ? "true" : "false");
          syncComposerButtons(name);
          return;
        }
        if (action === "promote") {
          if (element.getAttribute("data-patch") === "1") { openSheet("replace", { name: name }); return; }
          act("d:" + name, function () {
            return call("/promote", { method: "POST", body: JSON.stringify({ name: name }) });
          }, "已采纳「" + name + "」", function () {
            return { label: "查看账本", type: "tab", tab: "ledger" };
          }, { names: [name], kind: "approve" });
          return;
        }
        if (action === "promote-anchor") {
          var anchor = element.getAttribute("data-anchor") || "";
          act("d:" + name, function () {
            return call("/promote-anchor", { method: "POST", body: JSON.stringify({ name: name, anchor: anchor, comment: "移动端 Tidy 升级" }) });
          }, "已把「" + name + "」升级进「" + anchor + "」", function () {
            return { label: "查看账本", type: "tab", tab: "ledger" };
          }, { names: [name], kind: "approve" });
          return;
        }
        if (action === "promote-comment") {
          var directive = combinedDirective(name);
          if (!directive) return;
          if (element.getAttribute("data-patch") === "1") { openSheet("replace", { name: name, comment: directive }); return; }
          act("d:" + name, function () {
            return call("/promote", { method: "POST", body: JSON.stringify({ name: name, comment: directive, evolveWithComment: true }) });
          }, "已按批示采纳「" + name + "」", function () {
            return { label: "查看账本", type: "tab", tab: "ledger" };
          }, { names: [name], kind: "approve" });
          return;
        }
        if (action === "refine") {
          var refineDirective = combinedDirective(name);
          if (!refineDirective) return;
          act("d:" + name, function () {
            return call("/refine-draft", { method: "POST", body: JSON.stringify({ name: name, comment: refineDirective }) }).then(function (r) {
              delete state.comments[name];
              delete state.selectedQuicks[name];
              return r;
            });
          }, "AI 已按批示修订「" + name + "」");
          return;
        }
        if (action === "discard") { openSheet("discard", { name: name, comment: combinedDirective(name) }); return; }
        if (action === "rollback") { openSheet("rollback", { id: id, target: target }); return; }
        if (action === "disown") { openSheet("disown", { name: name }); return; }
        if (action === "adopt") {
          act("skill:" + name, function () {
            return call("/adopt", { method: "POST", body: JSON.stringify({ name: name }) });
          }, "已将「" + name + "」计入使用统计", function () {
            return { label: "撤销", type: "disown", name: name };
          });
          return;
        }
        if (action === "restore") {
          act("restore:" + id, function () {
            return call("/restore-draft", { method: "POST", body: JSON.stringify({ id: id }) }).then(function (r) {
              markRestored(target);
              return r;
            });
          }, "已恢复草稿「" + (target || "") + "」", function () {
            return { label: "去审阅", type: "tab", tab: "drafts" };
          });
          return;
        }
        if (action === "group-promote") {
          var rawNames = element.getAttribute("data-names") || "";
          var names = [];
          try {
            var parsed = JSON.parse(rawNames);
            if (Array.isArray(parsed)) names = parsed.filter(Boolean);
          } catch (_) {
            names = rawNames.split(",").filter(Boolean);
          }
          if (!names.length) return;
          act("group", function () {
            return call("/promote-batch", { method: "POST", body: JSON.stringify({ names: names, comment: "手机端：分组采纳" }) });
          }, function (result) {
            return result && result.errors && result.errors.length
              ? "已采纳 " + ((result.promoted || []).length) + " 份；" + result.errors.length + " 份未处理"
              : "已采纳本组 " + names.length + " 份草稿";
          }, function () {
            return { label: "查看账本", type: "tab", tab: "ledger" };
          }, { names: names, kind: "approve" });
          return;
        }
        if (action === "tidy-auto") {
          var autoNames = ((state.plan && state.plan.autoPromote) || []).map(function (i) { return i.name; });
          act("tidy-auto", function () {
            return call("/tidy", { method: "POST", body: JSON.stringify({ dryRun: false, only: "auto" }) });
          }, function (result) {
            var done = Array.isArray(result && result.promoted) ? result.promoted.length : autoNames.length;
            var errCnt = Array.isArray(result && result.errors) ? result.errors.length : 0;
            return errCnt ? "已采纳 " + done + " 份升级；" + errCnt + " 份未处理" : "已采纳 " + done + " 份同名升级";
          }, function () {
            return { label: "查看账本", type: "tab", tab: "ledger" };
          }, { names: autoNames, kind: "approve" });
          return;
        }
        if (action === "tidy-cleanup") { openSheet("cleanup"); return; }
        if (action === "pin") {
          var pinned = element.getAttribute("data-pinned") === "1";
          var nextPinned = !pinned;
          // 原地立刻更新固定视觉与图标轻跳，失败时完整回滚
          element.setAttribute("data-pinned", nextPinned ? "1" : "0");
          element.setAttribute("aria-pressed", nextPinned ? "true" : "false");
          element.setAttribute("aria-label", nextPinned ? "取消固定" : "固定");
          if (nextPinned) {
            element.classList.remove("pin-pop");
            void element.offsetWidth;
            element.classList.add("pin-pop");
          }
          act("pin", function () {
            return call("/pin", { method: "POST", body: JSON.stringify({ name: name, pinned: nextPinned }) });
          }, nextPinned ? "已固定「" + name + "」" : "已取消固定「" + name + "」", function () {
            return { label: "撤销", type: "pin", name: name, pinned: pinned };
          }, null, {
            onError: function () {
              element.setAttribute("data-pinned", pinned ? "1" : "0");
              element.setAttribute("aria-pressed", pinned ? "true" : "false");
              element.setAttribute("aria-label", pinned ? "取消固定" : "固定");
            }
          });
          return;
        }
        if (action === "close-sheet") { closeSheet(); return; }
        if (action === "confirm") { confirmAction(); return; }
        if (action === "toast-action") { runToastAction(); return; }
      });

      document.addEventListener("input", function (event) {
        var box = event.target.closest("[data-comment]");
        if (box) {
          var name = box.getAttribute("data-comment");
          state.comments[name] = box.value;
          syncComposerButtons(name);
          return;
        }
        var search = event.target.closest("[data-skill-search]");
        if (search) {
          state.skillQuery = search.value;
          updateSkillsSearchInPlace();
        }
      });

      document.addEventListener("keydown", function (event) {
        if (event.key === "Escape") {
          if (sheetOpen) closeSheet();
          else if (state.toast) dismissToast(0);
          return;
        }
        if (event.key === "Tab" && sheetOpen) {
          var sheet = sheetHost.querySelector(".sheet");
          if (!sheet) return;
          var focusables = Array.prototype.slice.call(sheet.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'));
          if (!focusables.length) return;
          var first = focusables[0];
          var last = focusables[focusables.length - 1];
          if (event.shiftKey) {
            if (document.activeElement === first || !sheet.contains(document.activeElement)) {
              event.preventDefault();
              last.focus();
            }
          } else {
            if (document.activeElement === last || !sheet.contains(document.activeElement)) {
              event.preventDefault();
              first.focus();
            }
          }
        }
      });

      window.addEventListener("scroll", function () {
        headEl.classList.toggle("scrolled", window.scrollY > 4);
      }, { passive: true });

      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("/dsh-evolution/sw.js").catch(function () {});
      }

      function isTyping() {
        var el = document.activeElement;
        return !!el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.isContentEditable);
      }

      function canPoll() {
        return !document.hidden && !state.confirm && !state.busy && state.pollPaused === 0 && !isTyping();
      }

      load(true, false);
      setInterval(function () {
        if (canPoll()) load(false, false);
      }, 10000);
      document.addEventListener("visibilitychange", function () {
        if (canPoll()) load(false, false);
      });
    })();
  </script>
</body>
</html>`;
