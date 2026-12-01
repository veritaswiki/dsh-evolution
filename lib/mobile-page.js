/**
 * 手机 / PWA 审批台。
 *
 * 与桌面工作台共用同一套产品语言：
 *   - 能系统判断的（Tidy 分组、同名升级、无效草稿）直接给出分组与动作；
 *   - 采纳不再强制写批示，批示是可选增强；
 *   - 驳回、回滚、归档都要二次确认，驳回可撤销；
 *   - 所有动效使用同一组曲线与时长，并尊重 prefers-reduced-motion。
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
const CACHE = "dsh-evolution-shell-v1";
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
      --warn-soft: rgba(154, 91, 0, 0.1);
      --err: #b3261e;
      --err-soft: rgba(179, 38, 30, 0.1);
      --shadow: 0 10px 30px rgba(20, 20, 30, 0.08);
      --shadow-lift: 0 18px 50px rgba(20, 20, 30, 0.14);
      --r-sm: 10px;
      --r-md: 14px;
      --r-lg: 20px;
      --ease: cubic-bezier(0.22, 1, 0.36, 1);
      --ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1);
      --d1: 120ms;
      --d2: 180ms;
      --d3: 280ms;
      --d4: 380ms;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #0b0b0f;
        --surface: #15151b;
        --surface-2: #1e1e26;
        --surface-3: #272730;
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
        --warn-soft: rgba(251, 191, 36, 0.12);
        --err: #f87171;
        --err-soft: rgba(248, 113, 113, 0.12);
        --shadow: 0 10px 30px rgba(0, 0, 0, 0.35);
        --shadow-lift: 0 18px 50px rgba(0, 0, 0, 0.5);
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
      padding: calc(10px + env(safe-area-inset-top, 0px)) 14px calc(112px + env(safe-area-inset-bottom, 0px));
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
    }
    button, input, textarea { font: inherit; color: inherit; }
    button { cursor: pointer; }
    a { color: var(--brand); }
    .wrap { max-width: 560px; margin: 0 auto; }
    .head {
      position: sticky; top: 0; z-index: 20;
      display: flex; align-items: center; gap: 10px;
      margin: -10px -14px 12px; padding: calc(12px + env(safe-area-inset-top, 0px)) 14px 10px;
      background: color-mix(in srgb, var(--bg) 95%, transparent);
      backdrop-filter: saturate(1.4) blur(20px);
      -webkit-backdrop-filter: saturate(1.4) blur(20px);
      border-bottom: 0.5px solid transparent;
      transition: border-color var(--d2) var(--ease);
    }
    .head.scrolled { border-bottom-color: var(--line); }
    .logo {
      width: 34px; height: 34px; flex: none; border-radius: 11px;
      display: grid; place-items: center;
      background: var(--brand-soft); color: var(--brand);
    }
    .logo svg { width: 20px; height: 20px; }
    .head-main { min-width: 0; flex: 1; }
    .head-title { margin: 0; font-size: 19px; font-weight: 700; letter-spacing: -0.02em; }
    .head-sub { margin: 1px 0 0; font-size: 11.5px; color: var(--sub); }
    .head-actions { display: flex; align-items: center; gap: 6px; }
    .icon-btn {
      width: 40px; height: 40px; border: 1px solid var(--line); border-radius: 12px;
      background: var(--surface); color: var(--sub); display: grid; place-items: center;
      transition: background var(--d1) var(--ease), transform var(--d1) var(--ease), border-color var(--d1) var(--ease);
    }
    .icon-btn:active { transform: scale(0.94); background: var(--surface-2); }
    .icon-btn[data-pinned="1"] { color: var(--brand); background: var(--brand-soft); }
    .icon-btn svg { width: 18px; height: 18px; }
    .chip {
      display: inline-flex; align-items: center; gap: 5px;
      height: 26px; padding: 0 10px; border-radius: 999px;
      border: 1px solid var(--line); background: var(--surface); color: var(--sub);
      font-size: 11.5px; font-weight: 600; white-space: nowrap;
    }
    .chip .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--tertiary); }
    .chip.ok { color: var(--ok); border-color: color-mix(in srgb, var(--ok) 30%, transparent); background: var(--ok-soft); }
    .chip.ok .dot { background: var(--ok); box-shadow: 0 0 0 3px var(--ok-soft); }
    .chip.warn { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 30%, transparent); background: var(--warn-soft); }
    .chip.brand { color: var(--brand); border-color: color-mix(in srgb, var(--brand) 30%, transparent); background: var(--brand-soft); }
    .section { margin: 0 0 18px; }
    .section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; margin: 0 2px 8px; }
    .section-title { margin: 0; font-size: 13px; font-weight: 700; letter-spacing: 0.01em; }
    .section-meta { font-size: 11.5px; color: var(--sub); }
    .card {
      background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-lg);
      padding: 16px; box-shadow: var(--shadow);
      animation: rise var(--d4) var(--ease) both;
      animation-delay: var(--delay, 0ms);
    }
    .card + .card, .card + .group, .group + .card, .group + .group { margin-top: 10px; }
    .group {
      background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-lg);
      padding: 14px; box-shadow: var(--shadow);
      animation: rise var(--d4) var(--ease) both; animation-delay: var(--delay, 0ms);
    }
    .group-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .group-title { font-size: 15px; font-weight: 700; letter-spacing: -0.01em; }
    .group-reason { margin: 3px 0 10px; font-size: 12px; color: var(--sub); }
    .group-members { display: flex; flex-direction: column; gap: 8px; }
    .member {
      border: 1px solid var(--line); border-radius: var(--r-md); background: var(--bg);
      overflow: hidden;
    }
    .member summary {
      list-style: none; display: flex; align-items: center; gap: 10px;
      min-height: 48px; padding: 10px 12px; cursor: pointer;
    }
    .member summary::-webkit-details-marker { display: none; }
    .member-main { min-width: 0; flex: 1; }
    .member-name { font-size: 13px; font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .member-desc { margin-top: 2px; font-size: 11.5px; color: var(--sub); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; white-space: normal; }
    .member-body { padding: 0 12px 12px; animation: fade var(--d3) var(--ease) both; }
    details[open] > summary + .member-body { animation: reveal var(--d3) var(--ease) both; }
    details.source[open] > pre { animation: fade var(--d3) var(--ease) both; }
    .chevron { width: 16px; height: 16px; color: var(--tertiary); transition: transform var(--d2) var(--ease); flex: none; }
    .ico { width: 16px; height: 16px; flex: none; }
    details[open] > summary .chevron { transform: rotate(90deg); }
    .badge {
      display: inline-flex; align-items: center; height: 22px; padding: 0 8px;
      border-radius: 999px; border: 1px solid var(--line); color: var(--sub);
      font-size: 10.5px; font-weight: 650; white-space: nowrap;
    }
    .badge.brand { color: var(--brand); border-color: color-mix(in srgb, var(--brand) 30%, transparent); background: var(--brand-soft); }
    .badge.warn { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 30%, transparent); background: var(--warn-soft); }
    .draft-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .draft-name { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; color: var(--sub); }
    .draft-title { margin: 8px 0 0; font-size: 18px; line-height: 1.3; font-weight: 700; letter-spacing: -0.02em; }
    .draft-summary { margin: 6px 0 0; font-size: 13.5px; color: var(--sub); }
    .trigger {
      margin-top: 10px; padding: 10px 12px; border-radius: var(--r-md);
      background: var(--brand-soft); color: var(--text); font-size: 12.5px;
    }
    .trigger b { color: var(--brand); font-weight: 700; }
    .steps { margin: 12px 0 0; padding: 0; list-style: none; counter-reset: step; }
    .steps li {
      counter-increment: step; position: relative; padding: 9px 0 9px 34px;
      border-top: 1px solid var(--line); font-size: 13px;
    }
    .steps li::before {
      content: counter(step); position: absolute; left: 0; top: 9px;
      width: 22px; height: 22px; border-radius: 50%;
      display: grid; place-items: center; background: var(--surface-2); color: var(--sub);
      font-size: 10.5px; font-weight: 700;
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
    .actions { display: flex; gap: 8px; margin-top: 14px; flex-wrap: wrap; }
    .btn {
      min-height: 44px; padding: 0 16px; border-radius: 12px;
      border: 1px solid var(--line); background: var(--surface-2); color: var(--text);
      font-size: 14px; font-weight: 650; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      transition: transform var(--d1) var(--ease), background var(--d2) var(--ease), opacity var(--d2) var(--ease), border-color var(--d2) var(--ease);
      flex: 1 1 auto;
    }
    .btn:active { transform: scale(0.97); }
    .btn:disabled { opacity: 0.4; }
    .btn.primary { background: var(--brand); border-color: transparent; color: #fff; }
    @media (prefers-color-scheme: dark) { .btn.primary { color: #14101f; } }
    .btn.primary:active { background: color-mix(in srgb, var(--brand) 88%, #000); }
    .btn.ghost { background: transparent; }
    .btn.danger { background: transparent; border-color: color-mix(in srgb, var(--err) 30%, transparent); color: var(--err); }
    .btn.small { min-height: 36px; padding: 0 12px; font-size: 12.5px; border-radius: 10px; flex: 0 0 auto; }
    .btn svg { width: 16px; height: 16px; }
    .composer {
      margin-top: 10px; border-top: 1px solid var(--line); padding-top: 12px;
      animation: reveal var(--d3) var(--ease) both;
      scroll-margin-bottom: 120px;
    }
    .quick-row { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 6px; scrollbar-width: none; }
    .quick-row::-webkit-scrollbar { display: none; }
    .quick {
      flex: none; min-height: 34px; padding: 0 11px; border-radius: 999px;
      border: 1px solid var(--line); background: var(--bg); color: var(--sub);
      font-size: 11.5px; font-weight: 600; white-space: nowrap;
    }
    .quick:active { background: var(--surface-2); }
    textarea {
      width: 100%; min-height: 76px; resize: vertical; margin-top: 6px;
      border: 1px solid var(--line-strong); border-radius: 12px;
      background: var(--bg); color: var(--text); padding: 11px 12px;
      font-size: 15px; line-height: 1.45; outline: none;
      transition: border-color var(--d2) var(--ease), box-shadow var(--d2) var(--ease);
    }
    textarea:focus { border-color: var(--brand); box-shadow: 0 0 0 3px var(--brand-soft); }
    .composer-actions { display: flex; gap: 8px; margin-top: 8px; }
    .composer-actions .btn { flex: 1; }
    details.source { margin-top: 12px; }
    details.source summary { list-style: none; display: flex; align-items: center; gap: 6px; min-height: 36px; color: var(--sub); font-size: 12px; font-weight: 600; }
    details.source summary::-webkit-details-marker { display: none; }
    pre {
      margin: 6px 0 0; padding: 12px; border-radius: 12px; background: #0d0d12; color: #d8d8e0;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; line-height: 1.55;
      overflow: auto; max-height: 320px; white-space: pre-wrap; word-break: break-word;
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
      box-shadow: var(--shadow); animation: rise var(--d4) var(--ease) both;
    }
    .hero-icon { width: 48px; height: 48px; border-radius: 16px; display: grid; place-items: center; background: var(--brand); color: #fff; margin-bottom: 14px; }
    @media (prefers-color-scheme: dark) { .hero-icon { color: #14101f; } }
    .hero-icon svg { width: 26px; height: 26px; }
    .hero h2 { margin: 0; font-size: 22px; line-height: 1.25; letter-spacing: -0.03em; }
    .hero > p { margin: 8px 0 0; font-size: 13.5px; color: var(--sub); }
    .bullets { margin: 14px 0 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 9px; }
    .bullets li { display: flex; gap: 9px; font-size: 13px; }
    .bullets .tick { width: 18px; height: 18px; flex: none; border-radius: 50%; display: grid; place-items: center; background: var(--ok-soft); color: var(--ok); margin-top: 1px; }
    .bullets .tick svg { width: 11px; height: 11px; }
    .hero .btn { width: 100%; margin-top: 18px; }
    .fine { margin: 12px 0 0; font-size: 11px; line-height: 1.55; color: var(--tertiary); }
    .row {
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
      min-height: 50px; padding: 10px 0; border-bottom: 1px solid var(--line);
    }
    .row:last-child { border-bottom: 0; }
    .row-details > summary { list-style: none; cursor: pointer; }
    .row-details > summary::-webkit-details-marker { display: none; }
    .row-details[open] > summary { border-bottom: 0; }
    .skill-pre { margin: 0; padding: 10px 12px; border-radius: var(--r-md); background: var(--bg); color: var(--sub); font-size: 11.5px; line-height: 1.6; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
    .row-main { min-width: 0; }
    .row-label { font-size: 13px; font-weight: 600; }
    .row-sub { margin-top: 2px; font-size: 11.5px; color: var(--sub); overflow-wrap: anywhere; }
    .row-end { flex: none; display: flex; align-items: center; gap: 8px; }
    .sw {
      position: relative; width: 48px; height: 28px; border: 0; border-radius: 999px;
      background: var(--surface-3); transition: background var(--d2) var(--ease);
    }
    .sw::after {
      content: ""; position: absolute; top: 3px; left: 3px; width: 22px; height: 22px; border-radius: 50%;
      background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,0.25);
      transition: transform var(--d2) var(--ease-spring);
    }
    .sw[aria-checked="true"] { background: var(--brand); }
    .sw[aria-checked="true"]::after { transform: translateX(20px); }
    .ledger-item { display: flex; align-items: flex-start; gap: 10px; padding: 12px 0; border-bottom: 1px solid var(--line); }
    .ledger-item:last-child { border-bottom: 0; }
    .ledger-main { flex: 1; min-width: 0; }
    .ledger-title { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .ledger-target { font-size: 13px; font-weight: 650; overflow-wrap: anywhere; }
    .ledger-desc { margin-top: 3px; font-size: 11.5px; color: var(--sub); overflow-wrap: anywhere; }
    .ledger-time { font-size: 10.5px; color: var(--tertiary); white-space: nowrap; }
    .skeleton { height: 92px; border-radius: var(--r-lg); background: linear-gradient(100deg, var(--surface-2) 20%, var(--surface) 40%, var(--surface-2) 60%); background-size: 220% 100%; animation: shimmer 1.2s linear infinite; margin-bottom: 10px; }
    .toast {
      position: fixed; left: 14px; right: 14px; bottom: calc(78px + env(safe-area-inset-bottom, 0px)); z-index: 80;
      max-width: 532px; margin: 0 auto; padding: 11px 12px 11px 14px;
      border-radius: 14px; border: 1px solid var(--line); background: var(--surface); box-shadow: var(--shadow-lift);
      display: flex; align-items: center; gap: 10px; font-size: 12.5px; font-weight: 600;
      animation: toast-in var(--d3) var(--ease-spring) both;
    }
    .toast.err { border-color: color-mix(in srgb, var(--err) 35%, transparent); }
    .toast .msg { flex: 1; min-width: 0; }
    .toast .act { flex: none; border: 0; background: var(--brand-soft); color: var(--brand); border-radius: 9px; min-height: 34px; padding: 0 10px; font-size: 12px; font-weight: 700; }
    .backdrop {
      position: fixed; inset: 0; z-index: 90; background: rgba(0, 0, 0, 0.35);
      backdrop-filter: blur(2px); animation: fade var(--d2) var(--ease) both;
    }
    .sheet {
      position: fixed; left: 0; right: 0; bottom: 0; z-index: 91;
      max-width: 560px; margin: 0 auto; padding: 18px 18px calc(18px + env(safe-area-inset-bottom, 0px));
      background: var(--surface); border-radius: 22px 22px 0 0; border: 1px solid var(--line);
      box-shadow: var(--shadow-lift); animation: sheet-in var(--d3) var(--ease) both;
    }
    .sheet h3 { margin: 0; font-size: 17px; font-weight: 700; letter-spacing: -0.01em; }
    .sheet p { margin: 6px 0 0; font-size: 12.5px; color: var(--sub); }
    .sheet .actions { margin-top: 16px; }
    .nav {
      position: fixed; left: 0; right: 0; bottom: 0; z-index: 30;
      padding: 6px 10px calc(6px + env(safe-area-inset-bottom, 0px));
      background: var(--bg);
      border-top: 1px solid var(--line);
    }
    .nav-inner { max-width: 560px; margin: 0 auto; display: grid; grid-template-columns: repeat(4, 1fr); gap: 2px; }
    .nav-btn {
      position: relative;
      min-height: 50px; border: 0; border-radius: 13px; background: transparent; color: var(--sub);
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px;
      font-size: 10.5px; font-weight: 650; transition: color var(--d2) var(--ease), background var(--d2) var(--ease), transform var(--d1) var(--ease);
    }
    .nav-btn svg { width: 20px; height: 20px; }
    .nav-btn[aria-current="page"] { color: var(--brand); background: var(--brand-soft); }
    .nav-btn:active { transform: scale(0.96); }
    .nav-count {
      position: absolute; top: 4px; right: calc(50% - 26px);
      min-width: 16px; height: 16px; padding: 0 4px; border-radius: 999px;
      background: var(--brand); color: #fff; font-size: 9.5px; line-height: 16px;
      text-align: center; font-weight: 700;
    }
    @media (prefers-color-scheme: dark) { .nav-count { color: #14101f; } }
    .sr { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
    @keyframes rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
    @keyframes fade { from { opacity: 0; } to { opacity: 1; } }
    @keyframes reveal { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: translateY(0); } }
    @keyframes toast-in { from { opacity: 0; transform: translateY(10px) scale(0.98); } to { opacity: 1; transform: translateY(0) scale(1); } }
    @keyframes sheet-in { from { transform: translateY(100%); } to { transform: translateY(0); } }
    @keyframes shimmer { from { background-position: 200% 0; } to { background-position: -20% 0; } }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation-duration: 0.01ms !important; animation-delay: 0ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; }
    }
    @media (max-width: 380px) {
      .outcomes { grid-template-columns: 1fr; }
      .actions .btn { flex: 1 1 100%; }
    }
  </style>
</head>
<body>
  <div id="app"><div class="wrap"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div></div>
  <div id="overlay"></div>
  <script>
    (function () {
      var API = "/dsh-evolution/api";
      var token = new URL(window.location.href).searchParams.get("token") || "";
      // 测试/预渲染环境没有 DOM：只暴露 API 调用器，便于验证 token 转发。
      if (typeof document === "undefined") {
        this.callApi = call;
        return;
      }
      var state = {
        data: null, tab: "drafts", busy: null, toast: null, toastTimer: null,
        comments: {}, openComposer: {}, openDetails: {}, confirm: null, plan: null, error: null, loading: true, fingerprint: ""
      };
      var app = document.getElementById("app");
      var overlay = document.getElementById("overlay");

      function icon(name, extraClass) {
        var paths = {
          refresh: '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>',
          check: '<path d="M20 6 9 17l-5-5"/>',
          x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
          undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>',
          play: '<path d="M6 4l14 8-14 8V4z"/>',
          spark: '<path d="M12 3v4"/><path d="M12 17v4"/><path d="M3 12h4"/><path d="M17 12h4"/><path d="m5.6 5.6 2.8 2.8"/><path d="m15.6 15.6 2.8 2.8"/><path d="m18.4 5.6-2.8 2.8"/><path d="m8.4 15.6-2.8 2.8"/>',
          clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>',
          layers: '<path d="m12 2 9 5-9 5-9-5 9-5z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
          book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
          gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
          pin: '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
          chevron: '<path d="m9 18 6-6-6-6"/>',
          alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/>'
        };
        return '<svg class="ico' + (extraClass ? ' ' + extraClass : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (paths[name] || paths.spark) + '</svg>';
      }

      function scrollBehavior() {
        return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
      }

      function esc(value) {
        return String(value == null ? "" : value)
          .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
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

      function showToast(message, tone, action) {
        if (state.toastTimer) clearTimeout(state.toastTimer);
        state.toast = { message: message, tone: tone || "ok", action: action || null };
        renderOverlay();
        state.toastTimer = setTimeout(function () {
          state.toast = null;
          state.toastTimer = null;
          renderOverlay();
        }, action ? 5200 : 3200);
      }

      function act(key, fn, message, actionOf) {
        state.busy = key;
        render();
        return fn().then(function (result) {
          showToast(typeof message === "function" ? message(result) : message, "ok", actionOf ? actionOf(result) : null);
          return load(true);
        }).catch(function (error) {
          showToast("失败：" + error.message, "err");
        }).then(function () {
          state.busy = null;
          render();
        });
      }

      function load(force) {
        return call("/status").then(function (data) {
          state.data = data;
          state.error = null;
          if ((data.drafts || []).length) {
            return call("/tidy", { method: "POST", body: JSON.stringify({ dryRun: true }) })
              .then(function (result) { state.plan = result.plan || null; })
              .catch(function () { state.plan = null; });
          }
          state.plan = null;
        }).catch(function (error) {
          state.error = error.message;
        }).then(function () {
          state.loading = false;
          var fingerprint = JSON.stringify({ data: state.data, plan: state.plan });
          if (force || fingerprint !== state.fingerprint) {
            state.fingerprint = fingerprint;
            render();
          } else {
            renderOverlay();
          }
        });
      }

      function draftCard(draft, delay, previewOnly) {
        var b = draft.briefing || {};
        var steps = Array.isArray(b.stepsZh) && b.stepsZh.length ? b.stepsZh : (Array.isArray(b.keyRules) ? b.keyRules : []);
        var pitfalls = Array.isArray(b.pitfallsZh) ? b.pitfallsZh : [];
        var composerOpen = !!state.openComposer[draft.name];
        var comment = state.comments[draft.name] || "";
        var busy = state.busy === "d:" + draft.name;
        var html = '<article class="card" style="--delay:' + (delay || 0) + 'ms" data-draft="' + esc(draft.name) + '">';
        html += '<div class="draft-top"><span class="badge ' + (draft.isPatch ? "warn" : "brand") + '">' + (draft.isPatch ? "升级补丁" : "新技能") + '</span><span class="draft-name">' + esc(draft.name) + '</span></div>';
        html += '<h2 class="draft-title">' + esc(b.titleZh || draft.name) + '</h2>';
        html += '<p class="draft-summary">' + esc(b.whatItIs || draft.description || "（无摘要）") + '</p>';
        if (b.triggerZh) html += '<div class="trigger"><b>什么时候用</b> · ' + esc(b.triggerZh) + '</div>';
        if (steps.length) {
          html += '<ol class="steps">' + steps.slice(0, 5).map(function (step) {
            return '<li>' + esc(String(step).replace(/^\\d+\\.\\s*/, "")) + '</li>';
          }).join("") + '</ol>';
        }
        if (pitfalls.length) {
          html += '<ul class="pitfalls">' + pitfalls.slice(0, 4).map(function (pitfall) {
            return '<li>' + esc(pitfall) + '</li>';
          }).join("") + '</ul>';
        }
        html += '<div class="outcomes">';
        html += '<div class="outcome ok"><b>采纳后</b><p>' + esc(b.ifApprove || "写入正式技能库并立即生效，可在账本回滚。") + '</p></div>';
        html += '<div class="outcome err"><b>驳回后</b><p>' + esc(b.ifReject || "草稿移入归档，正式技能库保持 0 改动，可撤销。") + '</p></div>';
        html += '</div>';
        if (!previewOnly) {
          html += '<div class="actions">';
          html += '<button class="btn primary" data-action="promote" data-name="' + esc(draft.name) + '"' + (draft.isPatch ? ' data-patch="1"' : '') + (busy ? " disabled" : "") + '>' + icon("check") + (busy ? "入库中…" : draft.isPatch ? "替换正文" : "采纳") + '</button>';
          html += '<button class="btn ghost" data-action="composer" data-name="' + esc(draft.name) + '">' + (composerOpen ? "收起批示" : "补充批示") + '</button>';
          html += '<button class="btn danger" data-action="discard" data-name="' + esc(draft.name) + '"' + (busy ? " disabled" : "") + '>' + icon("x") + '驳回</button>';
          html += '</div>';
          if (composerOpen) {
            html += '<div class="composer"><div class="quick-row">';
            var quicks = [
              "补充要求：修改任何文件或配置前必须先创建备份",
              "补充要求：先只读确认根因证据再修改",
              "精简描述，只保留最核心的可执行命令与判断条件"
            ];
            html += quicks.map(function (text) {
              return '<button class="quick" data-action="quick" data-name="' + esc(draft.name) + '" data-text="' + esc(text) + '">+ ' + esc(text.slice(0, 12)) + '…</button>';
            }).join("");
            html += '</div><textarea data-comment="' + esc(draft.name) + '" placeholder="可选：写下你想补充或调整的地方">' + esc(comment) + '</textarea>';
            html += '<div class="composer-actions">';
            html += '<button class="btn ghost" data-action="refine" data-name="' + esc(draft.name) + '" data-needs-comment="1"' + (!comment.trim() || busy ? " disabled" : "") + '>按批示改草稿</button>';
            html += '<button class="btn primary" data-action="promote-comment" data-name="' + esc(draft.name) + '" data-needs-comment="1"' + (draft.isPatch ? ' data-patch="1"' : '') + (!comment.trim() || busy ? " disabled" : "") + '>采纳并融合</button>';
            html += '</div></div>';
          }
        }
        var sourceKey = "source:" + draft.name;
        html += '<details class="source"' + (state.openDetails[sourceKey] ? " open" : "") + ' data-key="' + esc(sourceKey) + '"><summary>' + icon("chevron", "chevron") + '查看 SKILL.md 源码</summary><pre>' + esc(draft.body || "") + '</pre></details>';
        html += '</article>';
        return html;
      }

      function groupCard(group, delay) {
        var names = group.members || [];
        var html = '<section class="group" style="--delay:' + (delay || 0) + 'ms">';
        html += '<div class="group-head"><span class="group-title">' + esc(group.theme) + '</span><span class="badge brand">' + names.length + ' 份同类</span></div>';
        html += '<p class="group-reason">' + esc(group.reason || "建议一起收下，也可以逐份看。") + '</p>';
        html += '<div class="group-members">';
        html += names.map(function (name) {
          var draft = (state.data.drafts || []).filter(function (item) { return item.name === name; })[0];
          if (!draft) return "";
          var b = draft.briefing || {};
          var memberKey = "member:" + name;
          return '<details class="member"' + (state.openDetails[memberKey] ? " open" : "") + ' data-key="' + esc(memberKey) + '"><summary><div class="member-main"><div class="member-name">' + esc(b.titleZh || name) + '</div><div class="member-desc">' + esc(b.whatItIs || draft.description || name) + '</div></div><button class="btn small primary" data-action="promote" data-name="' + esc(name) + '"' + (draft.isPatch ? ' data-patch="1"' : '') + '>' + (draft.isPatch ? "替换正文" : "采纳") + '</button>' + icon("chevron", "chevron") + '</summary><div class="member-body">' + draftCard(draft, 0).replace(/^<article[^>]*>/, "").replace(/<\\/article>$/, "") + '</div></details>';
        }).join("");
        html += '</div>';
        html += '<div class="actions"><button class="btn primary" data-action="group-promote" data-names="' + esc(names.join(",")) + '">' + icon("check") + '全部采纳 · ' + names.length + ' 份</button></div>';
        html += '</section>';
        return html;
      }

      function renderDrafts(data) {
        var drafts = data.drafts || [];
        if (!drafts.length) {
          return '<section class="card empty"><div class="empty-icon">' + icon("check") + '</div><h2>没有待审草稿</h2><p>下一回合结束后会自动复盘。也可以现在手动跑一次。</p><button class="btn primary" data-action="review">' + icon("play") + (state.busy === "review" ? "正在复盘…" : "立即复盘当前会话") + '</button></section>';
        }
        var html = "";
        var plan = state.plan;
        var used = {};
        var junk = [];
        if (plan) {
          if ((plan.autoPromote || []).length) {
            html += '<section class="group"><div class="group-head"><span class="group-title">同名升级</span><span class="badge warn">' + plan.autoPromote.length + ' 份</span></div><p class="group-reason">这些草稿对应已有技能，可直接升级；旧版本会存入账本。</p><div class="group-members">';
            html += plan.autoPromote.map(function (item) {
              used[item.name] = true;
              var draft = (state.data.drafts || []).filter(function (entry) { return entry.name === item.name; })[0];
              if (!draft) return "";
              var memberKey = "member:" + item.name;
              return '<details class="member"' + (state.openDetails[memberKey] ? " open" : "") + ' data-key="' + esc(memberKey) + '"><summary><div class="member-main"><div class="member-name">' + esc(item.name) + '</div><div class="member-desc">' + esc(item.reason || "同名补丁") + '</div></div><button class="btn small primary" data-action="promote-anchor" data-name="' + esc(item.name) + '" data-anchor="' + esc(item.anchor || item.name) + '">升级</button>' + icon("chevron", "chevron") + '</summary><div class="member-body">' + draftCard(draft, 0, true).replace(/^<article[^>]*>/, "").replace(/<\\/article>$/, "") + '<div class="actions"><button class="btn danger" data-action="discard" data-name="' + esc(item.name) + '">驳回</button></div></div></details>';
            }).join("");
            html += '</div><div class="actions"><button class="btn primary" data-action="tidy-auto">' + icon("check") + '全部采纳升级</button></div></section>';
          }
          junk = (plan.corrupt || []).concat(plan.autoDrop || []);
          junk.forEach(function (item) { used[item.name] = true; });
          (plan.groups || []).forEach(function (group, index) {
            var names = (group.members || []).filter(function (name) { return !used[name]; });
            if (!names.length) return;
            if (names.length > 1) {
              names.forEach(function (name) { used[name] = true; });
              html += groupCard({ theme: group.theme, reason: group.reason, members: names }, 40 * (index + 1));
            }
          });
        }
        drafts.forEach(function (draft, index) {
          if (used[draft.name]) return;
          html += draftCard(draft, 40 * (index + 1));
        });
        if (junk.length) {
          html += '<section class="group"><div class="group-head"><span class="group-title">无效草稿</span><span class="badge">' + junk.length + ' 份</span></div><p class="group-reason">缺少正文或内容过短，移入归档区，不删除。</p><div class="group-members">';
          html += junk.map(function (item) {
            return '<div class="member"><div class="member-main" style="padding:10px 12px"><div class="member-name">' + esc(item.name) + '</div><div class="member-desc">' + esc(item.reason || "无效草稿") + '</div></div></div>';
          }).join("");
          html += '</div><div class="actions"><button class="btn ghost" data-action="tidy-cleanup">清理到归档</button></div></section>';
        }
        return html;
      }

      function renderSkills(data) {
        var skills = data.skills || [];
        if (!skills.length) return '<section class="card empty"><div class="empty-icon">' + icon("book") + '</div><h2>还没有正式技能</h2><p>采纳第一份草稿后，它会出现在这里。</p></section>';
        return '<section class="card">' + skills.map(function (skill) {
          var stateLabel = { active: "活跃", stale: "陈旧", archived: "归档" }[skill.state] || skill.state || "活跃";
          var key = "skill:" + skill.name;
          return '<details class="row-details"' + (state.openDetails[key] ? " open" : "") + ' data-key="' + esc(key) + '"><summary class="row"><div class="row-main"><div class="row-label">' + esc(skill.name) + '</div><div class="row-sub">' + esc(skill.description || "—") + '</div></div><div class="row-end"><span class="chip">' + esc(stateLabel) + ' · 用 ' + (skill.useCount || 0) + ' 次</span><button class="icon-btn" data-action="pin" data-name="' + esc(skill.name) + '" data-pinned="' + (skill.pinned ? "1" : "0") + '" aria-label="' + (skill.pinned ? "取消固定" : "固定") + '">' + icon("pin") + '</button></div></summary><div class="member-body"><pre class="skill-pre">' + esc(skill.body || "（无正文）") + '</pre></div></details>';
        }).join("") + '</section>';
      }

      function renderLedger(data) {
        var ledger = data.recentLedger || [];
        if (!ledger.length) return '<section class="card empty"><div class="empty-icon">' + icon("clock") + '</div><h2>账本还是空的</h2><p>每次采纳、回滚、归档都会在这里留下可回滚的记录。</p></section>';
        var labels = { create: "新建", promote: "入库", patch: "补丁", rollback: "回滚", discard: "驳回", restore_draft: "恢复草稿", draft_create: "新建草稿", draft_patch: "更新草稿", draft_refine: "草稿修订", draft_update: "更新草稿", draft_add_reference: "新增引用", curator_create: "维护新建", curator_patch: "维护补丁", curator_write_file: "维护写入", curator_archive: "维护归档", adopt: "纳管", pin: "固定", disown: "脱离", consolidate: "合并", tidy: "整理" };
        return '<section class="card">' + ledger.slice(0, 30).map(function (entry) {
          var canUndo = entry.action !== "rollback" && entry.action !== "restore_draft" && entry.action !== "discard" && entry.action.indexOf("draft_") !== 0 && entry.before && Array.isArray(entry.before.files);
          var canRestore = entry.action === "discard" && entry.extra && entry.extra.archivedPath;
          var title = entry.extra && entry.extra.name ? entry.extra.name : entry.target;
          return '<div class="ledger-item"><div class="ledger-main"><div class="ledger-title"><span class="chip">' + esc(labels[entry.action] || entry.action) + '</span><span class="ledger-target">' + esc(title) + '</span></div><div class="ledger-desc">' + esc(entry.userComment || entry.rationale || (entry.files + " 个文件")) + '</div></div><div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px"><span class="ledger-time">' + esc(new Date(entry.ts).toLocaleString("zh-CN", { hour12: false })) + '</span>' + (canUndo ? '<button class="btn small ghost" data-action="rollback" data-id="' + esc(entry.id) + '" data-target="' + esc(title) + '">回滚</button>' : "") + (canRestore ? '<button class="btn small ghost" data-action="restore" data-id="' + esc(entry.id) + '">恢复草稿</button>' : "") + '</div></div>';
        }).join("") + '</section>';
      }

      function renderInfo(data) {
        var config = data.config || {};
        var last = data.lastReview;
        var httpUrl = "http://" + (config.httpHost || "127.0.0.1") + ":" + (config.httpPort || 18890) + "/dsh-evolution/mobile";
        var html = '<section class="card"><div class="row"><div class="row-main"><div class="row-label">后台复盘</div><div class="row-sub">回合结束后自动提取经验</div></div><div class="row-end"><button class="sw" role="switch" aria-checked="' + (config.enabled ? "true" : "false") + '" data-action="toggle-enabled" aria-label="后台复盘"></button></div></div>';
        html += '<div class="row"><div class="row-main"><div class="row-label">落盘模式</div><div class="row-sub">' + (config.mode === "apply" ? "直接落盘：通过闸门后立即生效" : "草稿审阅：先等你决定") + '</div></div><div class="row-end"><button class="btn small ghost" data-action="set-mode" data-mode="' + (config.mode === "apply" ? "draft" : "apply") + '">切换为' + (config.mode === "apply" ? "草稿审阅" : "直接落盘") + '</button></div></div>';
        html += '<div class="row"><div class="row-main"><div class="row-label">立即复盘</div><div class="row-sub">不等下一回合，现在提取一次</div></div><div class="row-end"><button class="btn small primary" data-action="review">' + (state.busy === "review" ? "正在复盘…" : "立即复盘") + '</button></div></div>';
        html += '<div class="row"><div class="row-main"><div class="row-label">节流</div><div class="row-sub">每 ' + (config.minTurnsBetween || 1) + ' 回合 / ' + (config.minMinutesBetween || 2) + ' 分钟最多一次</div></div></div>';
        html += '<div class="row"><div class="row-main"><div class="row-label">最近复盘</div><div class="row-sub">' + esc(last && last.ts ? new Date(last.ts).toLocaleString("zh-CN", { hour12: false }) + " · " + (last.status || "") : "还没有运行") + '</div></div></div>';
        html += '<div class="row"><div class="row-main"><div class="row-label">手机访问</div><div class="row-sub">' + esc(httpUrl) + (config.httpTokenSet ? "（需要访问令牌）" : "") + '</div></div></div>';
        html += '<div class="row"><div class="row-main"><div class="row-label">技能目录</div><div class="row-sub">' + esc(config.skillsRoot || "~/.dsh/skills") + '</div></div></div>';
        html += '</section>';
        html += '<section class="card"><div class="row"><div class="row-main"><div class="row-label">装到主屏幕</div><div class="row-sub">Safari 分享 → 添加到主屏幕；Android Chrome 菜单 → 安装应用。安装后全屏打开，不经过浏览器地址栏。</div></div></div></section>';
        return html;
      }

      function renderOnboarding() {
        return '<section class="hero"><div class="hero-icon">' + icon("spark") + '</div><h2>把每次踩坑，<br/>变成下一次的本能</h2><p>回合结束后，DSH 进化会只读复盘这次会话，把可复用的流程整理成技能草稿。你只需要决定收不收。</p><ul class="bullets"><li><span class="tick">' + icon("check") + '</span><span>只读复盘，不改正式技能库</span></li><li><span class="tick">' + icon("check") + '</span><span>先草稿，后入库；采纳才生效</span></li><li><span class="tick">' + icon("check") + '</span><span>每次写入都有账本，可单条回滚</span></li></ul><button class="btn primary" data-action="enable">' + icon("play") + (state.busy === "enable" ? "正在开启…" : "开启 DSH 进化") + '</button><p class="fine">开启后会把最近 ' + (state.data.config.maxMessages || 24) + ' 条消息（最多 ' + (state.data.config.maxChars || 24000) + ' 字符）发给当前会话模型做复盘。默认只写 ~/.dsh/skills/.staging，确认后才进正式库。</p></section>';
      }

      function render() {
        var data = state.data;
        if (!data) {
          if (state.error) {
            app.innerHTML = '<div class="wrap"><section class="card empty"><div class="empty-icon">' + icon("alert") + '</div><h2>连接失败</h2><p>' + esc(state.error) + '</p><button class="btn primary" data-action="retry">重试</button></section></div>';
          }
          return;
        }
        var config = data.config || {};
        var stats = data.stats || {};
        var enabled = !!config.enabled;
        var hasData = (data.drafts || []).length > 0 || (data.skills || []).length > 0 || (stats.ledger || 0) > 0;
        var showApp = enabled || hasData;
        var tabs = [
          { id: "drafts", label: "待审", icon: "check", count: stats.drafts || 0 },
          { id: "skills", label: "技能", icon: "book", count: stats.skills || 0 },
          { id: "ledger", label: "账本", icon: "clock", count: stats.ledger || 0 },
          { id: "info", label: "参数", icon: "gear", count: null }
        ];
        var html = '<div class="wrap">';
        html += '<header class="head"><div class="logo">' + icon("spark") + '</div><div class="head-main"><h1 class="head-title">DSH 进化</h1><div class="head-sub">' + (enabled ? (config.mode === "apply" ? "回合结束自动复盘 · 直接落盘" : "回合结束自动复盘 · 只产草稿") : "还没开启") + '</div></div><div class="head-actions"><span class="chip ' + (enabled ? "ok" : "") + '"><span class="dot"></span>' + (enabled ? "运行中" : "已停用") + '</span>' + (enabled ? '<button class="icon-btn" data-action="review" aria-label="立即复盘">' + icon("play") + '</button>' : '') + '<button class="icon-btn" data-action="refresh" aria-label="刷新">' + icon("refresh") + '</button></div></header>';
        if (!showApp) {
          html += renderOnboarding();
          html += '<p class="fine" style="text-align:center;margin-top:16px">开启后可随时在「参数」里关闭；关闭不会删除已生成的草稿。</p>';
        } else {
          if (state.tab === "drafts") html += renderDrafts(data);
          else if (state.tab === "skills") html += renderSkills(data);
          else if (state.tab === "ledger") html += renderLedger(data);
          else html += renderInfo(data);
        }
        html += '</div>';
        if (showApp) {
          html += '<nav class="nav" aria-label="主导航"><div class="nav-inner">' + tabs.map(function (tab) {
            return '<button class="nav-btn" data-action="tab" data-tab="' + tab.id + '"' + (state.tab === tab.id ? ' aria-current="page"' : "") + '>' + icon(tab.icon) + '<span>' + esc(tab.label) + '</span>' + (tab.count ? '<span class="nav-count">' + tab.count + '</span>' : "") + '</button>';
          }).join("") + '</div></nav>';
        }
        app.innerHTML = html;
        renderOverlay();
        var link = document.getElementById("manifest-link");
        if (link) link.href = "/dsh-evolution/manifest.webmanifest" + (token ? "?token=" + encodeURIComponent(token) : "");
        document.title = enabled ? "DSH 进化" : "DSH 进化 · 未开启";
      }

      function renderOverlay() {
        if (!overlay) return;
        var html = "";
        if (state.toast) {
          html += '<div class="toast ' + (state.toast.tone === "err" ? "err" : "") + '" role="status"><span class="msg">' + esc(state.toast.message) + '</span>' + (state.toast.action ? '<button class="act" data-action="toast-action">' + esc(state.toast.action.label) + '</button>' : "") + '</div>';
        }
        if (state.confirm) {
          var copy = {
            discard: { title: "驳回这份草稿？", body: "草稿会移入归档区，不会删除；正式技能库保持 0 改动。", confirm: "驳回并归档", danger: true },
            replace: { title: "替换同名技能正文？", body: "该技能不是由 AI 创建。替换后旧版本会写入账本，可回滚。", confirm: "替换正文", danger: true },
            rollback: { title: "回滚这次变更？", body: "会先把当前状态安全捕获，再恢复到变更前；捕获失败会拒绝执行。", confirm: "确认回滚", danger: true },
            cleanup: { title: "清理无效草稿？", body: "缺少正文或内容过短的草稿会移入 .archive，不删除。", confirm: "清理到归档", danger: false },
            mode: { title: "切换为直接落盘？", body: "之后通过四道闸门的技能会立即进入正式库，不再等你审阅。仍可在账本回滚。", confirm: "切换为直接落盘", danger: true }
          }[state.confirm.kind] || { title: "确认操作？", body: "", confirm: "确认", danger: false };
          html += '<div class="backdrop" data-action="close-sheet"></div><div class="sheet" role="dialog" aria-modal="true" aria-label="' + esc(copy.title) + '"><h3>' + esc(copy.title) + '</h3><p>' + esc(copy.body) + '</p><div class="actions"><button class="btn ghost" data-action="close-sheet">取消</button><button class="btn ' + (copy.danger ? "danger" : "primary") + '" data-action="confirm">' + esc(copy.confirm) + '</button></div></div>';
        }
        overlay.innerHTML = html;
      }

      function ask(kind, payload) {
        state.confirm = Object.assign({ kind: kind }, payload || {});
        renderOverlay();
      }

      function closeSheet() {
        state.confirm = null;
        renderOverlay();
      }

      function confirmAction() {
        var pending = state.confirm;
        if (!pending) return;
        state.confirm = null;
        if (pending.kind === "discard") {
          act("d:" + pending.name, function () {
            return call("/discard", { method: "POST", body: JSON.stringify({ name: pending.name, comment: pending.comment || "" }) });
          }, "已驳回并归档「" + pending.name + "」", function (result) {
            return result.entryId ? { label: "撤销", type: "restore", id: result.entryId } : null;
          });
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
          }, "已替换「" + pending.name + "」正文", function () { return { label: "查看账本", type: "tab", tab: "ledger" }; });
          return;
        }
        if (pending.kind === "rollback") {
          act("r:" + pending.id, function () {
            return call("/rollback", { method: "POST", body: JSON.stringify({ id: pending.id }) });
          }, "已回滚「" + pending.target + "」");
          return;
        }
        if (pending.kind === "cleanup") {
          act("tidy-cleanup", function () {
            return call("/tidy", { method: "POST", body: JSON.stringify({ dryRun: false, only: "cleanup" }) });
          }, "已把无效草稿移入归档");
          return;
        }
        if (pending.kind === "mode") {
          act("config", function () {
            return call("/config", { method: "POST", body: JSON.stringify({ mode: "apply" }) });
          }, "已切换为直接落盘");
        }
      }

      function runToastAction() {
        var toast = state.toast;
        if (!toast || !toast.action) return;
        var action = toast.action;
        state.toast = null;
        if (action.type === "restore") {
          act("restore", function () {
            return call("/restore-draft", { method: "POST", body: JSON.stringify({ id: action.id }) });
          }, "已恢复草稿");
          return;
        }
        if (action.type === "pin") {
          act("pin", function () {
            return call("/pin", { method: "POST", body: JSON.stringify({ name: action.name, pinned: action.pinned }) });
          }, action.pinned ? "已固定" : "已取消固定");
          return;
        }
        if (action.type === "config") {
          act("config", function () {
            return call("/config", { method: "POST", body: JSON.stringify(action.config) });
          }, "已撤销");
          return;
        }
        if (action.type === "tab") {
          state.tab = action.tab || "ledger";
          render();
          window.scrollTo({ top: 0, behavior: scrollBehavior() });
          return;
        }
        render();
      }

      document.addEventListener("click", function (event) {
        var element = event.target.closest("[data-action]");
        if (!element) return;
        // 成员行里的按钮不要顺带展开/收起 <details>
        if (element.closest("summary") && element.tagName === "BUTTON") event.preventDefault();
        var action = element.getAttribute("data-action");
        if (state.busy && ["tab", "toast-action", "close-sheet", "refresh", "retry"].indexOf(action) < 0) return;
        var name = element.getAttribute("data-name") || "";
        var id = element.getAttribute("data-id") || "";
        var target = element.getAttribute("data-target") || "";
        if (action === "tab") {
          state.tab = element.getAttribute("data-tab");
          render();
          window.scrollTo({ top: 0, behavior: scrollBehavior() });
          return;
        }
        if (action === "refresh" || action === "retry") { load(true); return; }
        if (action === "enable") {
          act("enable", function () { return call("/config", { method: "POST", body: JSON.stringify({ enabled: true }) }); }, "已开启 DSH 进化");
          return;
        }
        if (action === "toggle-enabled") {
          var enabled = (state.data.config || {}).enabled;
          act("config", function () { return call("/config", { method: "POST", body: JSON.stringify({ enabled: !enabled }) }); }, enabled ? "已暂停后台复盘" : "已开启后台复盘");
          return;
        }
        if (action === "set-mode") {
          var mode = element.getAttribute("data-mode");
          if (mode === "apply") ask("mode");
          else act("config", function () { return call("/config", { method: "POST", body: JSON.stringify({ mode: "draft" }) }); }, "已切换为草稿审阅");
          return;
        }
        if (action === "review") {
          act("review", function () { return call("/review", { method: "POST", body: JSON.stringify({}) }); }, function (result) {
            return result.result && result.result.target ? "复盘完成：已生成「" + result.result.target + "」" : "复盘完成：当前会话没有新技能信号";
          });
          return;
        }
        if (action === "composer") {
          state.openComposer[name] = !state.openComposer[name];
          render();
          setTimeout(function () {
            var box = document.querySelector('textarea[data-comment="' + name + '"]');
            if (box) { box.focus(); box.scrollIntoView({ block: "center", behavior: scrollBehavior() }); }
          }, 80);
          return;
        }
        if (action === "quick") {
          var text = element.getAttribute("data-text") || "";
          state.comments[name] = text;
          render();
          setTimeout(function () {
            var box = document.querySelector('textarea[data-comment="' + name + '"]');
            if (box) { box.focus(); box.setSelectionRange(text.length, text.length); box.scrollIntoView({ block: "center", behavior: scrollBehavior() }); }
          }, 60);
          return;
        }
        if (action === "promote") {
          if (element.getAttribute("data-patch") === "1") { ask("replace", { name: name }); return; }
          act("d:" + name, function () {
            return call("/promote", { method: "POST", body: JSON.stringify({ name: name }) });
          }, "已采纳「" + name + "」", function () { return { label: "查看账本", type: "tab" }; });
          return;
        }
        if (action === "promote-anchor") {
          var anchor = element.getAttribute("data-anchor") || "";
          act("d:" + name, function () {
            return call("/promote-anchor", { method: "POST", body: JSON.stringify({ name: name, anchor: anchor, comment: "移动端 Tidy 升级" }) });
          }, "已把「" + name + "」升级进「" + anchor + "」");
          return;
        }
        if (action === "promote-comment") {
          var comment = (state.comments[name] || "").trim();
          if (!comment) return;
          if (element.getAttribute("data-patch") === "1") { ask("replace", { name: name, comment: comment }); return; }
          act("d:" + name, function () {
            return call("/promote", { method: "POST", body: JSON.stringify({ name: name, comment: comment, evolveWithComment: true }) });
          }, "已按批示采纳「" + name + "」");
          return;
        }
        if (action === "refine") {
          var refineComment = (state.comments[name] || "").trim();
          if (!refineComment) return;
          act("d:" + name, function () {
            return call("/refine-draft", { method: "POST", body: JSON.stringify({ name: name, comment: refineComment }) });
          }, "AI 已按批示修订「" + name + "」");
          return;
        }
        if (action === "discard") { ask("discard", { name: name, comment: (state.comments[name] || "").trim() }); return; }
        if (action === "rollback") { ask("rollback", { id: id, target: target }); return; }
        if (action === "restore") {
          act("restore:" + id, function () {
            return call("/restore-draft", { method: "POST", body: JSON.stringify({ id: id }) });
          }, "已恢复草稿");
          return;
        }
        if (action === "group-promote") {
          var names = (element.getAttribute("data-names") || "").split(",").filter(Boolean);
          if (!names.length) return;
          act("group", function () {
            return call("/promote-batch", { method: "POST", body: JSON.stringify({ names: names, comment: "手机端：分组采纳" }) });
          }, function (result) {
            return result && result.errors && result.errors.length
              ? "已采纳 " + ((result.promoted || []).length) + " 份；" + result.errors.length + " 份未处理"
              : "已采纳本组 " + names.length + " 份草稿";
          });
          return;
        }
        if (action === "tidy-auto") {
          act("tidy-auto", function () {
            return call("/tidy", { method: "POST", body: JSON.stringify({ dryRun: false, only: "auto" }) });
          }, "已采纳同名升级");
          return;
        }
        if (action === "tidy-cleanup") { ask("cleanup"); return; }
        if (action === "pin") {
          var pinned = element.getAttribute("data-pinned") === "1";
          act("pin", function () {
            return call("/pin", { method: "POST", body: JSON.stringify({ name: name, pinned: !pinned }) });
          }, pinned ? "已取消固定「" + name + "」" : "已固定「" + name + "」", function () {
            return { label: "撤销", type: "pin", name: name, pinned: pinned };
          });
          return;
        }
        if (action === "close-sheet") { closeSheet(); return; }
        if (action === "confirm") { confirmAction(); return; }
        if (action === "toast-action") { runToastAction(); return; }
      });

      document.addEventListener("input", function (event) {
        var element = event.target.closest("[data-comment]");
        if (!element) return;
        var name = element.getAttribute("data-comment");
        state.comments[name] = element.value;
        var composer = element.closest(".composer");
        if (!composer) return;
        var hasText = element.value.trim().length > 0;
        composer.querySelectorAll("[data-needs-comment]").forEach(function (button) {
          button.disabled = !hasText;
        });
      });

      document.addEventListener("toggle", function (event) {
        var target = event.target;
        var key = target && target.getAttribute && target.getAttribute("data-key");
        if (key) state.openDetails[key] = !!target.open;
      }, true);

      window.addEventListener("scroll", function () {
        var head = document.querySelector(".head");
        if (head) head.classList.toggle("scrolled", window.scrollY > 4);
      }, { passive: true });

      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("/dsh-evolution/sw.js").catch(function () {});
      }

      function isTyping() {
        var el = document.activeElement;
        return !!el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.isContentEditable);
      }

      function canPoll() {
        return !document.hidden && !state.confirm && !state.busy && !isTyping();
      }

      load(true);
      setInterval(function () {
        if (canPoll()) load(false);
      }, 10000);
      document.addEventListener("visibilitychange", function () {
        if (canPoll()) load(false);
      });
    })();
  </script>
</body>
</html>`;
