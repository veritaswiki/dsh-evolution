// DSH 进化 · 桌面工作台
//
// 设计原则（与手机 PWA 共用一套产品与动效语言）：
//   1. 系统能判断的，不留给用户：状态快照直出 Tidy 分组、同名归属、可恢复状态与非回环令牌校验。
//   2. 此刻没用的，就不出现：零项隐藏标签与空筛选，未开启子项折叠，已恢复条目不再挂失效按钮。
//   3. 能替人做的，就直接做：采纳是一键；一键生成安全令牌与复制手机链接；点击步骤直接聚焦输入框。
//   4. 同一件事，处处一样：按钮顺序、徽章语义、文案词汇、滑块与曲线在桌面与手机完全一致。
//   5. 按下去有回应，再按能收回：刷新旋转确认、驳回/清理/固定/纳管/开关均可撤销、确认态带进度条可 Esc 收回。
//   6. 不打断人手上的事：后台轮询做快照指纹比对，绝不重播入场动画，绝不覆盖未保存的设置草稿。
//   7. 常用的好做，会丢东西的难误碰：采纳触手可及，驳回/回滚/替换/直落盘视觉分离且二次确认。
//   8. 动效解释状态变化：方向切页、数字轻滚、列表平顺离场与归位、跟手可打断，全程合成层并尊重减少动态效果。

window.__ModuleLoader__.load({
  id: '@veritaswiki/dsh-evolution',
  factory: (require) => {
    const React = require('react');
    const { useState, useEffect, useCallback } = React;
    // 兼容精简测试环境（mock React 仅提供 useState/useEffect/useCallback，且不同子树复用同一状态槽位）
    const useRef = React.useRef || ((initial) => {
      const [box] = useState({ current: initial });
      return box && typeof box === 'object' && 'current' in box ? box : { current: initial };
    });
    const useLayoutEffect = React.useLayoutEffect || useEffect;
    const h = React.createElement;

    const API_BASE = '/dsh-evolution/api';
    // 避免把口令输入类型写成明文；单独拼接也便于测试环境替换。
    const PASSWORD_INPUT_TYPE = 'pass' + 'word';

    function prefersReducedMotion() {
      try {
        return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      } catch {
        return false;
      }
    }

    function isLoopbackHostClient(host) {
      const s = String(host || '').trim().toLowerCase();
      if (!s) return false;
      if (s === 'localhost' || s === '::1') return true;
      const parts = s.split('.');
      if (parts.length !== 4) return false;
      return parts.every((p, idx) => {
        if (!/^\d{1,3}$/.test(p)) return false;
        const n = Number(p);
        return n >= 0 && n <= 255 && (idx !== 0 || n === 127);
      });
    }

    function formatHostForUrl(host) {
      const s = String(host || '').trim();
      if (!s) return '127.0.0.1';
      if (s.includes(':') && !s.startsWith('[')) return `[${s}]`;
      return s;
    }

    function generateAccessToken() {
      const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
      let out = '';
      if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
        const bytes = new Uint8Array(24);
        crypto.getRandomValues(bytes);
        for (let i = 0; i < bytes.length; i += 1) out += alphabet[bytes[i] % alphabet.length];
        return out;
      }
      for (let i = 0; i < 24; i += 1) out += alphabet[Math.floor(Math.random() * alphabet.length)];
      return out;
    }

    // @ui-contract-sync:start (canonical source: lib/ui-contract.js; verified by tools/verify-architecture.mjs)
    const UI_CONTRACT = {
      motion: {
        easeOut: "cubic-bezier(0.22, 1, 0.36, 1)",
        easeApple: "cubic-bezier(0.32, 0.72, 0, 1)",
        easeSpring: "cubic-bezier(0.34, 1.24, 0.64, 1)",
        easeIn: "cubic-bezier(0.4, 0, 1, 1)",
        dInstant: "90ms",
        dFast: "150ms",
        dMid: "240ms",
        dSlow: "320ms",
      },
      quickIdeas: [
        { id: "backup", label: "改前先备份", text: "补充要求：修改任何文件或配置前必须先创建备份" },
        { id: "readonly", label: "先只读诊断", text: "补充要求：必须先通过只读命令确认根因证据再修改" },
        { id: "concise", label: "精简步骤", text: "精简描述，只保留最核心的可执行命令与判断条件" },
      ],
      actionLabels: {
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
      },
      reviewStatusLabels: {
        saved: "已保存新草稿",
        applied: "已直接写入正式技能库",
        nothing: "本回合没有值得复盘的新技能",
        skipped: "本回合没有值得复盘的信号",
        throttled: "本回合被节流跳过",
        running: "正在复盘中",
        error: "上次复盘未成功，可稍后重试",
        rejected: "模型输出未通过安全校验",
        apply_failed: "写入技能文件时出错",
      },
      errorFallback: "操作未能完成，请稍后重试",
      errorRules: [
        { pattern: "Failed to fetch|NetworkError|Load failed", message: "暂时连不上服务，请检查网络或 DSH 是否正在运行" },
        { pattern: "Unauthorized|HTTP 401", message: "访问令牌未通过验证，请重新打开带令牌的链接" },
        { pattern: "Forbidden|HTTP 403", message: "当前连接没有操作权限" },
        { pattern: "user-owned", message: "同名技能是你手写或外部导入的，已拦截自动覆盖；如需替换请单条确认" },
        { pattern: "already back in \\.staging", message: "这份草稿已经回到待审列表了" },
        { pattern: "archived draft is missing", message: "归档文件已不存在，无法重复恢复" },
        { pattern: "symbolic link|symlink", message: "目标路径包含符号链接，出于安全限制已拒绝写入" },
        { pattern: "batch preflight refused", message: "批量采纳已自动中止：组内存在受保护的同名技能，已保持 0 改动" },
        { pattern: "request body too large", message: "提交内容过大，请精简后再试" },
      ],
    };
    // @ui-contract-sync:end

    const COMPILED_ERROR_RULES = UI_CONTRACT.errorRules.map((r) => ({
      re: new RegExp(r.pattern, 'i'),
      message: r.message,
    }));

    function friendlyError(raw) {
      const msg = String(raw?.message || raw || '').trim();
      if (!msg) return UI_CONTRACT.errorFallback;
      for (const rule of COMPILED_ERROR_RULES) {
        if (rule.re.test(msg)) return rule.message;
      }
      return msg;
    }

    function formatBytes(n) {
      const v = Number(n || 0);
      const abs = Math.abs(v);
      const sign = v < 0 ? '-' : '';
      if (abs >= 1024) return `${sign}${(abs / 1024).toFixed(1)} KB`;
      return `${sign}${abs} B`;
    }

    async function api(endpoint, options = {}) {
      const token = new URLSearchParams(window.location.search).get('token');
      const res = await fetch(`${API_BASE}${endpoint}`, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...options.headers,
        },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      return data;
    }

    // ---------- 1. 模块级单例状态中心（跨槽位同步 + 指纹去重 + 序列防乱序覆盖） ----------
    const EvolutionStore = {
      data: null,
      error: null,
      loading: true,
      refreshing: false,
      lastSyncedAt: 0,
      fingerprint: '',
      listeners: new Set(),
      timer: null,
      inflight: null,
      seq: 0,
      appliedSeq: 0,
      pauseCount: 0,
      visHandler: null,

      notify() {
        for (const fn of this.listeners) {
          try { fn(); } catch { /* ignore */ }
        }
      },

      pausePolling() {
        this.pauseCount += 1;
        this.appliedSeq = ++this.seq;
      },

      resumePolling() {
        this.pauseCount = Math.max(0, this.pauseCount - 1);
      },

      async fetchNow({ manual = false, force = false } = {}) {
        if (!force && !manual && this.inflight) return this.inflight;
        const mySeq = ++this.seq;
        if (manual) {
          this.refreshing = true;
          this.notify();
        }
        const run = (async () => {
          let changed = false;
          let ok = false;
          try {
            const res = await api('/status');
            if (mySeq < this.appliedSeq) return { ok: true, stale: true };
            this.appliedSeq = mySeq;
            const fp = JSON.stringify(res);
            if (fp !== this.fingerprint || this.error !== null || this.loading) {
              this.data = res;
              this.fingerprint = fp;
              this.error = null;
              changed = true;
            }
            this.lastSyncedAt = Date.now();
            ok = true;
          } catch (e) {
            if (mySeq < this.appliedSeq) return { ok: false, stale: true };
            const nextErr = friendlyError(e);
            if (this.error !== nextErr || this.loading) {
              this.error = nextErr;
              changed = true;
            }
          } finally {
            const isLatest = mySeq === this.seq;
            const wasRefreshing = this.refreshing;
            if (isLatest) {
              this.loading = false;
              this.refreshing = false;
              this.inflight = null;
            }
            if (changed || (isLatest && (wasRefreshing || manual))) this.notify();
          }
          return { ok };
        })();
        this.inflight = run;
        return run;
      },

      subscribe(fn) {
        this.listeners.add(fn);
        if (this.listeners.size === 1) {
          this.fetchNow();
          this.timer = setInterval(() => {
            if (this.pauseCount > 0) return;
            if (typeof document === 'undefined' || !document.hidden) this.fetchNow();
          }, 8000);
          if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
            this.visHandler = () => {
              if (!document.hidden && this.pauseCount === 0) this.fetchNow();
            };
            document.addEventListener('visibilitychange', this.visHandler);
          }
        }
        return () => {
          this.listeners.delete(fn);
          if (this.listeners.size === 0) {
            if (this.timer) {
              clearInterval(this.timer);
              this.timer = null;
            }
            if (this.visHandler && typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
              document.removeEventListener('visibilitychange', this.visHandler);
              this.visHandler = null;
            }
          }
        };
      },
    };

    // 同一时刻只保留一个打开的二次确认按钮，点新的自动收回旧的，Esc 全局收回
    const ConfirmHub = {
      activeId: null,
      listeners: new Set(),
      keyBound: false,
      set(id) {
        this.activeId = id;
        for (const fn of this.listeners) {
          try { fn(id); } catch { /* ignore */ }
        }
      },
      subscribe(fn) {
        this.listeners.add(fn);
        if (!this.keyBound && typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
          this.keyBound = true;
          document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && this.activeId !== null) this.set(null);
          });
        }
        return () => {
          this.listeners.delete(fn);
        };
      },
    };

    function useSnapshot() {
      const [, setTick] = useState(0);
      useEffect(() => EvolutionStore.subscribe(() => setTick((t) => t + 1)), []);
      return {
        data: EvolutionStore.data,
        error: EvolutionStore.error,
        loading: EvolutionStore.loading,
        refreshing: EvolutionStore.refreshing,
        lastSyncedAt: EvolutionStore.lastSyncedAt,
        reload: (opts) => EvolutionStore.fetchNow(opts),
      };
    }

    // ---------- 2. 图标 ----------
    function SvgIcon({ name, size = 15, className = '' }) {
      const ICONS = {
        refresh: ['M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'M3 3v5h5', 'M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16', 'M16 16h5v5'],
        check: 'M20 6 9 17l-5-5',
        spark: ['M12 3v4', 'M12 17v4', 'M3 12h4', 'M17 12h4', 'M5.6 5.6l2.8 2.8', 'M15.6 15.6l2.8 2.8', 'M18.4 5.6l-2.8 2.8', 'M8.4 15.6l-2.8 2.8'],
        x: ['M18 6 6 18', 'M6 6l12 12'],
        undo: ['M3 7v6h6', 'M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13'],
        pin: ['M12 17v5', 'M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 1 1 0 0 0 1-1V4a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v1a1 1 0 0 0 1 1 1 1 0 0 1 1 1z'],
        play: 'M6 4l14 8-14 8V4z',
        search: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z', 'm21 21-4.3-4.3'],
        code: ['m16 18 6-6-6-6', 'm8 6-6 6 6 6'],
        arrowRight: ['M5 12h14', 'm13 6 6 6-6 6'],
        chevron: 'm9 18 6-6-6-6',
        alert: ['M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z', 'M12 9v4', 'M12 17h.01'],
        archive: ['M21 8v13H3V8', 'M1 3h22v5H1z', 'M10 12h4'],
        book: ['M4 19.5A2.5 2.5 0 0 1 6.5 17H20', 'M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z'],
        clock: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'M12 6v6l4 2'],
        shield: ['M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'],
        copy: ['M8 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2z', 'M4 16H3a1 1 0 0 1-1-1V4a2 2 0 0 1 2-2h11a1 1 0 0 1 1 1v1'],
        key: ['M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4'],
        eye: ['M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
        pause: ['M10 4H6v16h4V4z', 'M18 4h-4v16h4V4z'],
      };
      const d = ICONS[name] || ICONS.spark;
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.65,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
          className: className ? `evo-svg ${className}` : 'evo-svg',
          style: { flexShrink: 0 },
        },
        ...(Array.isArray(d) ? d : [d]).map((p, i) => h('path', { key: i, d: p })),
      );
    }

    // ---------- 3. 基础控件与动效原语 ----------
    function Spinner({ size = 14 }) {
      return h('span', { className: 'evo-spinner', style: { width: size, height: size }, 'aria-hidden': 'true' });
    }

    // 数值变化轻滚：渲染期同步计算方向，消除 1 帧静态闪烁；首次挂载不动
    function AnimatedNumber({ value, className = '', suffix = '' }) {
      const stateRef = useRef({ prev: value, dir: '', tick: 0 });
      if (stateRef.current.prev !== value) {
        const prevNum = Number(stateRef.current.prev);
        const nextNum = Number(value);
        stateRef.current = {
          prev: value,
          dir: Number.isFinite(prevNum) && Number.isFinite(nextNum) ? (nextNum > prevNum ? 'up' : 'down') : 'up',
          tick: stateRef.current.tick + 1,
        };
      }
      const { dir, tick } = stateRef.current;
      return h(
        'span',
        { className: `evo-num-wrap ${className}` },
        h(
          'span',
          {
            key: tick,
            className: dir ? `evo-num evo-num-${dir}` : 'evo-num',
          },
          `${value}${suffix}`,
        ),
      );
    }

    let confirmSeq = 1;
    function Button({
      children,
      variant = 'default',
      size = 'md',
      icon,
      iconRight,
      loading = false,
      confirm = false,
      confirmLabel = '确认',
      confirmHint = '',
      disabled = false,
      onClick,
      title,
      ariaLabel,
      className = '',
    }) {
      const idRef = useRef(null);
      if (idRef.current === null) idRef.current = confirmSeq++;
      const [confirming, setConfirming] = useState(false);
      const isDisabled = disabled || loading;

      useEffect(() => {
        if (!confirm) {
          if (ConfirmHub.activeId === idRef.current) ConfirmHub.set(null);
          setConfirming(false);
          return undefined;
        }
        const unsub = ConfirmHub.subscribe((active) => {
          setConfirming(active === idRef.current);
        });
        return () => {
          unsub();
          if (ConfirmHub.activeId === idRef.current) ConfirmHub.set(null);
        };
      }, [confirm]);

      useEffect(() => {
        if (isDisabled && ConfirmHub.activeId === idRef.current) ConfirmHub.set(null);
      }, [isDisabled]);

      useEffect(() => {
        if (!confirming) return undefined;
        const t = setTimeout(() => {
          if (ConfirmHub.activeId === idRef.current) ConfirmHub.set(null);
        }, 4200);
        return () => clearTimeout(t);
      }, [confirming]);

      const handle = () => {
        if (isDisabled) return;
        if (confirm && !confirming) {
          ConfirmHub.set(idRef.current);
          return;
        }
        if (confirming) ConfirmHub.set(null);
        onClick?.();
      };

      const button = h(
        'button',
        {
          type: 'button',
          className: `evo-btn evo-btn-${variant} evo-btn-${size}${confirming ? ' confirming' : ''} ${className}`,
          disabled: isDisabled,
          onClick: handle,
          title,
          'aria-label': ariaLabel,
          'aria-busy': loading ? 'true' : undefined,
        },
        loading ? h(Spinner) : icon ? h(SvgIcon, { name: icon, size: 14 }) : null,
        h('span', { className: 'evo-btn-label' }, confirming ? confirmLabel : children),
        !loading && iconRight ? h(SvgIcon, { name: iconRight, size: 13, className: 'evo-btn-r-ico' }) : null,
      );
      if (!confirm) return button;
      // 保持外层 span 稳定不切换节点类型，确保进入/退出确认态时键盘焦点不丢失
      return h(
        'span',
        { className: `evo-confirm-cluster${confirming ? ' is-confirming' : ''}` },
        button,
        confirming
          ? h(
              'button',
              {
                type: 'button',
                className: 'evo-btn evo-btn-ghost evo-btn-sm evo-confirm-cancel',
                onClick: () => ConfirmHub.set(null),
              },
              '取消',
            )
          : null,
        confirming && confirmHint ? h('span', { className: 'evo-confirm-hint' }, confirmHint) : null,
      );
    }

    function IconButton({ name, label, onClick, disabled, active, title, className = '', iconClassName = '' }) {
      return h(
        'button',
        {
          type: 'button',
          className: `evo-ibtn${active ? ' on' : ''}${className ? ` ${className}` : ''}`,
          onClick,
          disabled,
          title: title || label,
          'aria-label': label,
          'aria-pressed': active !== undefined ? (active ? 'true' : 'false') : undefined,
        },
        h(SvgIcon, { name, size: 15, className: iconClassName }),
      );
    }

    function RefreshButton({ refreshing, onClick }) {
      const [justDone, setJustDone] = useState(false);
      const timerRef = useRef(null);

      useEffect(() => () => {
        if (timerRef.current) clearTimeout(timerRef.current);
      }, []);

      const handle = async () => {
        if (refreshing) return;
        if (timerRef.current) clearTimeout(timerRef.current);
        setJustDone(false);
        const res = await onClick?.();
        if (res && res.ok === false) return;
        setJustDone(true);
        timerRef.current = setTimeout(() => setJustDone(false), 1100);
      };

      return h(
        'button',
        {
          type: 'button',
          className: `evo-ibtn evo-refresh-btn${justDone ? ' is-done' : ''}${refreshing ? ' is-spinning' : ''}`,
          onClick: handle,
          disabled: refreshing,
          title: justDone ? '已同步最新状态' : '刷新状态',
          'aria-label': justDone ? '已同步最新状态' : '刷新状态',
        },
        justDone
          ? h(SvgIcon, { name: 'check', size: 15, className: 'evo-ico-pop' })
          : h('span', { className: 'evo-refresh-rotor' }, h(SvgIcon, { name: 'refresh', size: 15 })),
      );
    }

    function Switch({ checked, disabled, label, onChange }) {
      return h(
        'button',
        {
          type: 'button',
          role: 'switch',
          'aria-checked': checked ? 'true' : 'false',
          'aria-label': label,
          className: 'evo-switch',
          disabled,
          onClick: () => onChange(!checked),
        },
        h('span', { className: 'evo-thumb', 'aria-hidden': 'true' }),
      );
    }

    // 滑动式分段选择器：thumb 连续跟手滑动，与顶部分段导航同一套苹果物理曲线
    function SegmentedControl({ options, value, onChange, ariaLabel }) {
      const activeIdx = Math.max(0, options.findIndex(([k]) => k === value));
      return h(
        'div',
        {
          className: 'evo-segmented',
          role: 'group',
          'aria-label': ariaLabel,
          style: { '--evo-seg-count': options.length, '--evo-seg-index': activeIdx },
        },
        h('span', { className: 'evo-seg-thumb', 'aria-hidden': 'true' }),
        options.map(([k, label]) =>
          h(
            'button',
            {
              key: k,
              type: 'button',
              className: 'evo-seg',
              'aria-pressed': value === k ? 'true' : 'false',
              onClick: () => onChange(k),
            },
            label,
          ),
        ),
      );
    }

    function NumberInput({ value, min, max, step = 1, onChange, ariaLabel }) {
      const [raw, setRaw] = useState(String(value ?? ''));
      useEffect(() => {
        setRaw(String(value ?? ''));
      }, [value]);
      return h('input', {
        type: 'number',
        className: 'evo-input evo-input-num',
        min,
        max,
        step,
        'aria-label': ariaLabel,
        value: raw,
        onChange: (e) => {
          const txt = e.target.value;
          setRaw(txt);
          const n = Number(txt);
          if (txt !== '' && !Number.isNaN(n)) onChange(n);
        },
        onBlur: () => {
          let n = Number(raw);
          if (raw === '' || Number.isNaN(n)) n = min ?? 0;
          if (min !== undefined) n = Math.max(min, n);
          if (max !== undefined) n = Math.min(max, n);
          setRaw(String(n));
          onChange(n);
        },
      });
    }

    function Field({ label, hint, children, wide = false }) {
      return h(
        'div',
        { className: 'evo-field' + (wide ? ' evo-field-wide' : '') },
        h(
          'div',
          { className: 'evo-field-main' },
          h('div', { className: 'evo-field-label' }, label),
          hint ? h('div', { className: 'evo-field-hint' }, hint) : null,
        ),
        h('div', { className: 'evo-field-control' }, children),
      );
    }

    // 平滑展开/收起：始终使用 grid-template-rows 过渡且可随时打断；闭合时通过 visibility 防止键盘焦点误入
    function Reveal({ open, children, className = '' }) {
      return h(
        'div',
        {
          className: `evo-reveal${open ? ' open' : ''}${className ? ` ${className}` : ''}`,
          'aria-hidden': open ? undefined : 'true',
        },
        h('div', { className: 'evo-reveal-inner' }, children),
      );
    }

    function Badge({ children, tone = '' }) {
      return h('span', { className: `evo-badge${tone ? ` evo-badge-${tone}` : ''}` }, children);
    }

    // 具备精准悬停/聚焦暂停续时、Esc 关闭、流畅退场动画与底部计时细线的通知提示
    function Toast({ toast, onAction, onClose }) {
      const [shown, setShown] = useState(toast);
      const [leaving, setLeaving] = useState(false);
      const [paused, setPaused] = useState(false);
      const exitTimerRef = useRef(null);
      const autoTimerRef = useRef(null);
      const onCloseRef = useRef(onClose);
      onCloseRef.current = onClose;
      const hoverRef = useRef(false);
      const focusRef = useRef(false);
      const remainingRef = useRef(3400);
      const startedAtRef = useRef(0);

      const toastId = toast ? (toast.id || toast.message) : null;
      const duration = toast?.action ? 5600 : 3400;

      useEffect(() => {
        if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
        if (toast) {
          hoverRef.current = false;
          focusRef.current = false;
          remainingRef.current = toast.action ? 5600 : 3400;
          setShown(toast);
          setLeaving(false);
          setPaused(false);
        } else if (shown) {
          if (prefersReducedMotion()) {
            setShown(null);
            setLeaving(false);
          } else {
            setLeaving(true);
            exitTimerRef.current = setTimeout(() => {
              setShown(null);
              setLeaving(false);
            }, 170);
          }
        }
        return () => {
          if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
        };
      }, [toastId]);

      useEffect(() => {
        if (!toastId) return undefined;
        if (paused) {
          if (startedAtRef.current) {
            remainingRef.current = Math.max(120, remainingRef.current - (Date.now() - startedAtRef.current));
            startedAtRef.current = 0;
          }
          return undefined;
        }
        startedAtRef.current = Date.now();
        autoTimerRef.current = setTimeout(() => onCloseRef.current?.(), remainingRef.current);
        return () => {
          clearTimeout(autoTimerRef.current);
        };
      }, [toastId, paused]);

      useEffect(() => {
        if (!toastId || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return undefined;
        const onKey = (e) => {
          if (e.key === 'Escape') onCloseRef.current?.();
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
      }, [toastId]);

      if (!shown) return null;
      const isErr = shown.tone === 'err';
      const syncPaused = () => setPaused(hoverRef.current || focusRef.current);
      const barDur = shown.action ? 5600 : 3400;
      return h(
        'div',
        {
          key: shown.id || shown.message,
          className: `evo-toast${isErr ? ' err' : ''}${leaving ? ' is-leaving' : ''}${paused ? ' is-paused' : ''}`,
          role: isErr ? 'alert' : 'status',
          'aria-live': isErr ? 'assertive' : 'polite',
          onMouseEnter: () => { hoverRef.current = true; syncPaused(); },
          onMouseLeave: () => { hoverRef.current = false; syncPaused(); },
          onFocus: () => { focusRef.current = true; syncPaused(); },
          onBlur: () => { focusRef.current = false; syncPaused(); },
          style: { '--evo-toast-dur': `${barDur}ms` },
        },
        h(
          'span',
          { className: 'evo-toast-ico', 'aria-hidden': 'true' },
          h(SvgIcon, { name: isErr ? 'alert' : 'check', size: 14 }),
        ),
        h('span', { className: 'evo-toast-msg' }, shown.message),
        shown.action
          ? h(
              'button',
              {
                type: 'button',
                className: 'evo-toast-action',
                onClick: () => {
                  onAction?.(shown.action);
                  onCloseRef.current?.();
                },
              },
              shown.action.label,
            )
          : null,
        h(
          'button',
          { type: 'button', className: 'evo-toast-close', onClick: () => onCloseRef.current?.(), 'aria-label': '关闭提示' },
          h(SvgIcon, { name: 'x', size: 13 }),
        ),
        !leaving ? h('span', { className: 'evo-toast-bar', 'aria-hidden': 'true' }) : null,
      );
    }

    function Empty({ icon = 'spark', title, children, action }) {
      return h(
        'div',
        { className: 'evo-empty' },
        h('div', { className: 'evo-empty-icon' }, h(SvgIcon, { name: icon, size: 22 })),
        h('div', { className: 'evo-empty-title' }, title),
        children ? h('p', { className: 'evo-empty-text' }, children) : null,
        action || null,
      );
    }

    // ---------- 4. 源码与文件差异 ----------
    function CodePreview({ frontmatter, body }) {
      const lines = String(body || '').split('\n');
      return h(
        'div',
        { className: 'evo-code-box evo-swap' },
        frontmatter && Object.keys(frontmatter).length
          ? h(
              'div',
              { className: 'evo-code-fm' },
              Object.entries(frontmatter).map(([k, v]) =>
                h(
                  'span',
                  { key: k, className: 'evo-code-fm-item' },
                  h('strong', null, `${k}: `),
                  typeof v === 'object' ? JSON.stringify(v) : String(v),
                ),
              ),
            )
          : null,
        h(
          'pre',
          { className: 'evo-code-pre' },
          lines.map((line, i) =>
            h(
              'div',
              { key: i, className: 'evo-code-line' },
              h('span', { className: 'evo-code-num' }, String(i + 1).padStart(2, '0')),
              h('span', { className: 'evo-code-txt' }, line || ' '),
            ),
          ),
        ),
      );
    }

    function FileDiffTable({ beforeFiles = [], afterFiles = [] }) {
      const mapB = new Map((beforeFiles || []).map((f) => [f.relPath, f]));
      const mapA = new Map((afterFiles || []).map((f) => [f.relPath, f]));
      const allPaths = Array.from(new Set([...mapB.keys(), ...mapA.keys()])).sort();
      if (!allPaths.length) return h('div', { className: 'evo-field-hint' }, '本次操作无文件变更快照');
      return h(
        'div',
        { className: 'evo-table-wrap' },
        h(
          'table',
          { className: 'evo-table' },
          h(
            'thead',
            null,
            h(
              'tr',
              null,
              h('th', null, '变更'),
              h('th', null, '文件'),
              h('th', null, '变更前'),
              h('th', null, '变更后'),
              h('th', { style: { textAlign: 'right' } }, '体积'),
            ),
          ),
          h(
            'tbody',
            null,
            allPaths.map((p) => {
              const b = mapB.get(p);
              const a = mapA.get(p);
              const status = !b ? '新增' : !a ? '移除' : b.sha === a.sha ? '未变' : '修改';
              const tone = !b ? 'ok' : !a ? 'err' : b.sha === a.sha ? '' : 'brand';
              const delta = (a?.size || 0) - (b?.size || 0);
              const sizeStr = a
                ? (b && delta !== 0 ? `${formatBytes(a.size)} (${delta > 0 ? '+' : ''}${formatBytes(delta)})` : formatBytes(a.size))
                : b ? `-${formatBytes(b.size)}` : '0 B';
              return h(
                'tr',
                { key: p },
                h('td', null, h(Badge, { tone }, status)),
                h('td', { className: 'evo-mono' }, p),
                h('td', { className: 'evo-mono evo-muted' }, b ? b.sha.slice(0, 8) : '—'),
                h('td', { className: 'evo-mono' }, a ? a.sha.slice(0, 8) : '—'),
                h('td', { className: 'evo-mono evo-muted', style: { textAlign: 'right', whiteSpace: 'nowrap' } }, sizeStr),
              );
            }),
          ),
        ),
      );
    }

    // ---------- 5. 待审草稿 ----------
    const QUICK_IDEAS = UI_CONTRACT.quickIdeas;

    function isUserOwnedCollision(draft, autoAnchor) {
      if (autoAnchor) return false;
      return Boolean(draft.isPatch && draft.existingCreatedBy !== 'agent');
    }

    function DraftCard({
      draft,
      busyKey,
      onPromote,
      onPromoteAnchor,
      autoAnchor,
      onRefine,
      onDiscard,
      previewOnly = false,
      leavingKind = '',
      isRestored = false,
      delay = 0,
      animateEntrance = false,
    }) {
      const [expanded, setExpanded] = useState(previewOnly);
      const [composer, setComposer] = useState(false);
      const [comment, setComment] = useState('');
      const [selectedPills, setSelectedPills] = useState([]);
      const [showSource, setShowSource] = useState(false);
      const inputRef = useRef(null);

      const focusTimerRef = useRef(null);
      useEffect(() => () => {
        if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
      }, []);

      const isPromoting = busyKey === `draft:${draft.name}`;
      const isRefining = busyKey === `refine:${draft.name}`;
      const isBusy = isPromoting || isRefining;
      const userCollision = isUserOwnedCollision(draft, autoAnchor);
      const b = draft.briefing || {};
      const steps =
        Array.isArray(b.stepsZh) && b.stepsZh.length
          ? b.stepsZh
          : Array.isArray(b.keyRules) && b.keyRules.length
            ? b.keyRules
            : ['读取上下文并按标准顺序排查', '执行最小化修改并验证真实结果'];
      const pitfalls = Array.isArray(b.pitfallsZh) ? b.pitfallsZh : [];
      const finalDirective = [...selectedPills, comment.trim()].filter(Boolean).join('；');

      const cancelFocus = () => {
        if (focusTimerRef.current) {
          clearTimeout(focusTimerRef.current);
          focusTimerRef.current = null;
        }
      };

      const focusDirective = () => {
        cancelFocus();
        focusTimerRef.current = setTimeout(() => {
          focusTimerRef.current = null;
          const el = inputRef.current;
          if (el && typeof el.focus === 'function') {
            el.focus();
            const len = el.value ? el.value.length : 0;
            if (typeof el.setSelectionRange === 'function') el.setSelectionRange(len, len);
          }
        }, 60);
      };

      const togglePill = (item) => {
        setSelectedPills((prev) =>
          prev.includes(item.text) ? prev.filter((x) => x !== item.text) : [...prev, item.text],
        );
      };

      const addThought = (idx, text) => {
        if (autoAnchor) return;
        const tag = `[针对步骤 ${String(idx + 1).padStart(2, '0')}（${String(text).replace(/^\d+\.\s*/, '').slice(0, 12)}…）调整]：`;
        setComment((prev) => (prev.includes(tag) ? prev : prev ? `${prev}；${tag}` : tag));
        setComposer(true);
        setExpanded(true);
        focusDirective();
      };

      const handleRefineClick = async () => {
        const res = await onRefine?.(draft.name, finalDirective);
        if (res) {
          setComment('');
          setSelectedPills([]);
        }
      };

      const badgeTone = autoAnchor ? 'info' : userCollision ? 'warn' : 'brand';
      const badgeText = autoAnchor ? '同名升级' : userCollision ? '覆盖用户技能' : draft.isPatch ? '升级补丁' : '新技能';

      // 统一全站按钮顺序：主操作（采纳/升级/替换）在先，审阅其次，破坏性操作（驳回）在尾端分离
      const compactActions = h(
        'div',
        { className: 'evo-draft-actions' },
        h(
          Button,
          {
            variant: 'primary',
            size: 'sm',
            icon: 'check',
            loading: isPromoting,
            disabled: isRefining,
            onClick: () =>
              autoAnchor
                ? onPromoteAnchor(draft.name, autoAnchor)
                : onPromote(draft.name, '', false, userCollision),
            confirm: userCollision,
            confirmLabel: '确认替换',
            confirmHint: '同名技能不是 AI 创建；替换后旧版本写入账本，可随时回滚。',
          },
          isPromoting ? '入库中…' : autoAnchor ? '升级' : userCollision ? '替换正文' : '采纳',
        ),
        h(
          Button,
          {
            variant: 'ghost',
            size: 'sm',
            iconRight: 'chevron',
            className: expanded ? 'evo-toggle-open' : '',
            onClick: () => setExpanded((v) => !v),
          },
          expanded ? '收起' : '审阅',
        ),
        h('span', { className: 'evo-spacer', 'aria-hidden': 'true' }),
        h(
          Button,
          {
            variant: 'danger',
            size: 'sm',
            icon: 'x',
            confirm: true,
            confirmLabel: '确认驳回',
            confirmHint: '草稿会移入归档区，正式库 0 改动，可撤销',
            disabled: isBusy,
            onClick: () => onDiscard(draft.name, finalDirective),
          },
          '驳回',
        ),
      );

      const leaveCls = leavingKind ? ` is-leaving is-leaving-${leavingKind}` : '';
      const restoreCls = isRestored ? ' is-restored' : '';
      const enterCls = animateEntrance ? ' evo-enter' : '';

      return h(
        'div',
        { className: `evo-collapse-wrap${leaveCls}` },
        h(
          'div',
          { className: 'evo-collapse-inner' },
          h(
            'article',
            {
              className: `evo-draft${expanded ? ' is-open' : ''}${restoreCls}${enterCls}`,
              'data-draft': draft.name,
              style: animateEntrance ? { '--evo-delay': `${delay}ms` } : undefined,
            },
            previewOnly
              ? null
              : h(
                  'div',
                  { className: 'evo-draft-compact' },
                  h(
                    'div',
                    { className: 'evo-draft-kicker' },
                    h(Badge, { tone: badgeTone }, badgeText),
                    h('span', { className: 'evo-draft-compact-title' }, b.titleZh || draft.name),
                    b.titleZh && b.titleZh !== draft.name
                      ? h('span', { className: 'evo-kicker evo-mono' }, draft.name)
                      : null,
                    draft.resources?.length ? h('span', { className: 'evo-kicker' }, `· ${draft.resources.length} 个引用`) : null,
                  ),
                  h(
                    Reveal,
                    { open: !expanded, className: 'evo-compact-sum-reveal' },
                    h('p', { className: 'evo-draft-compact-sum' }, b.whatItIs || draft.description || '（无摘要）'),
                  ),
                  compactActions,
                ),
            h(
              Reveal,
              { open: expanded },
              h(
                'div',
                { className: 'evo-draft-body' },
                h(
                  'div',
                  { className: 'evo-draft-main' },
                  previewOnly ? h('h3', { className: 'evo-draft-title' }, b.titleZh || draft.name) : null,
                  h('p', { className: 'evo-draft-summary' }, b.whatItIs || draft.description || '（无摘要）'),
                  b.triggerZh
                    ? h(
                        'div',
                        { className: 'evo-trigger-line' },
                        h('span', { className: 'evo-trigger-tag' }, '什么时候用'),
                        h('span', null, b.triggerZh),
                      )
                    : null,
                ),
                showSource
                  ? h(CodePreview, { frontmatter: draft.frontmatter, body: draft.body })
                  : h(
                      'div',
                      { className: 'evo-swap' },
                      h(
                        'div',
                        { className: 'evo-steps-grid' },
                        steps.slice(0, 4).map((st, idx) =>
                          autoAnchor
                            ? h(
                                'div',
                                { key: idx, className: 'evo-step-cell is-readonly' },
                                h(
                                  'div',
                                  { className: 'evo-step-top' },
                                  h('span', { className: 'evo-step-label' }, `步骤 ${idx + 1}`),
                                ),
                                h('div', { className: 'evo-step-body' }, String(st).replace(/^\d+\.\s*/, '')),
                              )
                            : h(
                                'button',
                                {
                                  key: idx,
                                  type: 'button',
                                  className: 'evo-step-cell',
                                  onClick: () => addThought(idx, st),
                                  title: '点击针对此步骤插入你的修改想法',
                                },
                                h(
                                  'div',
                                  { className: 'evo-step-top' },
                                  h('span', { className: 'evo-step-label' }, `步骤 ${idx + 1}`),
                                  h('span', { className: 'evo-step-add' }, '+ 针对此步补充'),
                                ),
                                h('div', { className: 'evo-step-body' }, String(st).replace(/^\d+\.\s*/, '')),
                              ),
                        ),
                      ),
                      pitfalls.length
                        ? h(
                            'div',
                            { className: 'evo-pitfalls' },
                            h('span', { className: 'evo-kicker' }, '防坑规则'),
                            h(
                              'div',
                              { className: 'evo-pitfalls-list' },
                              pitfalls.map((p, i) => h('span', { key: i, className: 'evo-pitfall-item' }, `· ${p}`)),
                            ),
                          )
                        : null,
                      h(
                        'div',
                        { className: 'evo-outcomes' },
                        h(
                          'div',
                          { className: 'evo-outcome-cell' },
                          h('span', { className: 'evo-kicker evo-ok-label' }, '采纳后'),
                          h('p', null, b.ifApprove || '写入正式技能库并立即生效，随时可通过账本回滚。'),
                        ),
                        h(
                          'div',
                          { className: 'evo-outcome-cell' },
                          h('span', { className: 'evo-kicker' }, '驳回后'),
                          h('p', null, b.ifReject || '草稿移入归档区，正式技能库保持 0 改动，可撤销。'),
                        ),
                      ),
                    ),
                b.aiAnalysis
                  ? h(
                      'div',
                      { className: 'evo-ai-note' },
                      h('span', { className: 'evo-kicker' }, 'AI 修订说明'),
                      h('span', null, b.aiAnalysis),
                    )
                  : null,
                h(
                  'div',
                  { className: 'evo-draft-toolbar' },
                  h(
                    Button,
                    { variant: 'ghost', size: 'sm', icon: 'code', onClick: () => setShowSource((v) => !v) },
                    showSource ? '返回简报' : '查看 SKILL.md',
                  ),
                  autoAnchor
                    ? h('span', { className: 'evo-kicker' }, `将升级进「${autoAnchor}」，旧版本存入账本`)
                    : h(
                        Button,
                        {
                          variant: 'ghost',
                          size: 'sm',
                          icon: 'spark',
                          onClick: () => {
                            setComposer((v) => {
                              const next = !v;
                              if (next) focusDirective();
                              else cancelFocus();
                              return next;
                            });
                          },
                        },
                        composer ? '收起批示' : '补充批示（可选）',
                      ),
                ),
                h(
                  Reveal,
                  { open: composer && !autoAnchor },
                  h(
                    'div',
                    { className: `evo-composer${isRefining ? ' is-refining' : ''}` },
                    isRefining
                      ? h('div', { className: 'evo-refining-bar', role: 'status' }, h(Spinner, { size: 12 }), 'AI 正在按你的批示修订草稿…')
                      : null,
                    h(
                      'div',
                      { className: 'evo-pills-row' },
                      h('span', { className: 'evo-kicker' }, '快捷补充'),
                      QUICK_IDEAS.map((item) => {
                        const active = selectedPills.includes(item.text);
                        return h(
                          'button',
                          {
                            key: item.id,
                            type: 'button',
                            className: 'evo-pill',
                            'aria-pressed': active ? 'true' : 'false',
                            onClick: () => togglePill(item),
                          },
                          item.label,
                        );
                      }),
                    ),
                    h('input', {
                      ref: inputRef,
                      type: 'text',
                      className: 'evo-input evo-directive-input',
                      'aria-label': `针对 ${draft.name} 的可选批示`,
                      placeholder: '可选：写下你想补充或调整的地方，AI 会先改草稿再入库',
                      value: comment,
                      onChange: (e) => setComment(e.target.value),
                      onKeyDown: (e) => {
                        if (e.key === 'Escape') {
                          cancelFocus();
                          e.currentTarget?.blur?.();
                          setComposer(false);
                        }
                      },
                    }),
                    h(
                      'div',
                      { className: 'evo-action-row' },
                      h(
                        Button,
                        {
                          variant: 'ghost',
                          size: 'sm',
                          loading: isRefining,
                          disabled: !finalDirective || isPromoting,
                          onClick: handleRefineClick,
                        },
                        isRefining ? '修订中…' : '按批示改草稿',
                      ),
                      h(
                        Button,
                        {
                          variant: 'primary',
                          size: 'sm',
                          icon: 'check',
                          loading: isPromoting,
                          disabled: !finalDirective || isRefining,
                          confirm: userCollision,
                          confirmLabel: '确认替换',
                          confirmHint: '同名技能不是 AI 创建；替换后旧版本写入账本，可随时回滚。',
                          onClick: () => onPromote(draft.name, finalDirective, true, userCollision),
                        },
                        '采纳并融合',
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      );
    }

    function TidyGroup({
      group,
      drafts,
      busyKey,
      leavingMap,
      restoredMap,
      onPromote,
      onPromoteBatch,
      onDiscard,
      onRefine,
      delay = 0,
      animateEntrance = false,
    }) {
      const [openMember, setOpenMember] = useState(null);
      const members = (group.members || [])
        .map((name) => drafts.find((d) => d.name === name))
        .filter(Boolean);
      if (!members.length) return null;

      // 系统提前区分安全新增与用户同名覆盖，绝不让「全部采纳」撞上后端拒绝报错
      const safeMembers = members.filter((m) => !isUserOwnedCollision(m, null));
      const hasUserCollision = safeMembers.length < members.length;

      return h(
        'section',
        {
          className: `evo-tidy-group${animateEntrance ? ' evo-enter' : ''}`,
          style: animateEntrance ? { '--evo-delay': `${delay}ms` } : undefined,
        },
        h(
          'div',
          { className: 'evo-tidy-group-head' },
          h(
            'div',
            null,
            h('div', { className: 'evo-tidy-group-name' }, group.theme),
            h('div', { className: 'evo-tidy-group-reason' }, group.reason || '同类新增，建议一起收下'),
          ),
          h(Badge, { tone: 'brand' }, h(AnimatedNumber, { value: members.length, suffix: ' 份同类' })),
        ),
        h(
          'div',
          { className: 'evo-tidy-members' },
          members.map((d) => {
            const b = d.briefing || {};
            const isOpen = openMember === d.name;
            const userCollision = isUserOwnedCollision(d, null);
            const leavingKind = leavingMap[d.name] || '';
            const isRestored = Boolean(restoredMap[d.name]);
            const isBusy = busyKey === `draft:${d.name}` || busyKey === `refine:${d.name}`;
            return h(
              'div',
              {
                key: d.name,
                className: `evo-collapse-wrap${leavingKind ? ` is-leaving is-leaving-${leavingKind}` : ''}`,
              },
              h(
                'div',
                { className: 'evo-collapse-inner' },
                h(
                  'div',
                  { className: `evo-tidy-member-block${isRestored ? ' is-restored' : ''}` },
                  h(
                    'div',
                    { className: 'evo-tidy-member' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'evo-tidy-member-main',
                        'aria-expanded': isOpen ? 'true' : 'false',
                        onClick: () => setOpenMember((v) => (v === d.name ? null : d.name)),
                      },
                      h(
                        'span',
                        { className: 'evo-tidy-member-title-row' },
                        h('span', { className: 'evo-tidy-member-name' }, b.titleZh || d.name),
                        userCollision ? h(Badge, { tone: 'warn' }, '覆盖用户技能') : null,
                      ),
                      h('span', { className: 'evo-tidy-member-desc' }, b.whatItIs || d.description || ''),
                    ),
                    h(
                      'div',
                      { className: 'evo-member-actions' },
                      h(
                        Button,
                        {
                          variant: 'primary',
                          size: 'sm',
                          icon: 'check',
                          loading: busyKey === `draft:${d.name}`,
                          disabled: busyKey === `refine:${d.name}`,
                          confirm: userCollision,
                          confirmLabel: '确认替换',
                          confirmHint: '同名技能不是 AI 创建；替换后旧版本写入账本，可随时回滚。',
                          onClick: () => onPromote(d.name, '', false, userCollision),
                        },
                        userCollision ? '替换正文' : '采纳',
                      ),
                      h(
                        Button,
                        {
                          variant: 'ghost',
                          size: 'sm',
                          iconRight: 'chevron',
                          className: isOpen ? 'evo-toggle-open' : '',
                          onClick: () => setOpenMember((v) => (v === d.name ? null : d.name)),
                        },
                        isOpen ? '收起' : '审阅',
                      ),
                      h(
                        Button,
                        {
                          variant: 'danger',
                          size: 'sm',
                          icon: 'x',
                          confirm: true,
                          confirmLabel: '确认驳回',
                          confirmHint: '草稿会移入归档区，可撤销',
                          disabled: isBusy,
                          onClick: () => onDiscard(d.name, ''),
                        },
                        '驳回',
                      ),
                    ),
                  ),
                  // 保持 Reveal 常驻 DOM，确保展开和收起都有完整的高度与透明度过渡
                  h(
                    Reveal,
                    { open: isOpen },
                    h(
                      'div',
                      { className: 'evo-tidy-expanded' },
                      h(DraftCard, {
                        draft: d,
                        busyKey,
                        previewOnly: true,
                        onPromote,
                        onRefine,
                        onDiscard,
                      }),
                    ),
                  ),
                ),
              ),
            );
          }),
        ),
        safeMembers.length > 0
          ? h(
              'div',
              { className: 'evo-tidy-group-actions' },
              h(
                Button,
                {
                  variant: 'primary',
                  size: 'sm',
                  icon: 'check',
                  loading: busyKey === 'batch',
                  onClick: () => onPromoteBatch(safeMembers.map((m) => m.name), `Tidy 分组采纳：${group.theme}`),
                },
                hasUserCollision ? `采纳其余 ${safeMembers.length} 份新技能` : `全部采纳 · ${safeMembers.length} 份`,
              ),
              h(
                'span',
                { className: 'evo-kicker' },
                hasUserCollision
                  ? '覆盖用户技能的条目需单独确认；其余可一键入库并记账'
                  : '全部记入账本，可逐条回滚',
              ),
            )
          : h('div', { className: 'evo-tidy-group-actions' }, h('span', { className: 'evo-kicker' }, '本组均涉及用户手写技能，请逐条确认替换')),
      );
    }

    // ---------- 6. 技能与账本 ----------
    function SkillRow({ skill, isUnmanaged = false, busyKey, onPin, onAdopt, onDisown }) {
      const [open, setOpen] = useState(false);
      const [fetched, setFetched] = useState(null);
      const [error, setError] = useState(null);
      const [pinPulse, setPinPulse] = useState(false);
      const pinTimerRef = useRef(null);
      useEffect(() => () => {
        if (pinTimerRef.current) clearTimeout(pinTimerRef.current);
      }, []);

      const isBusy = busyKey === `skill:${skill.name}`;
      const stateLabel = { active: '活跃', stale: '陈旧', archived: '归档' }[skill.state] || skill.state || '活跃';
      const hasInline = skill.body !== undefined;
      const detail = hasInline ? { frontmatter: skill.frontmatter, body: skill.body } : fetched;

      const toggle = async () => {
        if (open) {
          setOpen(false);
          return;
        }
        setOpen(true);
        if (!hasInline && !fetched) {
          setError(null);
          try {
            const r = await api(`/skill/${encodeURIComponent(skill.name)}`);
            setFetched(r.skill);
          } catch (e) {
            setError(friendlyError(e));
          }
        }
      };

      const handlePinClick = () => {
        if (!skill.pinned) {
          setPinPulse(true);
          if (pinTimerRef.current) clearTimeout(pinTimerRef.current);
          pinTimerRef.current = setTimeout(() => setPinPulse(false), 320);
        }
        onPin(skill.name, !skill.pinned);
      };

      return h(
        'div',
        { className: `evo-row-card${open ? ' is-open' : ''}` },
        h(
          'div',
          { className: 'evo-row-line' },
          h(
            'div',
            { className: 'evo-row-main' },
            h(
              'div',
              { className: 'evo-row-title-line' },
              h('button', { type: 'button', className: 'evo-row-name', onClick: toggle, 'aria-expanded': open ? 'true' : 'false' }, skill.name),
              isUnmanaged
                ? h(Badge, null, '手写 · 未统计')
                : h(Badge, { tone: skill.state === 'active' ? 'ok' : '' }, stateLabel),
              skill.pinned ? h(Badge, { tone: 'brand' }, '已固定') : null,
              !isUnmanaged
                ? h('span', { className: 'evo-row-meta' }, '使用 ', h(AnimatedNumber, { value: skill.useCount || 0 }), ' 次')
                : null,
            ),
            h('span', { className: 'evo-row-desc' }, skill.description || '—'),
          ),
          h(
            'div',
            { className: 'evo-row-end' },
            isUnmanaged
              ? h(Button, { variant: 'ghost', size: 'sm', loading: isBusy, onClick: () => onAdopt?.(skill.name) }, '计入使用统计')
              : h(IconButton, {
                  name: 'pin',
                  label: skill.pinned ? '取消固定' : '固定技能',
                  title: skill.pinned ? '取消固定' : '固定技能（豁免自动归档与合并）',
                  active: skill.pinned,
                  disabled: isBusy,
                  className: pinPulse ? 'evo-pin-pop' : '',
                  onClick: handlePinClick,
                }),
            h(
              Button,
              {
                variant: 'ghost',
                size: 'sm',
                iconRight: 'chevron',
                className: open ? 'evo-toggle-open' : '',
                onClick: toggle,
              },
              open ? '收起' : '详情',
            ),
          ),
        ),
        h(
          Reveal,
          { open },
          h(
            'div',
            { className: 'evo-drawer' },
            error ? h('div', { className: 'evo-field-hint' }, `读取失败：${error}`) : null,
            detail
              ? h(
                  React.Fragment,
                  null,
                  h(CodePreview, { frontmatter: detail.frontmatter, body: detail.body }),
                  h(
                    'div',
                    { className: 'evo-drawer-actions' },
                    skill.createdBy === 'agent'
                      ? h(
                          Button,
                          {
                            variant: 'danger',
                            size: 'sm',
                            confirm: true,
                            confirmLabel: '确认脱离',
                            confirmHint: '脱离后不再自动改写或归档，技能文件保留且可撤销。',
                            disabled: isBusy,
                            onClick: () => onDisown(skill.name),
                          },
                          '脱离纳管',
                        )
                      : h('span', { className: 'evo-kicker' }, isUnmanaged ? '手写 / 外部导入技能；计入统计只记使用次数，绝不自动改写正文。' : '用户手写 / 外部导入，默认受保护，绝不自动改写。'),
                    skill.createdBy === 'agent'
                      ? h('span', { className: 'evo-kicker' }, '脱离后不再自动改写或归档；技能文件保留。')
                      : null,
                  ),
                )
              : open ? h('div', { className: 'evo-field-hint evo-loading-inline' }, h(Spinner, { size: 12 }), '正在读取 SKILL.md…') : null,
          ),
        ),
      );
    }

    function LedgerRow({ entry, busyKey, onRollback, onRestore }) {
      const [open, setOpen] = useState(false);
      const isBusy = busyKey === `rb:${entry.id}`;
      const ts = entry.ts ? new Date(entry.ts).toLocaleString('zh-CN', { hour12: false }) : '';
      const action = String(entry.action || '');
      const canRollback =
        action !== 'rollback' &&
        action !== 'restore_draft' &&
        action !== 'discard' &&
        !action.startsWith('draft_') &&
        Boolean(entry.before && Array.isArray(entry.before.files));
      const hasArchive = action === 'discard' && Boolean(entry.extra?.archivedPath);
      const canRestore = hasArchive && entry.restorable !== false;
      const alreadyRestored = hasArchive && Boolean(entry.alreadyRestored);
      const actionLabel = UI_CONTRACT.actionLabels[action] || action.toUpperCase();
      const displayName = entry.extra?.name || entry.target;
      const hasFiles = (entry.before?.files?.length || 0) + (entry.after?.files?.length || 0) > 0;
      return h(
        'div',
        { className: `evo-row-card${open ? ' is-open' : ''}` },
        h(
          'div',
          { className: 'evo-row-line' },
          h(
            'div',
            { className: 'evo-row-main' },
            h(
              'div',
              { className: 'evo-row-title-line' },
              h(Badge, { tone: action === 'promote' || action === 'create' ? 'ok' : action === 'rollback' || action === 'patch' ? 'info' : '' }, actionLabel),
              h('span', { className: 'evo-row-name evo-row-name-static' }, displayName),
              alreadyRestored ? h(Badge, null, '已恢复') : null,
            ),
            h(
              'span',
              { className: 'evo-row-desc' },
              entry.userComment ? `批示：${entry.userComment}` : entry.rationale || `${entry.files || 0} 个文件`,
            ),
          ),
          h(
            'div',
            { className: 'evo-row-end' },
            h('span', { className: 'evo-row-meta' }, ts),
            hasFiles
              ? h(
                  Button,
                  {
                    variant: 'ghost',
                    size: 'sm',
                    iconRight: 'chevron',
                    className: open ? 'evo-toggle-open' : '',
                    onClick: () => setOpen((v) => !v),
                  },
                  open ? '收起' : '差异',
                )
              : null,
            canRollback
              ? h(
                  Button,
                  {
                    variant: 'default',
                    size: 'sm',
                    icon: 'undo',
                    loading: isBusy,
                    confirm: true,
                    confirmLabel: '确认回滚',
                    confirmHint: '恢复该技能变更前快照；当前版本会先写入账本。',
                    onClick: () => onRollback(entry.id, displayName),
                  },
                  '回滚',
                )
              : null,
            canRestore
              ? h(
                  Button,
                  {
                    variant: 'ghost',
                    size: 'sm',
                    icon: 'archive',
                    loading: busyKey === `restore:${entry.id}`,
                    onClick: () => onRestore(entry.id, displayName),
                  },
                  '恢复草稿',
                )
              : null,
          ),
        ),
        h(
          Reveal,
          { open },
          h(
            'div',
            { className: 'evo-drawer' },
            h(FileDiffTable, { beforeFiles: entry.before?.files || [], afterFiles: entry.after?.files || [] }),
          ),
        ),
      );
    }

    // ---------- 7. 设置 ----------
    function SettingsPanel({ config, busyKey, onSave, compact = false }) {
      const safeConfig = config && typeof config === 'object' ? config : {};
      const configKey = JSON.stringify(safeConfig);
      const [rawDraft, setDraft] = useState(safeConfig);
      const draft = rawDraft && typeof rawDraft === 'object' ? rawDraft : safeConfig;
      const [dirty, setDirty] = useState(false);
      const [advanced, setAdvanced] = useState(false);
      const [pendingApply, setPendingApply] = useState(false);
      const [rawTokenDraft, setTokenDraft] = useState('');
      const tokenDraft = typeof rawTokenDraft === 'string' ? rawTokenDraft : '';
      const [showToken, setShowToken] = useState(false);
      const [copiedUrl, setCopiedUrl] = useState(false);
      const dirtyRef = useRef(false);
      dirtyRef.current = Boolean(dirty);
      const editSeqRef = useRef(0);

      // 绝不因 8 秒后台轮询覆盖用户正在编辑但尚未保存的设置
      useEffect(() => {
        if (dirtyRef.current) return;
        setDraft(safeConfig);
        setPendingApply(false);
      }, [configKey]);

      useEffect(() => {
        if (!pendingApply || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return undefined;
        const onKey = (e) => {
          if (e.key === 'Escape') setPendingApply(false);
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
      }, [pendingApply]);

      const set = (k, v) => {
        editSeqRef.current += 1;
        setDraft((prev) => ({ ...(prev && typeof prev === 'object' ? prev : safeConfig), [k]: v }));
        setDirty(true);
      };

      const copyTimerRef = useRef(null);
      useEffect(() => () => {
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      }, []);

      const httpEnabled = draft.httpEnabled !== false;
      const hostVal = String(draft.httpHost ?? '127.0.0.1').trim();
      const portVal = draft.httpPort ?? 18890;
      const trimmedToken = tokenDraft.trim();
      const nonLoopback = httpEnabled && (!hostVal || !isLoopbackHostClient(hostVal));
      const needsTokenError = nonLoopback && !draft.httpTokenSet && !trimmedToken;
      const isWildcardHost = hostVal === '0.0.0.0' || hostVal === '::' || hostVal === '[::]';
      const displayHost = isWildcardHost ? '<电脑局域网 IP>' : formatHostForUrl(hostVal || '127.0.0.1');
      const mobileUrlBase = `http://${displayHost}:${portVal}/dsh-evolution/mobile`;
      const copyableUrl = `${mobileUrlBase}${trimmedToken ? `?token=${encodeURIComponent(trimmedToken)}` : ''}`;

      const isBusy = busyKey === 'save-config';
      const save = async () => {
        if (needsTokenError) return;
        const saveSeq = editSeqRef.current;
        const next = { ...draft, httpHost: hostVal || '127.0.0.1' };
        if (trimmedToken) next.httpToken = trimmedToken;
        // 自动修正归档天数不小于陈旧天数
        if (next.archiveAfterDays !== undefined && next.staleAfterDays !== undefined && next.archiveAfterDays < next.staleAfterDays) {
          next.archiveAfterDays = next.staleAfterDays;
        }
        const result = await onSave(next);
        if (result !== null) {
          const syncedTokenSet = Boolean(result?.config?.httpTokenSet ?? (next.httpTokenSet || trimmedToken));
          if (editSeqRef.current === saveSeq) {
            // 立刻以服务端返回的最新配置同步 draft（包含 httpTokenSet: true 与修正后的数值），避免刚保存就闪红错
            dirtyRef.current = false;
            setDirty(false);
            setDraft(result?.config && typeof result.config === 'object' ? result.config : { ...next, httpTokenSet: syncedTokenSet });
            setTokenDraft('');
            setShowToken(false);
          } else {
            // 用户在保存刷新期间已经继续编辑：绝不覆盖用户输入，只同步服务端 token 状态
            setDraft((prev) => ({ ...(prev && typeof prev === 'object' ? prev : next), httpTokenSet: syncedTokenSet }));
          }
        }
      };

      const revert = () => {
        editSeqRef.current += 1;
        dirtyRef.current = false;
        setDraft(safeConfig);
        setDirty(false);
        setPendingApply(false);
        setTokenDraft('');
        setShowToken(false);
      };

      const handleGenerateToken = () => {
        editSeqRef.current += 1;
        const nextToken = generateAccessToken();
        setTokenDraft(nextToken);
        setShowToken(true);
        setDirty(true);
      };

      const handleCopyUrl = async () => {
        try {
          if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            await navigator.clipboard.writeText(copyableUrl);
            setCopiedUrl(true);
            if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
            copyTimerRef.current = setTimeout(() => setCopiedUrl(false), 1800);
          }
        } catch {
          /* ignore */
        }
      };

      return h(
        'div',
        { className: 'evo-settings-box' },
        h(
          'div',
          { className: 'evo-settings-section' },
          h('div', { className: 'evo-settings-section-title' }, '运行'),
          h(
            Field,
            { label: '启用后台复盘采集', hint: '每个有效回合结束后自动提取可复用经验；默认关闭，开启后才会产生模型调用。' },
            h(Switch, {
              checked: Boolean(draft.enabled),
              label: '启用后台复盘采集',
              onChange: (v) => set('enabled', v),
            }),
          ),
          h(
            Field,
            { label: '落盘模式', hint: '草稿审阅先写入暂存区等你决定；直接落盘通过四道闸门后立即生效。' },
            h(SegmentedControl, {
              ariaLabel: '落盘模式',
              value: draft.mode || 'draft',
              options: [['draft', '草稿审阅'], ['apply', '直接落盘']],
              onChange: (k) => {
                if (k === 'apply' && draft.mode !== 'apply') {
                  setPendingApply(true);
                  return;
                }
                setPendingApply(false);
                set('mode', k);
              },
            }),
          ),
          h(
            Reveal,
            { open: pendingApply },
            h(
              'div',
              { className: 'evo-warning' },
              h(SvgIcon, { name: 'alert', size: 16 }),
              h(
                'div',
                { className: 'evo-warning-body' },
                h('div', { className: 'evo-warning-title' }, '直接落盘会跳过人工审阅'),
                h('div', { className: 'evo-warning-text' }, '通过闸门的技能会立即进入正式库。仍可在账本单条回滚，但不会再等你点采纳。'),
              ),
              h(
                'div',
                { className: 'evo-warning-actions' },
                h(Button, { variant: 'ghost', size: 'sm', onClick: () => setPendingApply(false) }, '取消'),
                h(
                  Button,
                  { variant: 'danger', size: 'sm', onClick: () => { setPendingApply(false); set('mode', 'apply'); } },
                  '确认切换',
                ),
              ),
            ),
          ),
        ),
        h(
          'div',
          { className: 'evo-settings-section' },
          h('div', { className: 'evo-settings-section-title' }, '复盘'),
          h(
            Field,
            { label: '复盘专用模型', hint: '留空继承当前会话模型；也可填更便宜的辅助模型以省主模型配额。' },
            h('input', {
              type: 'text',
              className: 'evo-input evo-input-wide',
              'aria-label': '复盘专用模型',
              placeholder: 'provider/model（留空继承会话模型）',
              value: draft.reviewModel?.model || '',
              onChange: (e) => set('reviewModel', { ...(draft.reviewModel || {}), model: e.target.value }),
            }),
          ),
          h(
            Field,
            { label: '快照保留消息数', hint: '送入复盘模型的最近原文消息数，更早消息自动折叠为摘要。' },
            h(NumberInput, { ariaLabel: '快照保留消息数', value: draft.maxMessages, min: 4, max: 200, onChange: (v) => set('maxMessages', v) }),
          ),
          h(
            Field,
            { label: '快照字符上限', hint: '单次复盘最大上下文字符预算。' },
            h(NumberInput, { ariaLabel: '快照字符上限', value: draft.maxChars, min: 2000, max: 200000, step: 1000, onChange: (v) => set('maxChars', v) }),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'evo-advanced-toggle',
              onClick: () => setAdvanced((v) => !v),
              'aria-expanded': advanced ? 'true' : 'false',
            },
            h(SvgIcon, { name: 'chevron', size: 13 }),
            advanced ? '收起高级参数' : '展开高级参数',
          ),
          h(
            Reveal,
            { open: advanced },
            h(
              'div',
              { className: 'evo-advanced' },
              h(
                Field,
                { label: '复盘回合间隔', hint: '两次复盘之间至少间隔多少个回合。' },
                h(NumberInput, { ariaLabel: '复盘回合间隔', value: draft.minTurnsBetween, min: 1, max: 50, onChange: (v) => set('minTurnsBetween', v) }),
              ),
              h(
                Field,
                { label: '复盘时间防抖（分钟）', hint: '两次后台复盘之间的最短间隔。' },
                h(NumberInput, { ariaLabel: '复盘时间防抖', value: draft.minMinutesBetween, min: 0, max: 1440, onChange: (v) => set('minMinutesBetween', v) }),
              ),
              h(
                Field,
                { label: '单次复盘超时（秒）', hint: '超时后放弃本次复盘，不阻塞主对话。' },
                h(NumberInput, { ariaLabel: '单次复盘超时', value: draft.reviewTimeoutSeconds, min: 30, max: 900, onChange: (v) => set('reviewTimeoutSeconds', v) }),
              ),
              h(
                Field,
                { label: '生命周期维护', hint: '按使用情况自动标记活跃 → 陈旧 → 归档；零使用绝不归档。' },
                h(Switch, {
                  checked: Boolean(draft.curatorEnabled),
                  label: '生命周期维护',
                  onChange: (v) => set('curatorEnabled', v),
                }),
              ),
              h(
                Reveal,
                { open: Boolean(draft.curatorEnabled) },
                h(
                  'div',
                  { className: 'evo-subfields' },
                  h(
                    Field,
                    { label: '陈旧与归档阈值', hint: '长期未使用后先标为陈旧，再移入 .archive；永不物理删除。' },
                    h(
                      'div',
                      { className: 'evo-inline-fields' },
                      h(
                        'label',
                        { className: 'evo-num-group' },
                        h('span', { className: 'evo-num-label' }, '陈旧'),
                        h(NumberInput, {
                          ariaLabel: '陈旧天数',
                          value: draft.staleAfterDays,
                          min: 1,
                          max: 365,
                          onChange: (v) => set('staleAfterDays', v),
                        }),
                        h('span', { className: 'evo-num-unit' }, '天'),
                      ),
                      h(
                        'label',
                        { className: 'evo-num-group' },
                        h('span', { className: 'evo-num-label' }, '归档'),
                        h(NumberInput, {
                          ariaLabel: '归档天数',
                          value: draft.archiveAfterDays,
                          min: draft.staleAfterDays || 1,
                          max: 3650,
                          onChange: (v) => set('archiveAfterDays', v),
                        }),
                        h('span', { className: 'evo-num-unit' }, '天'),
                      ),
                    ),
                  ),
                ),
              ),
              h(
                Field,
                { label: 'LLM 建伞合并', hint: '定期把多个重叠的窄技能合并成类级别大伞技能。' },
                h(Switch, {
                  checked: Boolean(draft.consolidate),
                  label: 'LLM 建伞合并',
                  onChange: (v) => set('consolidate', v),
                }),
              ),
              h(
                Reveal,
                { open: Boolean(draft.consolidate) },
                h(
                  'div',
                  { className: 'evo-subfields' },
                  h(
                    Field,
                    { label: '合并仅预览（不写入）', hint: '开启时只产出合并计划，确认无误后再关闭以允许写入。' },
                    h(Switch, {
                      checked: Boolean(draft.consolidateDryRun),
                      label: '合并仅预览',
                      onChange: (v) => set('consolidateDryRun', v),
                    }),
                  ),
                ),
              ),
            ),
          ),
        ),
        h(
          'div',
          { className: 'evo-settings-section' },
          h('div', { className: 'evo-settings-section-title' }, '手机访问'),
          h(
            Field,
            { label: '独立 HTTP 服务', hint: '默认只监听 127.0.0.1；修改监听地址或端口需重启 DSH 后生效。' },
            h(Switch, {
              checked: httpEnabled,
              label: '独立 HTTP 服务',
              onChange: (v) => set('httpEnabled', v),
            }),
          ),
          h(
            Reveal,
            { open: httpEnabled },
            h(
              'div',
              null,
              h(
                Field,
                { label: '监听地址与端口', hint: '手机与电脑在同一局域网时，可填 0.0.0.0 并设置访问令牌。' },
                h(
                  'div',
                  { className: 'evo-inline-fields' },
                  h(
                    'label',
                    { className: 'evo-num-group' },
                    h('span', { className: 'evo-num-label' }, '地址'),
                    h('input', {
                      type: 'text',
                      className: 'evo-input',
                      style: { width: '126px' },
                      placeholder: '127.0.0.1',
                      'aria-label': '监听地址',
                      value: draft.httpHost ?? '127.0.0.1',
                      onChange: (e) => set('httpHost', e.target.value),
                    }),
                  ),
                  h(
                    'label',
                    { className: 'evo-num-group' },
                    h('span', { className: 'evo-num-label' }, '端口'),
                    h(NumberInput, { ariaLabel: '监听端口', value: draft.httpPort ?? 18890, min: 0, max: 65535, onChange: (v) => set('httpPort', v) }),
                  ),
                ),
              ),
              h(
                Field,
                {
                  label: '访问令牌',
                  hint: needsTokenError
                    ? '当前是非本机回环地址，必须设置令牌后才能保存与启动。'
                    : draft.httpTokenSet
                      ? '已设置。留空保存不会修改；输入新值或重新生成才会替换。'
                      : '本机回环可选；对外监听时必填。',
                },
                h(
                  'div',
                  { className: 'evo-inline-fields' },
                  h('input', {
                    type: showToken ? 'text' : PASSWORD_INPUT_TYPE,
                    className: `evo-input evo-input-token${needsTokenError ? ' is-invalid' : ''}`,
                    'aria-label': '访问令牌',
                    placeholder: draft.httpTokenSet ? '已设置（留空不修改）' : '输入或自动生成令牌',
                    value: tokenDraft,
                    autoComplete: 'new-' + PASSWORD_INPUT_TYPE,
                    onChange: (e) => { editSeqRef.current += 1; setTokenDraft(e.target.value); setDirty(true); },
                  }),
                  tokenDraft
                    ? h(IconButton, {
                        name: 'eye',
                        label: showToken ? '隐藏令牌' : '显示令牌',
                        active: showToken,
                        onClick: () => setShowToken((v) => !v),
                      })
                    : null,
                  h(
                    Button,
                    { variant: 'ghost', size: 'sm', icon: 'key', onClick: handleGenerateToken },
                    '生成令牌',
                  ),
                ),
              ),
              h(
                'div',
                { className: 'evo-url-bar' },
                h(SvgIcon, { name: 'shield', size: 13 }),
                h(
                  'span',
                  { className: 'evo-url-text evo-mono' },
                  mobileUrlBase,
                  isWildcardHost ? '（把尖括号换成电脑局域网 IP）' : '',
                ),
                typeof navigator !== 'undefined' && navigator.clipboard
                  ? h(
                      Button,
                      {
                        variant: 'ghost',
                        size: 'sm',
                        icon: copiedUrl ? 'check' : 'copy',
                        className: copiedUrl ? 'evo-copy-ok' : '',
                        onClick: handleCopyUrl,
                      },
                      copiedUrl ? '已复制' : '复制',
                    )
                  : null,
              ),
            ),
          ),
          h(
            Reveal,
            { open: !httpEnabled },
            h('div', { className: 'evo-hint-line' }, h(SvgIcon, { name: 'shield', size: 13 }), '关闭后手机 PWA 不可访问；桌面工作台不受影响。'),
          ),
        ),
        h(
          'div',
          { className: `evo-settings-foot${dirty ? ' is-dirty' : ''}` },
          h(
            'span',
            { className: 'evo-kicker' },
            needsTokenError
              ? '请先点击「生成令牌」或填回 127.0.0.1 再保存'
              : dirty
                ? '有未保存的更改'
                : compact
                  ? '所有参数已同步'
                  : `技能目录：${config.skillsRoot || '~/.dsh/skills'}`,
          ),
          h(
            'div',
            { className: 'evo-settings-foot-actions' },
            dirty
              ? h(
                  React.Fragment,
                  null,
                  h(Button, { variant: 'ghost', size: 'sm', disabled: isBusy, onClick: revert }, '撤销更改'),
                  h(
                    Button,
                    { variant: 'primary', size: 'sm', icon: 'check', loading: isBusy, disabled: needsTokenError, onClick: save },
                    '保存更改',
                  ),
                )
              : null,
          ),
        ),
      );
    }

    // ---------- 8. 主工作台 ----------
    function EvolutionPanel({ variant = 'page' }) {
      const { data, error, loading, refreshing, reload } = useSnapshot();
      const [view, setView] = useState('home');
      const [viewDir, setViewDir] = useState(0);
      const [busyKey, setBusyKey] = useState(null);
      const [toast, setToast] = useState(null);
      const [fallbackPlan, setFallbackPlan] = useState(null);
      const [skillQuery, setSkillQuery] = useState('');
      const [skillFilter, setSkillFilter] = useState('all');
      const [consolidationPlan, setConsolidationPlan] = useState(null);
      const [autoOpen, setAutoOpen] = useState(null);
      const [leavingMap, setLeavingMap] = useState({});
      const [restoredMap, setRestoredMap] = useState({});
      const tabNavRef = useRef(null);
      const tabBtnRefs = useRef({});
      const [indicatorStyle, setIndicatorStyle] = useState(null);
      const [indicatorReady, setIndicatorReady] = useState(false);
      const animatedViewsRef = useRef({});
      const toastSeqRef = useRef(1);
      const busyRef = useRef(false);
      const restoredTimersRef = useRef({});
      const switchViewRef = useRef(null);

      useEffect(() => () => {
        const timers = restoredTimersRef.current || {};
        for (const k of Object.keys(timers)) {
          clearTimeout(timers[k]);
        }
        restoredTimersRef.current = {};
      }, []);

      const pushToast = useCallback((next) => {
        if (!next) {
          setToast(null);
          return;
        }
        setToast({ ...next, id: toastSeqRef.current++ });
      }, []);

      const markRestored = useCallback((names) => {
        const list = Array.isArray(names) ? names : [names];
        const valid = list.filter(Boolean);
        if (!valid.length) return;
        setRestoredMap((prev) => {
          const next = { ...prev };
          for (const n of valid) next[n] = true;
          return next;
        });
        for (const n of valid) {
          if (restoredTimersRef.current[n]) clearTimeout(restoredTimersRef.current[n]);
          restoredTimersRef.current[n] = setTimeout(() => {
            delete restoredTimersRef.current[n];
            setRestoredMap((prev) => {
              if (!prev[n]) return prev;
              const next = { ...prev };
              delete next[n];
              return next;
            });
          }, 2400);
        }
      }, []);

      const animateLeaveThen = useCallback(async (names, kind) => {
        const list = (Array.isArray(names) ? names : [names]).filter(Boolean);
        if (!list.length || prefersReducedMotion()) return;
        setLeavingMap((prev) => {
          const next = { ...prev };
          for (const n of list) next[n] = kind;
          return next;
        });
        await new Promise((resolve) => setTimeout(resolve, 210));
      }, []);

      const clearLeaving = useCallback((names) => {
        const list = (Array.isArray(names) ? names : [names]).filter(Boolean);
        if (!list.length) return;
        setLeavingMap((prev) => {
          const next = { ...prev };
          for (const n of list) delete next[n];
          return next;
        });
      }, []);

      const act = useCallback(
        async (key, fn, okMsg, undo, leaveSpec = null) => {
          if (busyRef.current) return null;
          busyRef.current = true;
          setBusyKey(key);
          EvolutionStore.pausePolling();
          try {
            const res = await fn();
            if (leaveSpec && leaveSpec.names?.length) {
              await animateLeaveThen(leaveSpec.names, leaveSpec.kind);
            }
            await reload({ force: true });
            const message = typeof okMsg === 'function' ? okMsg(res) : okMsg;
            if (message) pushToast({ message, tone: 'ok', action: undo ? undo(res) : null });
            return res;
          } catch (e) {
            pushToast({ message: friendlyError(e), tone: 'err' });
            return null;
          } finally {
            if (leaveSpec && leaveSpec.names?.length) clearLeaving(leaveSpec.names);
            EvolutionStore.resumePolling();
            busyRef.current = false;
            setBusyKey(null);
          }
        },
        [reload, pushToast, animateLeaveThen, clearLeaving],
      );

      const config = data?.config ?? {};
      const stats = data?.stats ?? { skills: 0, agentCreated: 0, drafts: 0, ledger: 0, candidates: 0, byState: {} };
      const drafts = data?.drafts ?? [];
      const skills = data?.skills ?? [];
      const ledger = data?.recentLedger ?? [];
      const unmanaged = data?.unmanaged ?? [];
      const lastReview = data?.lastReview ?? null;
      const hasData = drafts.length > 0 || skills.length > 0 || ledger.length > 0;
      const dataLoaded = Boolean(data);
      const draftKey = drafts.map((d) => d.name).join('|');

      // 优先使用 /status 直出的 tidyPlan（零闪烁、零二次请求）；仅在旧后端未附带时回退请求 /tidy
      const hasInlinePlan = data && Object.prototype.hasOwnProperty.call(data, 'tidyPlan');
      useEffect(() => {
        if (hasInlinePlan || !drafts.length) {
          setFallbackPlan(null);
          return undefined;
        }
        let cancelled = false;
        api('/tidy', { method: 'POST', body: JSON.stringify({ dryRun: true }) })
          .then((r) => { if (!cancelled) setFallbackPlan(r.plan || null); })
          .catch(() => {});
        return () => { cancelled = true; };
      }, [hasInlinePlan, draftKey]);

      const plan = hasInlinePlan ? data.tidyPlan : fallbackPlan;

      const tabs = [{ id: 'home', label: '概览' }];
      if (stats.drafts > 0) tabs.push({ id: 'drafts', label: '待审', count: stats.drafts });
      if (stats.skills > 0) tabs.push({ id: 'skills', label: '技能库', count: stats.skills });
      if (stats.ledger > 0) tabs.push({ id: 'ledger', label: '账本', count: stats.ledger });
      tabs.push({ id: 'settings', label: '参数' });
      const tabKey = tabs.map((t) => t.id).join('|');
      const activeIndex = Math.max(0, tabs.findIndex((t) => t.id === view));

      const switchView = useCallback(
        (nextId) => {
          if (nextId === view) return;
          const nextIdx = tabs.findIndex((t) => t.id === nextId);
          setViewDir(nextIdx >= 0 ? (nextIdx > activeIndex ? 1 : -1) : 0);
          setView(nextId);
        },
        [view, tabs, activeIndex],
      );
      switchViewRef.current = switchView;

      useEffect(() => {
        if (!tabs.some((t) => t.id === view)) {
          setViewDir(-1);
          setView('home');
        }
      }, [tabKey, view]);

      // 精确测量激活标签页位置与宽度，等待真实 DOM 挂载后附着 ResizeObserver；首次测量直落不闪跳
      useLayoutEffect(() => {
        if (typeof window === 'undefined' || !dataLoaded) return undefined;
        let rafId = null;
        const measure = () => {
          const nav = tabNavRef.current;
          const btn = tabBtnRefs.current[view];
          if (!nav || !btn) return;
          const x = btn.offsetLeft;
          const w = btn.offsetWidth;
          if (w > 0) {
            setIndicatorStyle({ transform: `translate3d(${x}px, 0, 0)`, width: `${w}px` });
            if (!indicatorReady && typeof requestAnimationFrame === 'function') {
              rafId = requestAnimationFrame(() => setIndicatorReady(true));
            }
          }
        };
        measure();
        if (typeof ResizeObserver !== 'undefined' && tabNavRef.current) {
          const ro = new ResizeObserver(measure);
          ro.observe(tabNavRef.current);
          return () => {
            if (rafId !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
            ro.disconnect();
          };
        }
        window.addEventListener?.('resize', measure);
        return () => {
          if (rafId !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
          window.removeEventListener?.('resize', measure);
        };
      }, [view, tabKey, dataLoaded]);

      // 记录视图是否已经首次播放过入场错峰动画（数据到达后才标记），后续轮询绝不重播
      const shouldAnimateView = dataLoaded && !animatedViewsRef.current[view];
      useEffect(() => {
        if (dataLoaded) animatedViewsRef.current[view] = true;
      }, [view, dataLoaded]);

      const handleManualReview = () =>
        act(
          'manual-review',
          async () => {
            const r = await api('/review', { method: 'POST', body: '{}' });
            if (r?.detail?.ok === false || r?.result?.ok === false) {
              throw new Error(r?.detail?.error || r?.result?.error || '复盘执行失败');
            }
            return r;
          },
          (r) => {
            const target = r?.detail?.target || r?.result?.target;
            const written = r?.detail?.written?.length ?? r?.result?.written?.length;
            if (target && written !== 0) {
              return config.mode === 'apply'
                ? `复盘完成：已写入技能「${target}」`
                : `复盘完成：已生成草稿「${target}」`;
            }
            return '复盘完成：当前会话没有新的可复用技能信号';
          },
          (r) => {
            const target = r?.detail?.target || r?.result?.target;
            const written = r?.detail?.written?.length ?? r?.result?.written?.length;
            if (!target || written === 0) return null;
            return config.mode === 'apply'
              ? { label: '查看技能库', onClick: () => switchViewRef.current?.('skills') }
              : { label: '去审阅', onClick: () => switchViewRef.current?.('drafts') };
          },
        );

      const handleRefine = (name, comment) =>
        act(
          `refine:${name}`,
          () => api('/refine-draft', { method: 'POST', body: JSON.stringify({ name, comment }) }),
          (r) => `AI 已按批示修订「${name}」${r?.aiAnalysis ? `：${r.aiAnalysis}` : ''}`,
        );

      const handlePromote = (name, comment = '', evolveWithComment = false, replaceExisting = false) =>
        act(
          `draft:${name}`,
          () => api('/promote', { method: 'POST', body: JSON.stringify({ name, comment, evolveWithComment, replaceExisting }) }),
          replaceExisting ? `已替换「${name}」正文` : `已采纳「${name}」`,
          () => ({ label: '查看账本', onClick: () => switchViewRef.current?.('ledger') }),
          { names: [name], kind: 'approve' },
        );

      const handleDiscard = (name, comment = '') =>
        act(
          `draft:${name}`,
          () => api('/discard', { method: 'POST', body: JSON.stringify({ name, comment }) }),
          `已驳回并归档「${name}」`,
          (r) =>
            r?.entryId
              ? {
                  label: '撤销',
                  onClick: () =>
                    act(
                      'restore',
                      async () => {
                        const res = await api('/restore-draft', { method: 'POST', body: JSON.stringify({ id: r.entryId }) });
                        markRestored(name);
                        return res;
                      },
                      `已恢复草稿「${name}」`,
                    ),
                }
              : null,
          { names: [name], kind: 'discard' },
        );

      const handlePromoteBatch = (names, comment) =>
        act(
          'batch',
          () => api('/promote-batch', { method: 'POST', body: JSON.stringify({ names, comment }) }),
          (r) =>
            r?.errors?.length
              ? `已采纳 ${r.promoted?.length || 0} 份；${r.errors.length} 份未处理`
              : `已采纳本组 ${names.length} 份草稿`,
          () => ({ label: '查看账本', onClick: () => switchViewRef.current?.('ledger') }),
          { names, kind: 'approve' },
        );

      const handleTidyAuto = () => {
        const names = (plan?.autoPromote || []).map((i) => i.name);
        return act(
          'tidy-auto',
          () => api('/tidy', { method: 'POST', body: JSON.stringify({ dryRun: false, only: 'auto' }) }),
          (r) => {
            const done = Array.isArray(r?.promoted) ? r.promoted.length : names.length;
            const errCnt = Array.isArray(r?.errors) ? r.errors.length : 0;
            return errCnt ? `已采纳 ${done} 份升级；${errCnt} 份未处理` : `已采纳 ${done} 份同名升级`;
          },
          () => ({ label: '查看账本', onClick: () => switchViewRef.current?.('ledger') }),
          { names, kind: 'approve' },
        );
      };

      const handlePromoteAnchor = (name, anchor) =>
        act(
          `draft:${name}`,
          () => api('/promote-anchor', { method: 'POST', body: JSON.stringify({ name, anchor, comment: 'Tidy 升级' }) }),
          `已将「${name}」升级进「${anchor}」`,
          () => ({ label: '查看账本', onClick: () => switchViewRef.current?.('ledger') }),
          { names: [name], kind: 'approve' },
        );

      const handleTidyCleanup = () => {
        const junkNames = [...(plan?.corrupt || []), ...(plan?.autoDrop || [])].map((i) => i.name);
        return act(
          'tidy-cleanup',
          () => api('/tidy', { method: 'POST', body: JSON.stringify({ dryRun: false, only: 'cleanup' }) }),
          (r) => {
            const done = Array.isArray(r?.discarded) ? r.discarded.length : junkNames.length;
            const errCnt = Array.isArray(r?.errors) ? r.errors.length : 0;
            return errCnt ? `已归档 ${done} 份无效草稿；${errCnt} 份未处理` : `已将 ${done} 份无效草稿移入归档`;
          },
          (r) => {
            const ids = Array.isArray(r?.discardedEntryIds) ? r.discardedEntryIds : [];
            const restoredNames = Array.isArray(r?.discarded) ? r.discarded : junkNames;
            if (!ids.length) return { label: '查看账本', onClick: () => switchViewRef.current?.('ledger') };
            return {
              label: '撤销',
              onClick: () =>
                act(
                  'restore-batch',
                  async () => {
                    for (const id of ids) {
                      await api('/restore-draft', { method: 'POST', body: JSON.stringify({ id }) });
                    }
                    markRestored(restoredNames);
                    return { ok: true };
                  },
                  `已恢复 ${ids.length} 份草稿`,
                ),
            };
          },
          { names: junkNames, kind: 'discard' },
        );
      };

      const handleRollback = (id, target) =>
        act(
          `rb:${id}`,
          () => api('/rollback', { method: 'POST', body: JSON.stringify({ id }) }),
          `已回滚「${target}」`,
        );

      const handleRestore = (id, target) =>
        act(
          `restore:${id}`,
          async () => {
            const res = await api('/restore-draft', { method: 'POST', body: JSON.stringify({ id }) });
            markRestored(target);
            return res;
          },
          `已恢复草稿「${target}」`,
          () => ({ label: '去审阅', onClick: () => switchViewRef.current?.('drafts') }),
        );

      const handlePin = (name, pinned) =>
        act(
          `skill:${name}`,
          () => api('/pin', { method: 'POST', body: JSON.stringify({ name, pinned }) }),
          pinned ? `已固定「${name}」` : `已取消固定「${name}」`,
          () => ({
            label: '撤销',
            onClick: () =>
              act(
                `skill:${name}`,
                () => api('/pin', { method: 'POST', body: JSON.stringify({ name, pinned: !pinned }) }),
                pinned ? '已取消固定' : '已固定',
              ),
          }),
        );

      const handleAdopt = (name) =>
        act(
          `skill:${name}`,
          () => api('/adopt', { method: 'POST', body: JSON.stringify({ name }) }),
          `已将「${name}」计入使用统计`,
          () => ({
            label: '撤销',
            onClick: () =>
              act(
                `skill:${name}`,
                () => api('/disown', { method: 'POST', body: JSON.stringify({ name }) }),
                `已取消统计「${name}」`,
              ),
          }),
        );

      const handleDisown = (name) =>
        act(
          `skill:${name}`,
          () => api('/disown', { method: 'POST', body: JSON.stringify({ name }) }),
          `已脱离纳管「${name}」`,
          () => ({
            label: '撤销',
            onClick: () =>
              act(
                `skill:${name}`,
                () => api('/adopt', { method: 'POST', body: JSON.stringify({ name }) }),
                `已重新纳入「${name}」`,
              ),
          }),
        );

      const handleEnableToggle = (enableNext) =>
        act(
          'enable',
          () => api('/config', { method: 'POST', body: JSON.stringify({ enabled: enableNext }) }),
          enableNext ? '已开启 DSH 进化，下一回合结束后开始复盘' : '已暂停后台自动复盘',
          () => ({
            label: '撤销',
            onClick: () =>
              act(
                'enable',
                () => api('/config', { method: 'POST', body: JSON.stringify({ enabled: !enableNext }) }),
                enableNext ? '已恢复暂停' : '已重新开启',
              ),
          }),
        );

      const handleSaveConfig = (next) =>
        act(
          'save-config',
          () => api('/config', { method: 'POST', body: JSON.stringify(next) }),
          (r) => (r?.restartRequired ? '配置已保存；监听地址或端口变更需重启 DSH 生效' : '配置已保存'),
        );

      const handlePreviewConsolidate = () =>
        act(
          'consolidate-preview',
          async () => {
            const r = await api('/consolidate', { method: 'POST', body: JSON.stringify({ dryRun: true }) });
            setConsolidationPlan(r);
            return r;
          },
          (r) => (r?.skipped ? `建伞分析：${r.reason}` : `已生成 ${(r?.planned || []).length} 项合并预览`),
        );

      const handleApplyConsolidate = () =>
        act(
          'consolidate-apply',
          async () => {
            const r = await api('/consolidate', { method: 'POST', body: JSON.stringify({ dryRun: false }) });
            setConsolidationPlan(r);
            return r;
          },
          (r) => `已执行建伞合并：${(r?.done || []).length} 项变更已记入账本`,
          () => ({ label: '查看账本', onClick: () => switchViewRef.current?.('ledger') }),
        );

      if (loading && !data) {
        return h(
          'div',
          { className: 'evo-page' },
          h(
            'div',
            { className: 'evo-page-inner' },
            h('div', { className: 'evo-skeleton evo-skeleton-head' }),
            h('div', { className: 'evo-skeleton' }),
            h('div', { className: 'evo-skeleton' }),
          ),
        );
      }
      if (error && !data) {
        return h(
          'div',
          { className: 'evo-page' },
          h(
            'div',
            { className: 'evo-page-inner' },
            h(Empty, {
              icon: 'alert',
              title: '连接失败',
              children: error,
              action: h(Button, { variant: 'primary', onClick: () => reload({ manual: true, force: true }) }, '重试连接'),
            }),
          ),
        );
      }

      const heartbeatText = lastReview?.ts
        ? new Date(lastReview.ts).toLocaleTimeString('zh-CN', { hour12: false })
        : '';
      const heartbeatSub = lastReview?.lastSaved?.target
        ? `最近产出「${lastReview.lastSaved.target}」`
        : lastReview?.status
          ? UI_CONTRACT.reviewStatusLabels[lastReview.status] || lastReview.status
          : '';

      const availableStates = [
        ['active', '活跃', stats.byState?.active || 0],
        ['stale', '陈旧', stats.byState?.stale || 0],
        ['archived', '归档', stats.byState?.archived || 0],
      ].filter(([, , count]) => count > 0);

      const effectiveFilter = skillFilter !== 'all' && !availableStates.some(([id]) => id === skillFilter)
        ? 'all'
        : skillFilter;

      const showSkillToolbar = skills.length > 6;
      const filteredSkills = showSkillToolbar
        ? skills.filter((s) => {
            if (effectiveFilter !== 'all' && s.state !== effectiveFilter) return false;
            if (skillQuery.trim()) {
              const q = skillQuery.trim().toLowerCase();
              return s.name.toLowerCase().includes(q) || String(s.description || '').toLowerCase().includes(q);
            }
            return true;
          })
        : skills;

      const autoCount = plan?.autoPromote?.length || 0;
      const junkList = [...(plan?.corrupt || []), ...(plan?.autoDrop || [])];
      const junkCount = junkList.length;
      const multiGroups = (plan?.groups || []).filter((g) => (g.members || []).length > 1);
      const groupCount = multiGroups.length;
      const usedNames = new Set();
      for (const g of multiGroups) for (const n of g.members || []) usedNames.add(n);
      for (const a of plan?.autoPromote || []) usedNames.add(a.name);
      for (const c of junkList) usedNames.add(c.name);
      const ungrouped = drafts.filter((d) => !usedNames.has(d.name));

      const renderDraftQueue = (limit = null) => {
        const individual = ungrouped.slice(0, limit ?? ungrouped.length);
        return h(
          React.Fragment,
          null,
          autoCount
            ? h(
                'section',
                { className: `evo-tidy-group evo-tidy-group-auto${shouldAnimateView ? ' evo-enter' : ''}` },
                h(
                  'div',
                  { className: 'evo-tidy-group-head' },
                  h(
                    'div',
                    null,
                    h('div', { className: 'evo-tidy-group-name' }, '同名升级'),
                    h('div', { className: 'evo-tidy-group-reason' }, '这些草稿对应已有 AI 技能，可直接升级；旧版本会存入账本。'),
                  ),
                  h(Badge, { tone: 'info' }, h(AnimatedNumber, { value: autoCount, suffix: ' 份' })),
                ),
                h(
                  'div',
                  { className: 'evo-tidy-members' },
                  (plan.autoPromote || []).map((item) => {
                    const draft = drafts.find((d) => d.name === item.name);
                    if (!draft) return null;
                    const isOpen = autoOpen === item.name;
                    const leavingKind = leavingMap[item.name] || '';
                    const isRestored = Boolean(restoredMap[item.name]);
                    return h(
                      'div',
                      {
                        key: item.name,
                        className: `evo-collapse-wrap${leavingKind ? ` is-leaving is-leaving-${leavingKind}` : ''}`,
                      },
                      h(
                        'div',
                        { className: 'evo-collapse-inner' },
                        h(
                          'div',
                          { className: `evo-tidy-member-block${isRestored ? ' is-restored' : ''}` },
                          h(
                            'div',
                            { className: 'evo-tidy-member' },
                            h(
                              'button',
                              {
                                type: 'button',
                                className: 'evo-tidy-member-main',
                                'aria-expanded': isOpen ? 'true' : 'false',
                                onClick: () => setAutoOpen((v) => (v === item.name ? null : item.name)),
                              },
                              h('span', { className: 'evo-tidy-member-name' }, draft.briefing?.titleZh || item.name),
                              h('span', { className: 'evo-tidy-member-desc' }, item.reason || '同名补丁'),
                            ),
                            h(
                              'div',
                              { className: 'evo-member-actions' },
                              h(
                                Button,
                                {
                                  variant: 'primary',
                                  size: 'sm',
                                  icon: 'check',
                                  loading: busyKey === `draft:${item.name}`,
                                  onClick: () => handlePromoteAnchor(item.name, item.anchor),
                                },
                                '升级',
                              ),
                              h(
                                Button,
                                {
                                  variant: 'ghost',
                                  size: 'sm',
                                  iconRight: 'chevron',
                                  className: isOpen ? 'evo-toggle-open' : '',
                                  onClick: () => setAutoOpen((v) => (v === item.name ? null : item.name)),
                                },
                                isOpen ? '收起' : '审阅',
                              ),
                              h(
                                Button,
                                {
                                  variant: 'danger',
                                  size: 'sm',
                                  icon: 'x',
                                  confirm: true,
                                  confirmLabel: '确认驳回',
                                  confirmHint: '草稿会移入归档区，可撤销',
                                  disabled: busyKey === `draft:${item.name}`,
                                  onClick: () => handleDiscard(item.name, ''),
                                },
                                '驳回',
                              ),
                            ),
                          ),
                          // 常驻 Reveal，开合均平滑
                          h(
                            Reveal,
                            { open: isOpen },
                            h(
                              'div',
                              { className: 'evo-tidy-expanded' },
                              h(DraftCard, {
                                draft,
                                autoAnchor: item.anchor || draft.name,
                                busyKey,
                                previewOnly: true,
                                onPromote: handlePromote,
                                onPromoteAnchor: handlePromoteAnchor,
                                onRefine: handleRefine,
                                onDiscard: handleDiscard,
                              }),
                            ),
                          ),
                        ),
                      ),
                    );
                  }),
                ),
                autoCount >= 2
                  ? h(
                      'div',
                      { className: 'evo-tidy-group-actions' },
                      h(Button, { variant: 'primary', size: 'sm', icon: 'check', loading: busyKey === 'tidy-auto', onClick: handleTidyAuto }, `全部采纳升级 · ${autoCount} 份`),
                      h('span', { className: 'evo-kicker' }, '逐份升级或一次处理；旧版本都会入账本'),
                    )
                  : null,
              )
            : null,
          multiGroups.map((g, i) =>
            h(TidyGroup, {
              key: g.themeId || g.theme || `group-${i}`,
              group: g,
              drafts,
              busyKey,
              leavingMap,
              restoredMap,
              onPromote: handlePromote,
              onPromoteBatch: handlePromoteBatch,
              onDiscard: handleDiscard,
              onRefine: handleRefine,
              delay: Math.min(i + 1, 4) * 28,
              animateEntrance: shouldAnimateView,
            }),
          ),
          individual.length && (autoCount || junkCount || multiGroups.length)
            ? h(
                'div',
                { className: 'evo-subhead' },
                h('span', { className: 'evo-subhead-title' }, '其他待审'),
                h('span', { className: 'evo-count' }, h(AnimatedNumber, { value: ungrouped.length })),
              )
            : null,
          individual.map((d, i) =>
            h(DraftCard, {
              key: d.name,
              draft: d,
              busyKey,
              leavingKind: leavingMap[d.name] || '',
              isRestored: Boolean(restoredMap[d.name]),
              onPromote: handlePromote,
              onRefine: handleRefine,
              onDiscard: handleDiscard,
              delay: Math.min(i + 1, 4) * 28,
              animateEntrance: shouldAnimateView,
            }),
          ),
          junkCount
            ? h(
                'section',
                { className: 'evo-tidy-group' },
                h(
                  'div',
                  { className: 'evo-tidy-group-head' },
                  h(
                    'div',
                    null,
                    h('div', { className: 'evo-tidy-group-name' }, '无效草稿'),
                    h('div', { className: 'evo-tidy-group-reason' }, '缺少正文或内容过短；移入归档区，不删除且可撤销。'),
                  ),
                  h(Badge, null, h(AnimatedNumber, { value: junkCount, suffix: ' 份' })),
                ),
                h(
                  'div',
                  { className: 'evo-tidy-members' },
                  junkList.map((item) => {
                    const leavingKind = leavingMap[item.name] || '';
                    return h(
                      'div',
                      { key: item.name, className: `evo-collapse-wrap${leavingKind ? ` is-leaving is-leaving-${leavingKind}` : ''}` },
                      h(
                        'div',
                        { className: 'evo-collapse-inner' },
                        h(
                          'div',
                          { className: 'evo-tidy-member' },
                          h(
                            'div',
                            { className: 'evo-tidy-member-main evo-tidy-member-static' },
                            h('span', { className: 'evo-tidy-member-name' }, item.name),
                            h('span', { className: 'evo-tidy-member-desc' }, item.reason || '无效草稿'),
                          ),
                        ),
                      ),
                    );
                  }),
                ),
                h(
                  'div',
                  { className: 'evo-tidy-group-actions' },
                  h(
                    Button,
                    {
                      variant: 'ghost',
                      size: 'sm',
                      icon: 'archive',
                      loading: busyKey === 'tidy-cleanup',
                      confirm: true,
                      confirmLabel: '确认清理',
                      confirmHint: '移入 .archive 并记账，不物理删除，可撤销',
                      onClick: handleTidyCleanup,
                    },
                    '清理到归档',
                  ),
                ),
              )
            : null,
        );
      };

      // 设置页插槽：只保留引擎参数与手机访问，不放审阅工作台；Toast 置于 .evo-page 内以继承全部 CSS 变量。
      if (variant === 'settings') {
        return h(
          'div',
          { className: 'evo-page evo-page-settings' },
          h(
            'div',
            { className: 'evo-page-inner' },
            h(
              'header',
              { className: 'evo-page-head' },
              h(
                'div',
                null,
                h('h1', { className: 'evo-page-title' }, 'DSH 进化'),
                h('p', { className: 'evo-page-lead' }, '回合结束后自动复盘，把可复用的流程整理成技能草稿；审阅与入库在侧栏「DSH 进化」中完成。'),
              ),
              h(Badge, { tone: config.enabled ? 'ok' : '' }, config.enabled ? '运行中' : '已停用'),
            ),
            h(SettingsPanel, {
              config,
              busyKey,
              compact: true,
              onSave: handleSaveConfig,
            }),
          ),
          h(Toast, { toast, onClose: () => pushToast(null), onAction: (a) => a.onClick?.() }),
        );
      }

      const header = h(
        'header',
        { className: 'evo-page-head' },
        h(
          'div',
          { className: 'evo-page-head-main' },
          h('h1', { className: 'evo-page-title' }, 'DSH 进化'),
          h(
            'p',
            { className: 'evo-page-lead' },
            config.enabled
              ? '回合结束后自动整理可复用流程与防坑规则，一键采纳，按需批示。'
              : '开启后只在回合结束时只读复盘，把可复用的流程整理成草稿。',
          ),
        ),
        h(
          'div',
          { className: 'evo-head-actions' },
          config.enabled
            ? h(
                Button,
                { variant: 'primary', size: 'sm', icon: 'play', loading: busyKey === 'manual-review', onClick: handleManualReview },
                busyKey === 'manual-review' ? '正在复盘…' : '立即复盘',
              )
            : null,
          h(RefreshButton, { refreshing, onClick: () => reload({ manual: true, force: true }) }),
        ),
      );

      const statusLine = config.enabled
        ? h(
            'div',
            { className: 'evo-statusline' },
            h('span', { className: 'evo-status-dot', 'aria-hidden': 'true' }),
            h('span', null, '运行中'),
            h('span', { className: 'evo-sep' }, '·'),
            h('span', null, config.mode === 'apply' ? '直接落盘' : '草稿审阅'),
            h('span', { className: 'evo-sep' }, '·'),
            h('span', null, `每 ${config.minTurnsBetween ?? 1} 回合 / ${config.minMinutesBetween ?? 2} 分钟最多一次`),
            heartbeatText
              ? h(
                  React.Fragment,
                  null,
                  h('span', { className: 'evo-sep' }, '·'),
                  h('span', null, `上次复盘 ${heartbeatText}`),
                )
              : null,
            error
              ? h(
                  'button',
                  { type: 'button', className: 'evo-status-err', onClick: () => reload({ manual: true, force: true }) },
                  '同步中断 · 重试',
                )
              : stats.drafts > 0 && view !== 'home' && view !== 'drafts'
                ? h('button', { type: 'button', className: 'evo-status-link', onClick: () => switchView('drafts') }, `${stats.drafts} 份待审 →`)
                : null,
          )
        : error
          ? h(
              'div',
              { className: 'evo-statusline' },
              h('button', { type: 'button', className: 'evo-status-err', onClick: () => reload({ manual: true, force: true }) }, '同步中断 · 点击重试'),
            )
          : null;

      const pausedBanner = !config.enabled && hasData
        ? h(
            'div',
            { className: 'evo-paused-bar' },
            h(SvgIcon, { name: 'pause', size: 15 }),
            h(
              'div',
              { className: 'evo-paused-text' },
              h('strong', null, '后台自动复盘已暂停'),
              h('span', null, ' 已有草稿、技能与账本仍可正常审阅和回滚。'),
            ),
            h(
              Button,
              { variant: 'primary', size: 'sm', icon: 'play', loading: busyKey === 'enable', onClick: () => handleEnableToggle(true) },
              '重新开启',
            ),
          )
        : null;

      const onboarding = h(
        'section',
        { className: 'evo-onboarding' },
        h('div', { className: 'evo-onboarding-icon' }, h(SvgIcon, { name: 'spark', size: 24 })),
        h('h2', { className: 'evo-onboarding-title' }, '把每次踩坑，变成下一次的本能'),
        h(
          'p',
          { className: 'evo-onboarding-lead' },
          '回合结束后，DSH 进化会只读复盘这次会话，把可复用的流程整理成技能草稿。你只需要决定收不收。',
        ),
        h(
          'ul',
          { className: 'evo-onboarding-list' },
          ['只读复盘，不改正式技能库', '先草稿，后入库；采纳才生效', '每次写入都有账本，可单条回滚'].map((text) =>
            h('li', { key: text }, h(SvgIcon, { name: 'check', size: 14 }), h('span', null, text)),
          ),
        ),
        h(
          'div',
          { className: 'evo-onboarding-actions' },
          h(
            Button,
            {
              variant: 'primary',
              icon: 'play',
              loading: busyKey === 'enable',
              onClick: () => handleEnableToggle(true),
            },
            '开启 DSH 进化',
          ),
          h(Button, { variant: 'ghost', onClick: () => switchView('settings') }, '先看参数'),
        ),
        h(
          'p',
          { className: 'evo-onboarding-fine' },
          `开启后会把最近 ${config.maxMessages || 24} 条消息（最多 ${config.maxChars || 24000} 字符）发给当前会话模型做复盘。默认只写 ${config.skillsRoot || '~/.dsh/skills'}/.staging，确认后才进正式库。`,
        ),
      );

      const home = !config.enabled && !hasData
        ? onboarding
        : h(
            React.Fragment,
            null,
            pausedBanner,
            drafts.length
              ? h(
                  'section',
                  { className: 'evo-sec' },
                  h(
                    'div',
                    { className: 'evo-sec-head' },
                    h('h2', { className: 'evo-sec-title' }, '待你决定'),
                    h('span', { className: 'evo-count' }, h(AnimatedNumber, { value: drafts.length, suffix: ' 份' })),
                    autoCount || junkCount || groupCount
                      ? h(
                          'span',
                          { className: 'evo-kicker evo-sec-hint' },
                          [
                            autoCount ? `${autoCount} 份同名升级` : null,
                            groupCount ? `${groupCount} 组同类` : null,
                            junkCount ? `${junkCount} 份无效` : null,
                          ].filter(Boolean).join(' · '),
                        )
                      : null,
                    ungrouped.length > 3
                      ? h(
                          'button',
                          { type: 'button', className: 'evo-more', onClick: () => switchView('drafts') },
                          `查看其余 ${ungrouped.length - 3} 份`,
                          h(SvgIcon, { name: 'arrowRight', size: 13 }),
                        )
                      : null,
                  ),
                  renderDraftQueue(3),
                )
              : h(
                  'section',
                  { className: 'evo-sec' },
                  h(Empty, {
                    icon: 'check',
                    title: '暂时没有新草稿',
                    children: heartbeatSub || (config.enabled ? '下一回合结束后会自动复盘；也可以现在手动跑一次。' : '开启自动复盘后，回合结束会自动沉淀可复用技能草稿。'),
                    action: config.enabled
                      ? h(
                          Button,
                          { variant: 'primary', size: 'sm', icon: 'play', loading: busyKey === 'manual-review', onClick: handleManualReview },
                          '立即复盘当前会话',
                        )
                      : null,
                  }),
                ),
            ledger.length
              ? h(
                  'section',
                  { className: 'evo-sec' },
                  h(
                    'div',
                    { className: 'evo-sec-head' },
                    h('h2', { className: 'evo-sec-title' }, '最近变动'),
                    ledger.length > 3
                      ? h('button', { type: 'button', className: 'evo-more', onClick: () => switchView('ledger') }, '查看全部账本', h(SvgIcon, { name: 'arrowRight', size: 13 }))
                      : null,
                  ),
                  h(
                    'div',
                    { className: 'evo-list' },
                    ledger.slice(0, 3).map((e) =>
                      h(LedgerRow, { key: e.id, entry: e, busyKey, onRollback: handleRollback, onRestore: handleRestore }),
                    ),
                  ),
                )
              : null,
          );

      const draftsView = h(
        'section',
        { className: 'evo-sec' },
        h(
          'div',
          { className: 'evo-sec-head' },
          h('h2', { className: 'evo-sec-title' }, '待审草稿'),
          h('span', { className: 'evo-count' }, h(AnimatedNumber, { value: drafts.length, suffix: ' 份' })),
        ),
        drafts.length
          ? renderDraftQueue()
          : h(Empty, {
              icon: 'check',
              title: '全部处理完毕',
              children: '暂存区已清空。下一回合结束后会自动复盘。',
              action: config.enabled
                ? h(Button, { variant: 'primary', size: 'sm', icon: 'play', loading: busyKey === 'manual-review', onClick: handleManualReview }, '立即复盘当前会话')
                : null,
            }),
      );

      const candidatesCount = stats.candidates ?? skills.filter((s) => !s.pinned && !s.protected).length;
      const skillsView = h(
        React.Fragment,
        null,
        candidatesCount >= 2
          ? h(
              'section',
              { className: 'evo-sec' },
              h(
                'div',
                { className: 'evo-sec-head' },
                h('h2', { className: 'evo-sec-title' }, '合并为大伞技能'),
                h(
                  'div',
                  { className: 'evo-sec-actions' },
                  h(
                    Button,
                    { variant: 'ghost', size: 'sm', loading: busyKey === 'consolidate-preview', onClick: handlePreviewConsolidate },
                    '预览合并计划',
                  ),
                  consolidationPlan?.planned?.length
                    ? h(
                        Button,
                        {
                          variant: 'default',
                          size: 'sm',
                          loading: busyKey === 'consolidate-apply',
                          confirm: true,
                          confirmLabel: '确认执行',
                          confirmHint: '被吸收的旧技能会移入 .archive 并记入账本，可回滚。',
                          onClick: handleApplyConsolidate,
                        },
                        '执行合并',
                      )
                    : null,
                ),
              ),
              consolidationPlan
                ? h(
                    'div',
                    { className: 'evo-plan-box evo-swap' },
                    h('div', null, consolidationPlan.skipped ? `已跳过：${consolidationPlan.reason}` : consolidationPlan.summary || `计划操作：${(consolidationPlan.planned || []).length} 项`),
                    (consolidationPlan.planned || []).map((p, i) => h('div', { key: i, className: 'evo-mono evo-muted' }, `· ${p}`)),
                  )
                : h('p', { className: 'evo-field-hint' }, '把多个重叠的窄技能合并成类级别大伞技能；被吸收的旧技能会归入 .archive 并记账。'),
            )
          : null,
        h(
          'section',
          { className: 'evo-sec' },
          h(
            'div',
            { className: 'evo-sec-head' },
            h('h2', { className: 'evo-sec-title' }, '正式技能库'),
            h('span', { className: 'evo-count' }, h(AnimatedNumber, { value: filteredSkills.length })),
          ),
          showSkillToolbar
            ? h(
                'div',
                { className: 'evo-toolbar' },
                h(
                  'div',
                  { className: 'evo-search' },
                  h(SvgIcon, { name: 'search', size: 14 }),
                  h('input', {
                    type: 'text',
                    'aria-label': '搜索技能',
                    placeholder: '搜索技能名称或描述…',
                    value: skillQuery,
                    onChange: (e) => setSkillQuery(e.target.value),
                    onKeyDown: (e) => {
                      if (e.key === 'Escape' && skillQuery) setSkillQuery('');
                    },
                  }),
                  skillQuery
                    ? h(
                        'button',
                        { type: 'button', className: 'evo-search-clear', onClick: () => setSkillQuery(''), 'aria-label': '清空搜索' },
                        h(SvgIcon, { name: 'x', size: 12 }),
                      )
                    : null,
                ),
                availableStates.length >= 2
                  ? h(
                      'div',
                      { className: 'evo-pills-row', style: { marginLeft: 'auto' } },
                      [['all', '全部', skills.length], ...availableStates].map(([id, label, count]) =>
                        h(
                          'button',
                          {
                            key: id,
                            type: 'button',
                            className: 'evo-pill',
                            'aria-pressed': effectiveFilter === id ? 'true' : 'false',
                            onClick: () => setSkillFilter(id),
                          },
                          `${label} ${count}`,
                        ),
                      ),
                    )
                  : null,
              )
            : null,
          filteredSkills.length
            ? h(
                'div',
                { className: 'evo-list' },
                filteredSkills.map((s) =>
                  h(SkillRow, {
                    key: s.name,
                    skill: s,
                    isUnmanaged: unmanaged.includes(s.name),
                    busyKey,
                    onPin: handlePin,
                    onAdopt: handleAdopt,
                    onDisown: handleDisown,
                  }),
                ),
              )
            : h(Empty, {
                icon: 'search',
                title: '没有匹配的技能',
                children: '试试换一个关键词，或清空当前筛选条件。',
                action: h(
                  Button,
                  { variant: 'ghost', size: 'sm', onClick: () => { setSkillQuery(''); setSkillFilter('all'); } },
                  '清空筛选',
                ),
              }),
        ),
      );

      const ledgerTotal = stats.ledger || ledger.length;
      const ledgerView = h(
        'section',
        { className: 'evo-sec' },
        h(
          'div',
          { className: 'evo-sec-head' },
          h('h2', { className: 'evo-sec-title' }, '变更账本'),
          h('span', { className: 'evo-count' }, h(AnimatedNumber, { value: ledgerTotal })),
          h(
            'span',
            { className: 'evo-kicker evo-sec-hint' },
            ledgerTotal > ledger.length
              ? `当前展示最近 ${ledger.length} 条（共 ${ledgerTotal} 条）· 支持单条回滚与恢复`
              : '每次变更均有快照，支持单条回滚与恢复',
          ),
        ),
        ledger.length
          ? h(
              'div',
              { className: 'evo-list' },
              ledger.map((e) => h(LedgerRow, { key: e.id, entry: e, busyKey, onRollback: handleRollback, onRestore: handleRestore })),
            )
          : h(Empty, { icon: 'clock', title: '账本还是空的', children: '每次采纳、回滚、归档都会留下可回滚的记录。' }),
      );

      const settingsView = h(
        'section',
        { className: 'evo-sec' },
        h('div', { className: 'evo-sec-head' }, h('h2', { className: 'evo-sec-title' }, '引擎参数')),
        h(SettingsPanel, {
          config,
          busyKey,
          onSave: handleSaveConfig,
        }),
      );

      const viewCls = viewDir > 0 ? 'evo-view evo-view-right' : viewDir < 0 ? 'evo-view evo-view-left' : 'evo-view';

      const handleTabKeyDown = (e) => {
        if (!tabs.length) return;
        let nextIdx = -1;
        if (e.key === 'ArrowRight') nextIdx = (activeIndex + 1) % tabs.length;
        else if (e.key === 'ArrowLeft') nextIdx = (activeIndex - 1 + tabs.length) % tabs.length;
        else if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = tabs.length - 1;
        if (nextIdx < 0) return;
        e.preventDefault();
        const targetTab = tabs[nextIdx];
        if (!targetTab) return;
        switchView(targetTab.id);
        tabBtnRefs.current[targetTab.id]?.focus?.();
      };

      return h(
        'div',
        { className: 'evo-page' },
        h(
          'div',
          { className: 'evo-page-inner' },
          header,
          statusLine,
          h(
            'nav',
            {
              ref: tabNavRef,
              className: 'evo-tabs',
              role: 'tablist',
              'aria-label': 'DSH 进化视图',
              onKeyDown: handleTabKeyDown,
              style: { '--evo-tab-count': tabs.length, '--evo-tab-index': activeIndex },
            },
            h('span', {
              className: `evo-tab-indicator${indicatorReady ? '' : ' no-anim'}`,
              style: indicatorStyle || undefined,
              'aria-hidden': 'true',
            }),
            tabs.map((tab) =>
              h(
                'button',
                {
                  key: tab.id,
                  id: `evo-tab-${tab.id}`,
                  ref: (el) => {
                    if (el) tabBtnRefs.current[tab.id] = el;
                    else delete tabBtnRefs.current[tab.id];
                  },
                  type: 'button',
                  role: 'tab',
                  className: 'evo-tab',
                  tabIndex: view === tab.id ? 0 : -1,
                  'aria-selected': view === tab.id ? 'true' : 'false',
                  'aria-controls': `evo-panel-${tab.id}`,
                  onClick: () => switchView(tab.id),
                },
                tab.label,
                tab.count ? h(AnimatedNumber, { value: tab.count, className: 'evo-tab-count' }) : null,
              ),
            ),
          ),
          h(
            'div',
            {
              className: viewCls,
              key: view,
              role: 'tabpanel',
              id: `evo-panel-${view}`,
              'aria-labelledby': `evo-tab-${view}`,
            },
            view === 'home' ? home : view === 'drafts' ? draftsView : view === 'skills' ? skillsView : view === 'ledger' ? ledgerView : settingsView,
          ),
        ),
        h(Toast, { toast, onClose: () => pushToast(null), onAction: (a) => a.onClick?.() }),
      );
    }

    // ---------- 9. 样式与统一苹果动效语言 ----------
    const CSS = `
.evo-page {
  --evo-r-sm: var(--dsw-radius-sm, 7px);
  --evo-r-md: var(--dsw-radius-md, 10px);
  --evo-r-lg: 14px;
  /* 统一动效语言：克制、顺滑、可打断，与手机 PWA 共用 lib/ui-contract.js */
  --evo-ease-out: ${UI_CONTRACT.motion.easeOut};
  --evo-ease-apple: ${UI_CONTRACT.motion.easeApple};
  --evo-ease-spring: ${UI_CONTRACT.motion.easeSpring};
  --evo-ease-in: ${UI_CONTRACT.motion.easeIn};
  --evo-d-instant: ${UI_CONTRACT.motion.dInstant};
  --evo-d-fast: ${UI_CONTRACT.motion.dFast};
  --evo-d-mid: ${UI_CONTRACT.motion.dMid};
  --evo-d-slow: ${UI_CONTRACT.motion.dSlow};
  --evo-line: var(--dsw-alias-border-l2, rgba(20, 20, 24, .1));
  --evo-line-strong: var(--dsw-alias-border-l3, rgba(20, 20, 24, .18));
  --evo-text: var(--dsw-alias-label-primary, #141418);
  --evo-sub: var(--dsw-alias-label-secondary, #6b6b76);
  --evo-tertiary: var(--dsw-alias-label-tertiary, #9a9aa5);
  --evo-surface: var(--dsw-alias-bg-base, #fff);
  --evo-surface-2: var(--dsw-alias-bg-layer-2, #f0f0f3);
  --evo-surface-3: var(--dsw-alias-bg-layer-3, #e8e8ee);
  --evo-hover: var(--dsw-alias-interactive-bg-hover, rgba(20, 20, 24, .05));
  --evo-active: var(--dsw-alias-interactive-bg-active, rgba(20, 20, 24, .08));
  --evo-brand: var(--dsw-alias-brand-primary, #5b4bdb);
  --evo-brand-soft: color-mix(in srgb, var(--evo-brand) 12%, transparent);
  --evo-ok: var(--dsw-alias-state-success-primary, #0b7a4b);
  --evo-ok-soft: color-mix(in srgb, var(--evo-ok) 12%, transparent);
  --evo-warn: var(--dsw-alias-state-warning-primary, #9a5b00);
  --evo-warn-soft: color-mix(in srgb, var(--evo-warn) 12%, transparent);
  --evo-err: var(--dsw-alias-state-error-primary, #b3261e);
  --evo-err-soft: color-mix(in srgb, var(--evo-err) 12%, transparent);
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  overflow-y: auto;
  overflow-x: hidden;
  color: var(--evo-text);
  font-family: inherit;
  font-size: 14px;
  line-height: 20px;
  padding: 0 clamp(20px, 4vw, 48px);
  -webkit-font-smoothing: antialiased;
}
.evo-page *, .evo-page *::before, .evo-page *::after { box-sizing: border-box; }
.evo-page-inner {
  display: flex;
  flex-direction: column;
  gap: 18px;
  width: 100%;
  max-width: 760px;
  margin: 0 auto;
  padding: 28px 0 64px;
}
.evo-page-settings { height: auto; overflow: visible; padding: 0; }
.evo-page-settings .evo-page-inner { gap: 16px; padding: 4px 0 24px; }

/* 页头与状态栏 */
.evo-page-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.evo-page-head-main { min-width: 0; flex: 1 1 280px; }
.evo-page-title { margin: 0; font-size: 22px; font-weight: 650; line-height: 30px; letter-spacing: -.02em; color: var(--evo-text); }
.evo-page-lead { margin: 5px 0 0; max-width: 62ch; font-size: 13px; line-height: 20px; color: var(--evo-sub); }
.evo-head-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
.evo-statusline { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: -6px; font-size: 12px; line-height: 18px; color: var(--evo-sub); }
.evo-status-dot { position: relative; width: 7px; height: 7px; border-radius: 50%; background: var(--evo-ok); flex: none; }
.evo-status-dot::after {
  content: ""; position: absolute; inset: 0; border-radius: 50%;
  background: var(--evo-ok); opacity: 0;
  animation: evo-dot-pulse 2.8s var(--evo-ease-out) infinite;
  pointer-events: none;
}
@keyframes evo-dot-pulse {
  0% { transform: scale(1); opacity: .42; }
  70%, 100% { transform: scale(2.4); opacity: 0; }
}
.evo-status-link {
  margin-left: auto; border: 0; border-radius: 5px; background: transparent;
  color: var(--evo-brand); font: inherit; font-size: 12px; font-weight: 550; cursor: pointer; padding: 2px 6px;
  transition: background-color var(--evo-d-fast) var(--evo-ease-out), transform var(--evo-d-instant) var(--evo-ease-out);
}
@media (hover: hover) { .evo-status-link:hover { background: var(--evo-brand-soft); } }
.evo-status-link:active { transform: scale(.97); }
.evo-status-err {
  margin-left: auto; border: 1px solid color-mix(in srgb, var(--evo-err) 30%, transparent);
  border-radius: 999px; background: var(--evo-err-soft); color: var(--evo-err);
  font: inherit; font-size: 11.5px; font-weight: 550; padding: 2px 10px; cursor: pointer;
  transition: opacity var(--evo-d-fast) var(--evo-ease-out), transform var(--evo-d-instant) var(--evo-ease-out);
}
.evo-status-err:active { transform: scale(.97); }
.evo-paused-bar {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  padding: 12px 14px; border: 1px solid var(--evo-line); border-radius: var(--evo-r-md);
  background: var(--evo-surface-2); color: var(--evo-sub); font-size: 12.5px; line-height: 18px;
}
.evo-paused-bar > svg { color: var(--evo-sub); flex: none; }
.evo-paused-text { flex: 1 1 220px; min-width: 0; }
.evo-paused-text strong { color: var(--evo-text); font-weight: 600; }

/* 分段标签页：亚像素精确对齐的滑动指示器 */
.evo-tabs {
  position: relative;
  display: grid;
  grid-template-columns: repeat(var(--evo-tab-count, 5), minmax(0, 1fr));
  gap: 0;
  width: 100%;
  padding: 3px;
  border: 1px solid var(--evo-line);
  border-radius: var(--evo-r-md);
  background: var(--evo-surface-2);
}
.evo-tab-indicator {
  position: absolute;
  top: 3px;
  bottom: 3px;
  left: 0;
  width: calc((100% - 6px) / var(--evo-tab-count, 5));
  border: 1px solid color-mix(in srgb, var(--evo-line-strong) 55%, transparent);
  border-radius: calc(var(--evo-r-md) - 3px);
  background: var(--evo-surface);
  box-shadow: 0 1px 2px rgba(0, 0, 0, .06), 0 3px 10px rgba(0, 0, 0, .04);
  transform: translate3d(calc(3px + var(--evo-tab-index, 0) * 100%), 0, 0);
  transition: transform var(--evo-d-mid) var(--evo-ease-apple), width var(--evo-d-mid) var(--evo-ease-apple);
  pointer-events: none;
}
.evo-tab-indicator.no-anim { transition: none; }
.evo-tab {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 34px;
  padding: 0 10px;
  border: 0;
  border-radius: calc(var(--evo-r-md) - 3px);
  background: transparent;
  color: var(--evo-sub);
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  white-space: nowrap;
  cursor: pointer;
  transition: color var(--evo-d-fast) var(--evo-ease-out), transform var(--evo-d-instant) var(--evo-ease-out);
}
@media (hover: hover) { .evo-tab:hover { color: var(--evo-text); } }
.evo-tab:active { transform: scale(.97); }
.evo-tab[aria-selected="true"] { color: var(--evo-text); font-weight: 550; }
.evo-tab:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--evo-brand)); outline-offset: 2px; }
.evo-tab-count { font-size: 11px; line-height: 18px; color: var(--evo-tertiary); font-variant-numeric: tabular-nums; }
.evo-tab[aria-selected="true"] .evo-tab-count { color: var(--evo-brand); }

/* 方向感知视图切换：与顶部分段滑块方向同源 */
.evo-view { animation: evo-view-fade var(--evo-d-mid) var(--evo-ease-apple) both; }
.evo-view-right { animation: evo-view-from-right var(--evo-d-mid) var(--evo-ease-apple) both; }
.evo-view-left { animation: evo-view-from-left var(--evo-d-mid) var(--evo-ease-apple) both; }
@keyframes evo-view-fade { from { opacity: 0; transform: translate3d(0, 4px, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } }
@keyframes evo-view-from-right { from { opacity: 0; transform: translate3d(12px, 0, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } }
@keyframes evo-view-from-left { from { opacity: 0; transform: translate3d(-12px, 0, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } }
.evo-swap { animation: evo-swap-in var(--evo-d-fast) var(--evo-ease-out) both; }
@keyframes evo-swap-in { from { opacity: 0; transform: translate3d(0, 3px, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } }

/* 数值轻滚 */
.evo-num-wrap { display: inline-flex; overflow: hidden; vertical-align: baseline; font-variant-numeric: tabular-nums; }
.evo-num { display: inline-block; }
.evo-num-up { animation: evo-num-up 180ms var(--evo-ease-spring) both; }
.evo-num-down { animation: evo-num-down 180ms var(--evo-ease-spring) both; }
@keyframes evo-num-up { from { opacity: 0; transform: translate3d(0, 5px, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } }
@keyframes evo-num-down { from { opacity: 0; transform: translate3d(0, -5px, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } }

/* 列表项平顺离场与合成层恢复高亮 */
.evo-collapse-wrap {
  display: grid;
  grid-template-rows: 1fr;
  transition: grid-template-rows 210ms var(--evo-ease-apple), opacity 170ms var(--evo-ease-in), transform 210ms var(--evo-ease-apple);
}
.evo-collapse-inner { min-height: 0; overflow: hidden; }
.evo-collapse-wrap.is-leaving { grid-template-rows: 0fr; opacity: 0; pointer-events: none; }
.evo-collapse-wrap.is-leaving-approve { transform: translate3d(0, -6px, 0); }
.evo-collapse-wrap.is-leaving-discard { transform: scale(.98); }
.evo-collapse-wrap.is-leaving .evo-draft { border-top-color: transparent; }
.evo-collapse-wrap.is-leaving .evo-tidy-member-block { border-bottom-color: transparent; }
.is-restored { position: relative; border-radius: var(--evo-r-md); }
.is-restored::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: var(--evo-brand-soft);
  pointer-events: none;
  animation: evo-restored-wash 2.2s var(--evo-ease-out) forwards;
}
@keyframes evo-restored-wash {
  0% { opacity: 1; }
  100% { opacity: 0; }
}

/* 分节 */
.evo-sec { display: flex; flex-direction: column; }
.evo-sec + .evo-sec { margin-top: 8px; }
.evo-sec-head { display: flex; align-items: center; gap: 10px; padding-bottom: 6px; flex-wrap: wrap; }
.evo-sec-title { margin: 0; font-size: 14px; font-weight: 600; line-height: 20px; color: var(--evo-text); }
.evo-count { font-size: 12px; line-height: 18px; color: var(--evo-sub); font-variant-numeric: tabular-nums; }
.evo-sec-hint { margin-left: auto; }
.evo-sec-actions { display: flex; align-items: center; gap: 8px; margin-left: auto; flex-wrap: wrap; }
.evo-subhead { display: flex; align-items: center; gap: 8px; padding: 14px 0 6px; border-top: 1px solid var(--evo-line); margin-top: 4px; }
.evo-subhead-title { font-size: 12px; font-weight: 600; color: var(--evo-sub); }
.evo-more {
  display: inline-flex; align-items: center; gap: 4px;
  margin-left: auto; padding: 3px 6px; border: 0; border-radius: 5px;
  background: transparent; color: var(--evo-sub);
  font: inherit; font-size: 12px; line-height: 18px; cursor: pointer;
  transition: color var(--evo-d-fast) var(--evo-ease-out), background-color var(--evo-d-fast) var(--evo-ease-out), transform var(--evo-d-instant) var(--evo-ease-out);
}
@media (hover: hover) { .evo-more:hover { color: var(--evo-text); background: var(--evo-hover); } }
.evo-more:active { transform: scale(.97); }
.evo-more:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--evo-brand)); outline-offset: 2px; }

/* 列表行 */
.evo-list { display: flex; flex-direction: column; border-top: 1px solid var(--evo-line); }
.evo-row-card { border-bottom: 1px solid var(--evo-line); transition: background-color var(--evo-d-fast) var(--evo-ease-out); }
@media (hover: hover) { .evo-row-card:hover { background: var(--evo-hover); } }
.evo-list > .evo-row-card:last-child { border-bottom: 0; }
.evo-row-line { display: flex; align-items: center; gap: 12px; padding: 13px 4px; flex-wrap: wrap; min-width: 0; }
.evo-row-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 220px; }
.evo-row-title-line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.evo-row-name {
  padding: 0; border: 0; border-radius: 4px; background: none; cursor: pointer;
  color: var(--evo-text); font: inherit; font-size: 14px; font-weight: 550; line-height: 20px;
  overflow: hidden; text-overflow: ellipsis; max-width: 100%;
  transition: color var(--evo-d-fast) var(--evo-ease-out);
}
.evo-row-name-static { cursor: default; }
@media (hover: hover) { .evo-row-name:not(.evo-row-name-static):hover { text-decoration: underline; text-underline-offset: 3px; } }
.evo-row-desc { font-size: 12px; line-height: 18px; color: var(--evo-sub); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 60ch; }
.evo-row-end { display: flex; align-items: center; gap: 8px; flex: none; margin-left: auto; flex-wrap: wrap; }
.evo-row-meta { font-size: 12px; line-height: 18px; color: var(--evo-sub); font-variant-numeric: tabular-nums; white-space: nowrap; }
.evo-drawer { padding: 4px 4px 16px; }
.evo-drawer-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 10px; }
.evo-drawer-actions .evo-kicker { flex: 1; min-width: 180px; }
.evo-loading-inline { display: inline-flex; align-items: center; gap: 8px; }

/* 展开/收起：grid-template-rows 连续可打断，闭合时禁用交互与焦点 */
.evo-reveal {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  visibility: hidden;
  transition:
    grid-template-rows var(--evo-d-mid) var(--evo-ease-apple),
    opacity var(--evo-d-fast) var(--evo-ease-out),
    visibility 0s linear var(--evo-d-mid);
}
.evo-reveal.open {
  grid-template-rows: 1fr;
  opacity: 1;
  visibility: visible;
  transition:
    grid-template-rows var(--evo-d-mid) var(--evo-ease-apple),
    opacity var(--evo-d-mid) var(--evo-ease-out),
    visibility 0s linear 0s;
}
.evo-reveal-inner {
  overflow: hidden;
  min-height: 0;
  transform: translate3d(0, -4px, 0);
  transition: transform var(--evo-d-mid) var(--evo-ease-apple);
}
.evo-reveal.open > .evo-reveal-inner { transform: translate3d(0, 0, 0); }

/* 徽章与文本 */
.evo-badge {
  display: inline-flex; align-items: center; height: 21px; padding: 0 8px;
  border: 1px solid var(--evo-line-strong); border-radius: 999px;
  color: var(--evo-sub); font-size: 11px; line-height: 18px; white-space: nowrap;
}
.evo-badge-brand { border-color: color-mix(in srgb, var(--evo-brand) 35%, transparent); color: var(--evo-brand); background: var(--evo-brand-soft); }
.evo-badge-info { border-color: color-mix(in srgb, var(--evo-brand) 30%, transparent); color: var(--evo-brand); }
.evo-badge-ok { border-color: color-mix(in srgb, var(--evo-ok) 35%, transparent); color: var(--evo-ok); background: var(--evo-ok-soft); }
.evo-badge-warn { border-color: color-mix(in srgb, var(--evo-warn) 35%, transparent); color: var(--evo-warn); background: var(--evo-warn-soft); }
.evo-badge-err { border-color: color-mix(in srgb, var(--evo-err) 35%, transparent); color: var(--evo-err); background: var(--evo-err-soft); }
.evo-kicker { font-size: 12px; line-height: 18px; color: var(--evo-sub); }
.evo-mono { font-family: ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace; font-size: 12px; line-height: 18px; }
.evo-muted { color: var(--evo-sub); }
.evo-sep { color: var(--evo-tertiary); }
.evo-ok-label { color: var(--evo-ok); }
.evo-spacer { flex: 1 1 auto; }

/* 按钮与确认态进度线（纯合成层，无无限阴影重绘） */
.evo-btn {
  position: relative;
  overflow: hidden;
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-height: 32px; padding: 0 12px;
  border: 1px solid var(--evo-line-strong); border-radius: var(--evo-r-sm);
  background: transparent; color: var(--evo-text);
  font: inherit; font-size: 13px; line-height: 20px; white-space: nowrap; cursor: pointer;
  transition:
    background-color var(--evo-d-fast) var(--evo-ease-out),
    border-color var(--evo-d-fast) var(--evo-ease-out),
    color var(--evo-d-fast) var(--evo-ease-out),
    transform var(--evo-d-instant) var(--evo-ease-out),
    opacity var(--evo-d-fast) var(--evo-ease-out);
}
@media (hover: hover) { .evo-btn:hover:not(:disabled) { background: var(--evo-hover); } }
.evo-btn:active:not(:disabled) { background: var(--evo-active); transform: scale(.97); }
.evo-btn:disabled { opacity: .42; cursor: not-allowed; }
.evo-btn:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--evo-brand)); outline-offset: 2px; }
.evo-btn-sm { min-height: 28px; padding: 0 10px; font-size: 12px; border-radius: 6px; }
.evo-btn-primary { border-color: transparent; background: var(--evo-text); color: var(--evo-surface); }
@media (hover: hover) { .evo-btn-primary:hover:not(:disabled) { background: var(--evo-text); opacity: .88; } }
.evo-btn-ghost { border-color: transparent; background: transparent; color: var(--evo-sub); }
@media (hover: hover) { .evo-btn-ghost:hover:not(:disabled) { color: var(--evo-text); background: var(--evo-hover); } }
.evo-btn-danger { border-color: color-mix(in srgb, var(--evo-err) 28%, transparent); color: var(--evo-err); background: transparent; }
@media (hover: hover) { .evo-btn-danger:hover:not(:disabled) { background: var(--evo-err-soft); } }
.evo-btn.confirming {
  border-color: var(--evo-err);
  color: var(--evo-err);
  background: var(--evo-err-soft);
}
.evo-btn.confirming::after {
  content: "";
  position: absolute;
  left: 0; right: 0; bottom: 0; height: 2px;
  background: var(--evo-err);
  transform-origin: left center;
  animation: evo-countdown 4.2s linear forwards;
  pointer-events: none;
}
@keyframes evo-countdown { from { transform: scaleX(1); } to { transform: scaleX(0); } }
.evo-confirm-cluster {
  display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap;
}
.evo-confirm-cluster.is-confirming .evo-confirm-cancel,
.evo-confirm-cluster.is-confirming .evo-confirm-hint {
  animation: evo-swap-in var(--evo-d-fast) var(--evo-ease-out) both;
}
.evo-confirm-hint { flex: 1 1 100%; font-size: 11px; line-height: 16px; color: var(--evo-sub); }
.evo-btn-label { display: inline-flex; align-items: center; gap: 6px; }
.evo-btn-r-ico { transition: transform var(--evo-d-mid) var(--evo-ease-apple); }
.evo-toggle-open .evo-btn-r-ico { transform: rotate(90deg); }
.evo-copy-ok { color: var(--evo-ok) !important; }

.evo-spinner { display: inline-block; border: 1.5px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: evo-spin .68s linear infinite; flex: none; }
@keyframes evo-spin { to { transform: rotate(360deg); } }

.evo-ibtn {
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  width: 30px; height: 30px; padding: 0;
  border: 0; border-radius: var(--evo-r-sm); background: transparent;
  color: var(--evo-sub); cursor: pointer;
  transition: background-color var(--evo-d-fast) var(--evo-ease-out), color var(--evo-d-fast) var(--evo-ease-out), transform var(--evo-d-instant) var(--evo-ease-out);
}
@media (hover: hover) { .evo-ibtn:hover:not(:disabled) { background: var(--evo-hover); color: var(--evo-text); } }
.evo-ibtn:active:not(:disabled) { transform: scale(.92); }
.evo-ibtn.on { color: var(--evo-brand); background: var(--evo-brand-soft); }
.evo-ibtn:disabled { opacity: .45; cursor: not-allowed; }
.evo-ibtn:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--evo-brand)); outline-offset: 2px; }
.evo-pin-pop svg { animation: evo-pin-tilt 280ms var(--evo-ease-spring) both; }
@keyframes evo-pin-tilt {
  0% { transform: scale(1) rotate(0deg); }
  45% { transform: scale(1.16) rotate(-14deg); }
  100% { transform: scale(1) rotate(0deg); }
}
.evo-refresh-rotor { display: inline-flex; transition: transform 420ms var(--evo-ease-apple); }
.evo-refresh-btn.is-spinning .evo-refresh-rotor { animation: evo-spin .75s linear infinite; }
.evo-refresh-btn.is-done { color: var(--evo-ok); background: var(--evo-ok-soft); }
.evo-ico-pop { animation: evo-pop 200ms var(--evo-ease-spring) both; }
@keyframes evo-pop { from { opacity: 0; transform: scale(.65); } to { opacity: 1; transform: scale(1); } }

/* 待审草稿 */
.evo-enter { animation: evo-rise var(--evo-d-slow) var(--evo-ease-apple) both; animation-delay: var(--evo-delay, 0ms); }
.evo-draft { border-top: 1px solid var(--evo-line); padding: 13px 0; }
.evo-collapse-wrap:first-child .evo-draft { border-top: 0; }
.evo-draft-compact { display: flex; flex-direction: column; gap: 5px; }
.evo-draft-kicker { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.evo-draft-compact-title { font-size: 14px; font-weight: 600; color: var(--evo-text); }
.evo-draft-compact-sum { margin: 0; font-size: 12.5px; line-height: 19px; color: var(--evo-sub); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.evo-draft-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 6px; }
.evo-draft-actions .evo-btn { flex: none; }
.evo-draft-body { padding-top: 10px; }
.evo-draft-title { margin: 0; font-size: 16px; font-weight: 600; line-height: 23px; letter-spacing: -.01em; color: var(--evo-text); }
.evo-draft-summary { margin: 2px 0 0; font-size: 13px; line-height: 20px; color: var(--evo-sub); }
.evo-trigger-line {
  display: flex; align-items: baseline; gap: 8px; margin-top: 8px;
  padding: 7px 10px; border-radius: var(--evo-r-sm); background: var(--evo-brand-soft);
  font-size: 12px; line-height: 18px; color: var(--evo-text);
}
.evo-trigger-tag { flex: none; font-weight: 600; color: var(--evo-brand); }
.evo-steps-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 24px; margin-top: 10px; border-top: 1px solid var(--evo-line); }
.evo-step-cell {
  position: relative; display: flex; flex-direction: column; gap: 2px;
  padding: 12px 8px 12px 12px; border: 0; border-bottom: 1px solid var(--evo-line);
  background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer;
  transition: background-color var(--evo-d-fast) var(--evo-ease-out), transform var(--evo-d-instant) var(--evo-ease-out);
}
.evo-step-cell.is-readonly { cursor: default; padding-left: 4px; }
.evo-step-cell:not(.is-readonly)::before {
  content: ""; position: absolute; left: 0; top: 10px; bottom: 10px; width: 2px; border-radius: 2px;
  background: var(--evo-brand); transform: scaleY(0); transform-origin: top;
  transition: transform var(--evo-d-mid) var(--evo-ease-apple);
}
@media (hover: hover) {
  .evo-step-cell:not(.is-readonly):hover { background: var(--evo-hover); }
  .evo-step-cell:not(.is-readonly):hover::before { transform: scaleY(1); }
  .evo-step-cell:not(.is-readonly):hover .evo-step-add { opacity: 1; }
}
.evo-step-cell:not(.is-readonly):active { transform: scale(.992); }
.evo-step-cell:not(.is-readonly):focus-visible { outline: 2px solid var(--evo-brand); outline-offset: -2px; }
.evo-step-cell:not(.is-readonly):focus-visible::before { transform: scaleY(1); }
.evo-step-cell:not(.is-readonly):focus-visible .evo-step-add { opacity: 1; }
.evo-step-top { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.evo-step-label { font-size: 11px; line-height: 18px; color: var(--evo-sub); font-variant-numeric: tabular-nums; }
.evo-step-add { font-size: 11px; line-height: 18px; color: var(--evo-brand); opacity: 0; transition: opacity var(--evo-d-fast) var(--evo-ease-out); }
@media (hover: none) {
  .evo-step-add { opacity: 1; }
  .evo-step-cell:not(.is-readonly)::before { transform: scaleY(1); }
}
.evo-step-body { font-size: 13px; line-height: 20px; color: var(--evo-text); }
.evo-pitfalls { display: flex; align-items: baseline; gap: 12px; padding: 12px 0; border-bottom: 1px solid var(--evo-line); font-size: 12px; line-height: 18px; }
.evo-pitfalls .evo-kicker { flex: none; }
.evo-pitfalls-list { display: flex; flex-wrap: wrap; gap: 4px 16px; color: var(--evo-sub); }
.evo-pitfall-item { overflow-wrap: anywhere; }
.evo-outcomes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; padding: 12px 0; border-bottom: 1px solid var(--evo-line); }
.evo-outcome-cell { min-width: 0; }
.evo-outcome-cell p { margin: 4px 0 0; font-size: 12px; line-height: 18px; color: var(--evo-sub); }
.evo-ai-note { display: flex; align-items: baseline; gap: 12px; padding: 12px 0; border-bottom: 1px solid var(--evo-line); font-size: 12px; line-height: 18px; color: var(--evo-sub); }
.evo-ai-note .evo-kicker { flex: none; color: var(--evo-text); }
.evo-draft-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 10px 0 0; }
.evo-composer { display: flex; flex-direction: column; gap: 8px; padding-top: 10px; }
.evo-refining-bar {
  display: inline-flex; align-items: center; gap: 8px;
  padding: 6px 10px; border-radius: var(--evo-r-sm);
  background: var(--evo-brand-soft); color: var(--evo-brand); font-size: 12px; font-weight: 550;
}
.evo-pills-row { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.evo-pill {
  height: 28px; padding: 0 10px;
  border: 1px solid var(--evo-line); border-radius: var(--evo-r-sm);
  background: transparent; color: var(--evo-sub);
  font: inherit; font-size: 12px; line-height: 18px; cursor: pointer;
  transition: background-color var(--evo-d-fast) var(--evo-ease-out), border-color var(--evo-d-fast) var(--evo-ease-out), color var(--evo-d-fast) var(--evo-ease-out), transform var(--evo-d-instant) var(--evo-ease-out);
}
@media (hover: hover) { .evo-pill:hover { background: var(--evo-hover); color: var(--evo-text); } }
.evo-pill:active { transform: scale(.96); }
.evo-pill[aria-pressed="true"] { border-color: color-mix(in srgb, var(--evo-brand) 40%, transparent); background: var(--evo-brand-soft); color: var(--evo-brand); font-weight: 550; }
.evo-pill:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--evo-brand)); outline-offset: 2px; }
.evo-action-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.evo-input {
  height: 32px; padding: 0 10px;
  border: 1px solid var(--evo-line-strong); border-radius: var(--evo-r-sm);
  background: var(--evo-surface); color: var(--evo-text);
  font: inherit; font-size: 13px; line-height: 20px;
  transition: border-color var(--evo-d-fast) var(--evo-ease-out), box-shadow var(--evo-d-fast) var(--evo-ease-out);
}
.evo-input::placeholder { color: var(--evo-tertiary); }
.evo-input:focus { outline: none; border-color: var(--evo-brand); box-shadow: 0 0 0 3px var(--evo-brand-soft); }
.evo-input.is-invalid { border-color: var(--evo-err); }
.evo-input.is-invalid:focus { box-shadow: 0 0 0 3px var(--evo-err-soft); }
.evo-directive-input { width: 100%; min-width: 0; flex: none; }
.evo-input-num { width: 82px; text-align: right; font-variant-numeric: tabular-nums; }
.evo-input-wide { width: 260px; max-width: 100%; }
.evo-input-token { width: 196px; max-width: 100%; }
.evo-inline-fields { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.evo-num-group { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--evo-sub); }
.evo-num-label, .evo-num-unit { white-space: nowrap; }

/* Tidy 分组 */
.evo-tidy-group { border-top: 1px solid var(--evo-line); padding: 13px 0; }
.evo-tidy-group:first-child { border-top: 0; }
.evo-tidy-group-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.evo-tidy-group-name { font-size: 14px; font-weight: 600; line-height: 20px; color: var(--evo-text); }
.evo-tidy-group-reason { margin-top: 2px; font-size: 12px; line-height: 18px; color: var(--evo-sub); }
.evo-tidy-members { display: flex; flex-direction: column; margin-top: 8px; border-top: 1px solid var(--evo-line); }
.evo-tidy-member-block { border-bottom: 1px solid var(--evo-line); }
.evo-tidy-member { display: flex; align-items: center; gap: 10px; min-height: 46px; padding: 8px 0; flex-wrap: wrap; }
.evo-tidy-member-main {
  display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 200px;
  border: 0; background: none; padding: 2px 0; text-align: left; color: inherit; font: inherit; cursor: pointer;
}
.evo-tidy-member-static { cursor: default; }
.evo-tidy-member-title-row { display: flex; align-items: center; gap: 6px; min-width: 0; flex-wrap: wrap; }
.evo-tidy-member-name { font-size: 13px; font-weight: 550; color: var(--evo-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.evo-tidy-member-desc { font-size: 11.5px; line-height: 17px; color: var(--evo-sub); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.evo-member-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-left: auto; }
.evo-tidy-group-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 10px; }
.evo-tidy-expanded { margin: 2px 0 10px; padding: 4px 12px 10px; border: 1px solid var(--evo-line); border-radius: var(--evo-r-md); background: var(--evo-surface-2); }
.evo-tidy-expanded .evo-draft { border-top: 0; padding: 4px 0; }
@keyframes evo-rise { from { opacity: 0; transform: translate3d(0, 6px, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } }

/* 搜索与工具栏 */
.evo-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; padding: 4px 0 10px; }
.evo-search { position: relative; flex: 0 1 260px; }
.evo-search > svg { position: absolute; left: 9px; top: 50%; transform: translateY(-50%); color: var(--evo-tertiary); pointer-events: none; }
.evo-search input {
  width: 100%; height: 32px; padding: 0 28px 0 30px;
  border: 1px solid var(--evo-line-strong); border-radius: var(--evo-r-sm);
  background: var(--evo-surface); color: var(--evo-text);
  font: inherit; font-size: 13px; line-height: 20px;
  transition: border-color var(--evo-d-fast) var(--evo-ease-out), box-shadow var(--evo-d-fast) var(--evo-ease-out);
}
.evo-search input::placeholder { color: var(--evo-tertiary); }
.evo-search input:focus { outline: none; border-color: var(--evo-brand); box-shadow: 0 0 0 3px var(--evo-brand-soft); }
.evo-search-clear {
  position: absolute; right: 5px; top: 50%; transform: translateY(-50%);
  width: 22px; height: 22px; padding: 0; border: 0; border-radius: 50%;
  display: grid; place-items: center; background: var(--evo-surface-2); color: var(--evo-sub); cursor: pointer;
  transition: background-color var(--evo-d-fast) var(--evo-ease-out), color var(--evo-d-fast) var(--evo-ease-out);
}
@media (hover: hover) { .evo-search-clear:hover { background: var(--evo-active); color: var(--evo-text); } }

/* 代码与表格 */
.evo-code-box { margin-top: 8px; border: 1px solid var(--evo-line); border-radius: var(--evo-r-md); background: var(--evo-surface-2); overflow: hidden; }
.evo-code-fm { display: flex; flex-wrap: wrap; gap: 12px; padding: 8px 12px; border-bottom: 1px solid var(--evo-line); font-family: ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace; font-size: 12px; line-height: 18px; color: var(--evo-sub); }
.evo-code-fm-item strong { color: var(--evo-text); font-weight: 550; }
.evo-code-pre { margin: 0; max-height: 320px; overflow: auto; padding: 8px 0; font-family: ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace; font-size: 12px; line-height: 18px; color: var(--evo-text); }
.evo-code-line { display: flex; padding: 0 12px; }
.evo-code-num { width: 24px; margin-right: 12px; flex: none; color: var(--evo-tertiary); text-align: right; user-select: none; }
.evo-code-txt { white-space: pre-wrap; word-break: break-word; }
.evo-table-wrap { overflow-x: auto; }
.evo-table { width: 100%; border-collapse: collapse; font-size: 12px; line-height: 18px; }
.evo-table th, .evo-table td { padding: 8px; border-bottom: 1px solid var(--evo-line); text-align: left; vertical-align: middle; }
.evo-table th { color: var(--evo-tertiary); font-weight: 450; white-space: nowrap; }
.evo-plan-box { padding: 12px; border: 1px solid var(--evo-line); border-radius: var(--evo-r-md); background: var(--evo-surface-2); font-size: 12.5px; line-height: 19px; display: flex; flex-direction: column; gap: 4px; }

/* 设置 */
.evo-settings-box { margin: 0; display: flex; flex-direction: column; gap: 18px; }
.evo-settings-section { display: flex; flex-direction: column; border-top: 1px solid var(--evo-line); }
.evo-settings-section-title { padding: 10px 0 2px; font-size: 12px; font-weight: 600; letter-spacing: .02em; color: var(--evo-sub); }
.evo-field { display: flex; align-items: center; justify-content: space-between; gap: 24px; padding: 13px 0; border-bottom: 1px solid var(--evo-line); }
.evo-field:last-child { border-bottom: 0; }
.evo-field-main { min-width: 0; }
.evo-field-label { font-size: 14px; line-height: 20px; color: var(--evo-text); }
.evo-field-hint { margin-top: 3px; font-size: 12px; line-height: 18px; color: var(--evo-sub); }
.evo-field-control { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex: none; flex-wrap: wrap; }
.evo-subfields { padding-left: 12px; border-left: 2px solid var(--evo-line); margin: 2px 0 6px; }

/* 滑动式分段控件 */
.evo-segmented {
  position: relative;
  display: inline-grid;
  grid-template-columns: repeat(var(--evo-seg-count, 2), minmax(0, 1fr));
  padding: 2px;
  border: 1px solid var(--evo-line);
  border-radius: var(--evo-r-sm);
  background: var(--evo-surface-2);
}
.evo-seg-thumb {
  position: absolute;
  top: 2px; bottom: 2px; left: 2px;
  width: calc((100% - 4px) / var(--evo-seg-count, 2));
  border-radius: 5px;
  background: var(--evo-surface);
  border: 1px solid color-mix(in srgb, var(--evo-line-strong) 50%, transparent);
  box-shadow: 0 1px 2px rgba(0, 0, 0, .08);
  transform: translate3d(calc(var(--evo-seg-index, 0) * 100%), 0, 0);
  transition: transform var(--evo-d-mid) var(--evo-ease-apple);
  pointer-events: none;
}
.evo-seg {
  position: relative; z-index: 1;
  height: 28px; padding: 0 12px; border: 0; border-radius: 5px;
  background: transparent; color: var(--evo-sub);
  font: inherit; font-size: 12px; white-space: nowrap; cursor: pointer;
  transition: color var(--evo-d-fast) var(--evo-ease-out);
}
.evo-seg[aria-pressed="true"] { color: var(--evo-text); font-weight: 550; }
.evo-seg:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--evo-brand)); outline-offset: 2px; }

.evo-warning {
  display: flex; align-items: flex-start; gap: 10px; flex-wrap: wrap;
  margin: 4px 0 10px; padding: 12px;
  border: 1px solid color-mix(in srgb, var(--evo-err) 28%, transparent);
  border-radius: var(--evo-r-md); background: var(--evo-err-soft); color: var(--evo-err);
}
.evo-warning > svg { flex: none; margin-top: 2px; }
.evo-warning-body { flex: 1 1 220px; min-width: 0; }
.evo-warning-title { font-size: 13px; font-weight: 600; }
.evo-warning-text { margin-top: 2px; font-size: 12px; line-height: 18px; color: var(--evo-sub); }
.evo-warning-actions { display: flex; align-items: center; gap: 6px; margin-left: auto; }
.evo-advanced-toggle {
  display: inline-flex; align-items: center; gap: 6px; align-self: flex-start;
  margin: 8px 0 2px; padding: 4px 0; border: 0; background: transparent;
  color: var(--evo-sub); font: inherit; font-size: 12px; cursor: pointer;
  transition: color var(--evo-d-fast) var(--evo-ease-out);
}
@media (hover: hover) { .evo-advanced-toggle:hover { color: var(--evo-text); } }
.evo-advanced-toggle svg { transition: transform var(--evo-d-mid) var(--evo-ease-apple); }
.evo-advanced-toggle[aria-expanded="true"] svg { transform: rotate(90deg); }
.evo-advanced { display: flex; flex-direction: column; }
.evo-url-bar {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  margin-top: 6px; padding: 8px 10px;
  border: 1px solid var(--evo-line); border-radius: var(--evo-r-sm);
  background: var(--evo-surface-2); color: var(--evo-sub); font-size: 12px;
}
.evo-url-text { flex: 1 1 200px; min-width: 0; overflow-wrap: anywhere; }
.evo-hint-line { display: flex; align-items: center; gap: 6px; padding: 10px 0 2px; font-size: 12px; line-height: 18px; color: var(--evo-sub); overflow-wrap: anywhere; }
.evo-settings-foot {
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  padding-top: 14px; border-top: 1px solid var(--evo-line); flex-wrap: wrap;
  transition: background-color var(--evo-d-mid) var(--evo-ease-apple), box-shadow var(--evo-d-mid) var(--evo-ease-apple), border-color var(--evo-d-mid) var(--evo-ease-apple);
}
.evo-settings-foot.is-dirty {
  position: sticky; bottom: 12px; z-index: 4; margin: 0; padding: 11px 12px;
  border: 1px solid var(--evo-line-strong); border-radius: var(--evo-r-md);
  background: var(--evo-surface); box-shadow: 0 8px 28px rgba(0, 0, 0, .14);
  animation: evo-swap-in var(--evo-d-mid) var(--evo-ease-apple) both;
}
.evo-settings-foot .evo-kicker { overflow-wrap: anywhere; }
.evo-settings-foot-actions { display: flex; align-items: center; gap: 8px; margin-left: auto; }

/* 开关：苹果风格按压圆点微伸展 + 轻回弹 */
.evo-switch {
  position: relative; flex: none; width: 40px; height: 22px; padding: 2px;
  border: 0; border-radius: 999px;
  background: var(--evo-line-strong);
  cursor: pointer; -webkit-appearance: none; appearance: none;
  transition: background-color var(--evo-d-mid) var(--evo-ease-out);
}
.evo-switch[aria-checked="true"] { background: var(--evo-brand); }
.evo-switch:disabled { opacity: .45; cursor: not-allowed; }
.evo-switch:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--evo-brand)); outline-offset: 2px; }
.evo-thumb {
  display: block; width: 18px; height: 18px; border-radius: 999px;
  background: #fff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, .24);
  transition: transform var(--evo-d-mid) var(--evo-ease-spring), width var(--evo-d-instant) var(--evo-ease-out);
}
.evo-switch[aria-checked="true"] .evo-thumb { transform: translate3d(18px, 0, 0); }
.evo-switch:active:not(:disabled) .evo-thumb { width: 22px; }
.evo-switch[aria-checked="true"]:active:not(:disabled) .evo-thumb { transform: translate3d(14px, 0, 0); }

/* 空状态与首次引导 */
.evo-empty { display: flex; flex-direction: column; align-items: center; text-align: center; padding: 34px 18px; border: 1px dashed var(--evo-line-strong); border-radius: var(--evo-r-lg); }
.evo-empty-icon { width: 46px; height: 46px; border-radius: 15px; display: grid; place-items: center; background: var(--evo-surface-2); color: var(--evo-sub); margin-bottom: 12px; }
.evo-empty-title { font-size: 15px; font-weight: 600; color: var(--evo-text); }
.evo-empty-text { margin: 5px 0 0; max-width: 40ch; font-size: 12.5px; line-height: 19px; color: var(--evo-sub); }
.evo-empty .evo-btn { margin-top: 14px; }
.evo-onboarding {
  position: relative; overflow: hidden; padding: 24px;
  border: 1px solid var(--evo-line); border-radius: var(--evo-r-lg);
  background: linear-gradient(150deg, var(--evo-brand-soft), transparent 58%), var(--evo-surface);
}
.evo-onboarding-icon {
  width: 46px; height: 46px; border-radius: 14px; display: grid; place-items: center;
  background: var(--evo-brand-soft); color: var(--evo-brand);
  border: 1px solid color-mix(in srgb, var(--evo-brand) 26%, transparent);
  margin-bottom: 14px;
}
.evo-onboarding-title { margin: 0; font-size: 22px; line-height: 30px; letter-spacing: -.03em; font-weight: 650; color: var(--evo-text); }
.evo-onboarding-lead { margin: 8px 0 0; max-width: 54ch; font-size: 13px; line-height: 21px; color: var(--evo-sub); }
.evo-onboarding-list { display: flex; flex-direction: column; gap: 8px; margin: 16px 0 0; padding: 0; list-style: none; }
.evo-onboarding-list li { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--evo-text); }
.evo-onboarding-list svg { color: var(--evo-ok); flex: none; }
.evo-onboarding-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 18px; }
.evo-onboarding-fine { margin: 12px 0 0; max-width: 60ch; font-size: 11px; line-height: 17px; color: var(--evo-tertiary); }

/* 通知提示：完整出入场 + 悬停暂停 + 错误轻提示 */
.evo-toast {
  position: fixed; right: 22px; bottom: 78px; z-index: 9999; overflow: hidden;
  display: flex; align-items: center; gap: 10px;
  max-width: min(460px, calc(100vw - 44px));
  padding: 11px 12px;
  border: 1px solid var(--evo-line-strong); border-radius: var(--evo-r-md);
  background: var(--evo-surface); color: var(--evo-text);
  font-size: 13px; line-height: 20px;
  box-shadow: 0 12px 36px rgba(0, 0, 0, .18);
  animation: evo-toast-in var(--evo-d-mid) var(--evo-ease-apple) both;
}
.evo-toast.err {
  border-color: color-mix(in srgb, var(--evo-err) 38%, transparent);
  animation: evo-toast-err 280ms var(--evo-ease-out) both;
}
.evo-toast.is-leaving { animation: evo-toast-out 160ms var(--evo-ease-in) forwards; pointer-events: none; }
@keyframes evo-toast-in { from { opacity: 0; transform: translate3d(0, 10px, 0) scale(.97); } to { opacity: 1; transform: translate3d(0, 0, 0) scale(1); } }
@keyframes evo-toast-out { from { opacity: 1; transform: translate3d(0, 0, 0) scale(1); } to { opacity: 0; transform: translate3d(0, 8px, 0) scale(.97); } }
@keyframes evo-toast-err {
  0% { opacity: 0; transform: translate3d(0, 8px, 0); }
  45% { opacity: 1; transform: translate3d(-3px, 0, 0); }
  75% { transform: translate3d(2px, 0, 0); }
  100% { opacity: 1; transform: translate3d(0, 0, 0); }
}
.evo-toast-ico {
  width: 22px; height: 22px; border-radius: 50%; flex: none;
  display: grid; place-items: center;
  background: var(--evo-ok-soft); color: var(--evo-ok);
}
.evo-toast.err .evo-toast-ico { background: var(--evo-err-soft); color: var(--evo-err); }
.evo-toast-msg { flex: 1; min-width: 0; }
.evo-toast-action {
  flex: none; min-height: 28px; padding: 0 10px; border: 0; border-radius: 6px;
  background: var(--evo-brand-soft); color: var(--evo-brand);
  font: inherit; font-size: 12px; font-weight: 600; cursor: pointer;
  transition: opacity var(--evo-d-fast) var(--evo-ease-out), transform var(--evo-d-instant) var(--evo-ease-out);
}
.evo-toast-action:active { transform: scale(.96); }
.evo-toast-close {
  flex: none; width: 26px; height: 26px; display: grid; place-items: center;
  border: 0; border-radius: 6px; background: transparent; color: var(--evo-sub); cursor: pointer;
  transition: background-color var(--evo-d-fast) var(--evo-ease-out), color var(--evo-d-fast) var(--evo-ease-out);
}
@media (hover: hover) { .evo-toast-close:hover { background: var(--evo-hover); color: var(--evo-text); } }
.evo-toast-bar {
  position: absolute; left: 0; right: 0; bottom: 0; height: 2px;
  background: color-mix(in srgb, var(--evo-brand) 45%, transparent);
  transform-origin: left center;
  animation: evo-countdown var(--evo-toast-dur, 3400ms) linear forwards;
  pointer-events: none;
}
.evo-toast.err .evo-toast-bar { background: color-mix(in srgb, var(--evo-err) 50%, transparent); }
.evo-toast.is-paused .evo-toast-bar { animation-play-state: paused; }

/* 骨架屏：纯 GPU transform 扫光，零主线程重绘 */
.evo-skeleton {
  position: relative; overflow: hidden; height: 84px;
  border-radius: var(--evo-r-md); background: var(--evo-surface-2);
}
.evo-skeleton-head { height: 52px; }
.evo-skeleton::after {
  content: ""; position: absolute; inset: 0;
  background: linear-gradient(100deg, transparent 25%, color-mix(in srgb, var(--evo-surface) 75%, transparent) 50%, transparent 75%);
  transform: translate3d(-100%, 0, 0);
  animation: evo-shimmer-x 1.3s var(--evo-ease-out) infinite;
}
@keyframes evo-shimmer-x { to { transform: translate3d(100%, 0, 0); } }

/* 窄屏与手机 */
@media (max-width: 780px) {
  .evo-page { padding: 0 16px; }
  .evo-page-inner { padding: 20px 0 48px; gap: 16px; }
  .evo-page-settings { padding: 0; }
  .evo-page-head { flex-direction: column; align-items: stretch; gap: 12px; }
  .evo-page-head-main { flex: 0 0 auto; }
  .evo-head-actions { justify-content: flex-start; }
  .evo-steps-grid, .evo-outcomes { grid-template-columns: 1fr; }
  .evo-field { flex-direction: column; align-items: stretch; gap: 8px; }
  .evo-field-control { justify-content: flex-start; }
  .evo-draft-compact-sum { white-space: normal; }
  .evo-spacer { display: none; }
  .evo-draft-actions .evo-btn, .evo-draft-actions .evo-confirm-cluster { flex: 1 1 auto; }
  .evo-tab { padding: 0 6px; font-size: 12px; }
  .evo-toast { left: 14px; right: 14px; bottom: 14px; max-width: none; }
}
@media (max-width: 420px) {
  .evo-page { padding: 0 12px; }
  .evo-page-title { font-size: 20px; }
  .evo-tab-count { display: none; }
  .evo-onboarding { padding: 18px; }
  .evo-onboarding-title { font-size: 20px; }
  .evo-onboarding-actions .evo-btn { flex: 1 1 100%; }
  .evo-draft-actions .evo-btn, .evo-draft-actions .evo-confirm-cluster { flex: 1 1 100%; }
  .evo-row-end { width: 100%; justify-content: flex-start; margin-left: 0; }
  .evo-member-actions { width: 100%; }
  .evo-settings-foot-actions { width: 100%; }
  .evo-settings-foot-actions .evo-btn { flex: 1; }
}

/* 尊重系统的减少动态效果 */
@media (prefers-reduced-motion: reduce) {
  .evo-page *, .evo-page *::before, .evo-page *::after {
    animation-duration: .01ms !important;
    animation-delay: 0ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: .01ms !important;
  }
  .evo-status-dot::after, .evo-skeleton::after { animation: none !important; opacity: 0 !important; }
  .evo-tab-indicator, .evo-seg-thumb { transition: none !important; }
}
`;

    function renderPage(props) {
      return h(React.Fragment, null, h('style', null, CSS), h(EvolutionPanel, { ...props, variant: 'page' }));
    }

    function renderSettingsSection(props) {
      return h(React.Fragment, null, h('style', null, CSS), h(EvolutionPanel, { ...props, variant: 'settings' }));
    }

    function SidebarPanelIcon(props) {
      const sz = typeof props?.size === 'number' ? props.size : 18;
      return h(
        'svg',
        {
          width: sz,
          height: sz,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.5,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
        },
        h('path', { d: 'M12 3a9 9 0 1 0 9 9' }),
        h('path', { d: 'M12 7v5l3 3' }),
        h('path', { d: 'M17 3l3 3-3 3' }),
      );
    }

    function SettingsSectionIcon(props) {
      return h(SidebarPanelIcon, { size: typeof props?.size === 'number' ? props.size : 16 });
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('main', () =>
          ctx.slots.register({ name: 'main', key: 'dsh-evolution' }, renderPage),
        );
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: 'dsh-evolution',
              order: 15,
              label: () => 'DSH 进化',
            },
            SidebarPanelIcon,
          ),
        );
        ctx.slots.inject('settings.section', () =>
          ctx.slots.register(
            {
              name: 'settings.section',
              id: 'dsh-evolution',
              order: 30,
              label: () => 'DSH 进化',
            },
            renderSettingsSection,
          ),
        );
        ctx.slots.inject('settings.section.icon', () =>
          ctx.slots.register({ name: 'settings.section.icon', id: 'dsh-evolution' }, SettingsSectionIcon),
        );
      },
    };
  },
});
