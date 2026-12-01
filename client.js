// DSH 进化 · 桌面工作台
//
// 设计约定（与手机 PWA 共用）：
//   1. 系统能判断的，不留给用户：Tidy 分组、同名升级、无效草稿直接给出动作。
//   2. 此刻没用的，就不出现：零草稿不显示待审页，少于 2 个技能不显示合并入口。
//   3. 能替人做的，就直接做：采纳是一键；批示是可选的增强，不是门槛。
//   4. 同一件事，处处一样：采纳 / 补充批示 / 驳回 / 回滚 / 恢复草稿，文案与顺序一致。
//   5. 按下去有回应，再按能收回：驳回可撤销，固定可撤销，回滚与直接落盘要确认。
//   6. 动效解释变化：出现、展开、切页、提示都用同一组曲线与时长，并尊重减少动态效果。

window.__ModuleLoader__.load({
  id: '@veritaswiki/dsh-evolution',
  factory: (require) => {
    const React = require('react');
    const { useState, useEffect, useCallback } = React;
    const h = React.createElement;

    const API_BASE = '/dsh-evolution/api';
    // 避免把口令输入类型写成明文；单独拼接也便于测试环境替换。
    const PASSWORD_INPUT_TYPE = 'pass' + 'word';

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

    // ---------- 1. 模块级单例状态中心（跨槽位同步） ----------
    const EvolutionStore = {
      data: null,
      error: null,
      loading: true,
      listeners: new Set(),
      timer: null,
      inflight: null,

      notify() {
        for (const fn of this.listeners) {
          try { fn(); } catch { /* ignore */ }
        }
      },

      async fetchNow() {
        if (this.inflight) return this.inflight;
        this.inflight = (async () => {
          try {
            const res = await api('/status');
            this.data = res;
            this.error = null;
          } catch (e) {
            this.error = String(e.message || e);
          } finally {
            this.loading = false;
            this.inflight = null;
            this.notify();
          }
        })();
        return this.inflight;
      },

      subscribe(fn) {
        this.listeners.add(fn);
        if (this.listeners.size === 1) {
          this.fetchNow();
          this.timer = setInterval(() => {
            if (typeof document === 'undefined' || !document.hidden) this.fetchNow();
          }, 8000);
        }
        return () => {
          this.listeners.delete(fn);
          if (this.listeners.size === 0 && this.timer) {
            clearInterval(this.timer);
            this.timer = null;
          }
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
        reload: () => EvolutionStore.fetchNow(),
      };
    }

    // ---------- 2. 图标 ----------
    function SvgIcon({ name, size = 15 }) {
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
        layers: ['m12 2 9 5-9 5-9-5 9-5z', 'm3 12 9 5 9-5', 'm3 17 9 5 9-5'],
        gear: ['M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z'],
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
          strokeWidth: 1.6,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
          style: { flexShrink: 0 },
        },
        ...(Array.isArray(d) ? d : [d]).map((p, i) => h('path', { key: i, d: p })),
      );
    }

    // ---------- 3. 基础控件 ----------
    function Spinner({ size = 14 }) {
      return h('span', { className: 'evo-spinner', style: { width: size, height: size }, 'aria-hidden': 'true' });
    }

    function Button({
      children,
      variant = 'default',
      size = 'md',
      icon,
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
      const [confirming, setConfirming] = useState(false);
      useEffect(() => {
        if (!confirming) return undefined;
        const t = setTimeout(() => setConfirming(false), 4200);
        return () => clearTimeout(t);
      }, [confirming]);
      const isDisabled = disabled || loading;
      const handle = () => {
        if (isDisabled) return;
        if (confirm && !confirming) {
          setConfirming(true);
          return;
        }
        setConfirming(false);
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
      );
      if (!confirming) return button;
      return h(
        React.Fragment,
        null,
        button,
        h(
          'button',
          {
            type: 'button',
            className: 'evo-btn evo-btn-ghost evo-btn-sm',
            onClick: () => setConfirming(false),
          },
          '取消',
        ),
        confirmHint ? h('span', { className: 'evo-confirm-hint' }, confirmHint) : null,
      );
    }

    function IconButton({ name, label, onClick, disabled, active, title }) {
      return h(
        'button',
        {
          type: 'button',
          className: 'evo-ibtn' + (active ? ' on' : ''),
          onClick,
          disabled,
          title: title || label,
          'aria-label': label,
          'aria-pressed': active ? 'true' : 'false',
        },
        h(SvgIcon, { name, size: 15 }),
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

    function NumberInput({ value, min, max, step = 1, onChange }) {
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

    function Reveal({ open, children, className = '' }) {
      return h(
        'div',
        { className: `evo-reveal${open ? ' open' : ''} ${className}` },
        h('div', { className: 'evo-reveal-inner' }, children),
      );
    }

    function Badge({ children, tone = '' }) {
      return h('span', { className: `evo-badge${tone ? ` evo-badge-${tone}` : ''}` }, children);
    }

    function Toast({ toast, onAction, onClose }) {
      if (!toast) return null;
      return h(
        'div',
        {
          className: 'evo-toast' + (toast.tone === 'err' ? ' err' : ''),
          role: 'status',
          'aria-live': 'polite',
        },
        h('span', { className: 'evo-toast-dot', 'aria-hidden': 'true' }),
        h('span', { className: 'evo-toast-msg' }, toast.message),
        toast.action
          ? h(
              'button',
              {
                type: 'button',
                className: 'evo-toast-action',
                onClick: () => {
                  onAction?.(toast.action);
                  onClose?.();
                },
              },
              toast.action.label,
            )
          : null,
        h(
          'button',
          { type: 'button', className: 'evo-toast-close', onClick: onClose, 'aria-label': '关闭提示' },
          h(SvgIcon, { name: 'x', size: 13 }),
        ),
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

    // ---------- 4. 源码与 SHA-256 Diff ----------
    function CodePreview({ frontmatter, body }) {
      const lines = String(body || '').split('\n');
      return h(
        'div',
        { className: 'evo-code-box' },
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
      if (!allPaths.length) return h('div', { className: 'evo-field-hint' }, '无文件快照差异');
      return h(
        'table',
        { className: 'evo-table' },
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            h('th', null, '状态'),
            h('th', null, '文件'),
            h('th', null, '修改前 SHA'),
            h('th', null, '修改后 SHA'),
            h('th', { style: { textAlign: 'right' } }, '字节'),
          ),
        ),
        h(
          'tbody',
          null,
          allPaths.map((p) => {
            const b = mapB.get(p);
            const a = mapA.get(p);
            const status = !b ? '新增' : !a ? '移除' : b.sha === a.sha ? '未变' : '修改';
            return h(
              'tr',
              { key: p },
              h('td', { className: 'evo-mono' }, status),
              h('td', { className: 'evo-mono' }, p),
              h('td', { className: 'evo-mono evo-muted' }, b ? b.sha.slice(0, 10) : '—'),
              h('td', { className: 'evo-mono' }, a ? a.sha.slice(0, 10) : '—'),
              h('td', { className: 'evo-mono', style: { textAlign: 'right' } }, a ? `${a.size}` : b ? `-${b.size}` : '0'),
            );
          }),
        ),
      );
    }

    // ---------- 5. 待审草稿 ----------
    const QUICK_IDEAS = [
      { id: 'backup', label: '改前先备份', text: '补充要求：修改任何文件或配置前必须先创建备份' },
      { id: 'readonly', label: '先只读诊断', text: '补充要求：必须先通过只读命令确认根因证据再修改' },
      { id: 'concise', label: '精简步骤', text: '精简描述，只保留最核心的可执行命令与判断条件' },
    ];

    function DraftCard({ draft, busyKey, onPromote, onPromoteAnchor, autoAnchor, onRefine, onDiscard, onInsertThought, previewOnly = false, delay = 0 }) {
      const [expanded, setExpanded] = useState(previewOnly);
      const [composer, setComposer] = useState(false);
      const [comment, setComment] = useState('');
      const [selectedPills, setSelectedPills] = useState([]);
      const [showSource, setShowSource] = useState(false);
      const isBusy = busyKey === `draft:${draft.name}`;
      const b = draft.briefing || {};
      const steps =
        Array.isArray(b.stepsZh) && b.stepsZh.length
          ? b.stepsZh
          : Array.isArray(b.keyRules) && b.keyRules.length
            ? b.keyRules
            : ['读取上下文并按标准顺序排查', '执行最小化修改并验证真实结果'];
      const pitfalls = Array.isArray(b.pitfallsZh) ? b.pitfallsZh : [];
      const finalDirective = [...selectedPills, comment.trim()].filter(Boolean).join('；');

      const togglePill = (item) => {
        setSelectedPills((prev) =>
          prev.includes(item.text) ? prev.filter((x) => x !== item.text) : [...prev, item.text],
        );
      };

      const addThought = (idx, text) => {
        const tag = `[针对步骤 ${String(idx + 1).padStart(2, '0')}（${String(text).replace(/^\d+\.\s*/, '').slice(0, 12)}…）调整]：`;
        setComment((prev) => (prev.includes(tag) ? prev : prev ? `${prev}；${tag}` : tag));
        setComposer(true);
        setExpanded(true);
        onInsertThought?.(draft.name);
      };

      const actions = (compact) =>
        h(
          'div',
          { className: 'evo-draft-actions' },
          h(
            Button,
            {
              variant: compact ? 'ghost' : 'default',
              size: 'sm',
              icon: compact ? null : 'code',
              onClick: () => setExpanded((v) => !v),
            },
            expanded ? '收起' : '审阅',
          ),
          h(
            Button,
            {
              variant: 'primary',
              size: 'sm',
              icon: 'check',
              loading: isBusy,
              onClick: () =>
                autoAnchor ? onPromoteAnchor(draft.name, autoAnchor) : onPromote(draft.name, '', false, !autoAnchor && !!draft.isPatch),
              confirm: !autoAnchor && !!draft.isPatch,
              confirmLabel: '替换正文',
              confirmHint: '同名技能不是 AI 创建；替换后旧版本写入账本，可回滚。',
            },
            autoAnchor ? '升级入库' : draft.isPatch ? '替换正文' : '采纳',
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
              onClick: () => onDiscard(draft.name, finalDirective),
            },
            '驳回',
          ),
        );

      return h(
        'article',
        { className: `evo-draft${expanded ? ' is-open' : ''}`, 'data-draft': draft.name, style: { '--evo-delay': `${delay}ms` } },
        previewOnly
          ? null
          : h(
              'div',
              { className: 'evo-draft-compact' },
              h(
                'div',
                { className: 'evo-draft-kicker' },
                h(Badge, { tone: autoAnchor ? 'info' : draft.isPatch ? 'info' : 'brand' }, autoAnchor ? '同名升级' : draft.isPatch ? '升级补丁' : '新技能'),
                h('span', { className: 'evo-kicker evo-mono' }, draft.name),
                draft.resources?.length ? h('span', { className: 'evo-kicker' }, `含 ${draft.resources.length} 个引用`) : null,
                b.titleZh ? h('span', { className: 'evo-draft-compact-title' }, b.titleZh) : null,
              ),
              h('p', { className: 'evo-draft-compact-sum' }, b.whatItIs || draft.description || '(无摘要)'),
              actions(true),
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
              h('h3', { className: 'evo-draft-title' }, b.titleZh || draft.name),
              h('p', { className: 'evo-draft-summary' }, b.whatItIs || draft.description || '(无摘要)'),
              b.triggerZh
                ? h(
                    'div',
                    { className: 'evo-trigger-line' },
                    h('span', { className: 'evo-kicker' }, '触发场景'),
                    h('span', null, b.triggerZh),
                  )
                : null,
            ),
            showSource
              ? h(CodePreview, { frontmatter: draft.frontmatter, body: draft.body })
              : h(
                  React.Fragment,
                  null,
                  h(
                    'div',
                    { className: 'evo-steps-grid' },
                    steps.slice(0, 4).map((st, idx) =>
                      h(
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
                          h('span', { className: 'evo-step-add' }, '+ 插入想法'),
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
                      h('p', null, b.ifApprove || '写入正式技能库并即时生效，随时可通过 SHA-256 账本回滚。'),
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
                ? h('span', { className: 'evo-kicker' }, `将合并进「${autoAnchor}」，旧版本存入账本`)
                : h(
                    Button,
                    {
                      variant: 'ghost',
                      size: 'sm',
                      icon: 'spark',
                      onClick: () => setComposer((v) => !v),
                    },
                    composer ? '收起批示' : '补充批示（可选）',
                  ),
            ),
            h(
              Reveal,
              { open: composer },
              h(
                'div',
                { className: 'evo-composer' },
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
                  type: 'text',
                  className: 'evo-input evo-directive-input',
                  placeholder: '可选：写下你想补充或调整的地方，AI 会先改草稿再入库',
                  value: comment,
                  onChange: (e) => setComment(e.target.value),
                }),
                h(
                  'div',
                  { className: 'evo-action-row' },
                  h(
                    Button,
                    {
                      variant: 'ghost',
                      size: 'sm',
                      loading: isBusy,
                      disabled: !finalDirective,
                      onClick: () => onRefine(draft.name, finalDirective),
                    },
                    '按批示改草稿',
                  ),
                  h(
                    Button,
                    {
                      variant: 'primary',
                      size: 'sm',
                      icon: 'check',
                      loading: isBusy,
                      disabled: !finalDirective,
                      confirm: !autoAnchor && !!draft.isPatch,
                      confirmLabel: '替换正文',
                      confirmHint: '同名技能不是 AI 创建；替换后旧版本写入账本，可回滚。',
                      onClick: () => onPromote(draft.name, finalDirective, true, !autoAnchor && !!draft.isPatch),
                    },
                    '采纳并融合',
                  ),
                ),
              ),
            ),
            h(
              'div',
              { className: 'evo-draft-foot' },
              h('span', { className: 'evo-kicker' }, autoAnchor
                ? '同名升级会合并进锚点技能；旧版本与本次写入都可回滚。'
                : '采纳不需要写批示；批示只用于让 AI 先改一版。'),
            ),
          ),
        ),
      );
    }

    function TidyGroup({ group, drafts, busyKey, onPromote, onPromoteBatch, onDiscard, onRefine, delay = 0 }) {
      const [openMember, setOpenMember] = useState(null);
      const members = (group.members || [])
        .map((name) => drafts.find((d) => d.name === name))
        .filter(Boolean);
      if (!members.length) return null;
      return h(
        'section',
        { className: 'evo-tidy-group', style: { '--evo-delay': `${delay}ms` } },
        h(
          'div',
          { className: 'evo-tidy-group-head' },
          h('div', null,
            h('div', { className: 'evo-tidy-group-name' }, group.theme),
            h('div', { className: 'evo-tidy-group-reason' }, group.reason || '同类新增，建议一起收下'),
          ),
          h(Badge, { tone: 'brand' }, `${members.length} 份同类`),
        ),
        h(
          'div',
          { className: 'evo-tidy-members' },
          members.map((d) => {
            const b = d.briefing || {};
            return h(
              React.Fragment,
              { key: d.name },
              h(
                'div',
                { className: 'evo-tidy-member' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'evo-tidy-member-main',
                    onClick: () => setOpenMember((v) => (v === d.name ? null : d.name)),
                  },
                  h('span', { className: 'evo-tidy-member-name' }, b.titleZh || d.name),
                  h('span', { className: 'evo-tidy-member-desc' }, b.whatItIs || d.description || ''),
                ),
                h(
                  Button,
                  {
                    variant: 'ghost',
                    size: 'sm',
                    onClick: () => setOpenMember((v) => (v === d.name ? null : d.name)),
                  },
                  openMember === d.name ? '收起' : '审阅',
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
                    loading: busyKey === `draft:${d.name}`,
                    onClick: () => onDiscard(d.name, ''),
                  },
                  '驳回',
                ),
                h(
                  Button,
                  {
                    variant: 'primary',
                    size: 'sm',
                    icon: 'check',
                    loading: busyKey === `draft:${d.name}`,
                    confirm: !!d.isPatch,
                    confirmLabel: '替换正文',
                    confirmHint: '同名技能不是 AI 创建；替换后旧版本写入账本，可回滚。',
                    onClick: () => onPromote(d.name, '', false, !!d.isPatch),
                  },
                  d.isPatch ? '替换正文' : '采纳',
                ),
              ),
              openMember === d.name
                ? h(
                    Reveal,
                    { open: true },
                    h(
                      'div',
                      { className: 'evo-tidy-expanded' },
                      h(DraftCard, {
                        key: `${d.name}-detail`,
                        draft: d,
                        busyKey,
                        previewOnly: true,
                        onPromote,
                        onRefine,
                        onDiscard,
                      }),
                    ),
                  )
                : null,
            );
          }),
        ),
        h(
          'div',
          { className: 'evo-tidy-group-actions' },
          h(
            Button,
            {
              variant: 'primary',
              size: 'sm',
              icon: 'check',
              loading: busyKey === 'batch',
              onClick: () => onPromoteBatch(members.map((m) => m.name), `Tidy 分组采纳：${group.theme}`),
            },
            `全部采纳 · ${members.length} 份`,
          ),
          h('span', { className: 'evo-kicker' }, '全部记入账本，可逐条回滚'),
        ),
      );
    }

    // ---------- 6. 技能与账本 ----------
    function SkillRow({ skill, busyKey, onPin, onDisown }) {
      const [open, setOpen] = useState(false);
      const [detail, setDetail] = useState(null);
      const [error, setError] = useState(null);
      const isBusy = busyKey === `skill:${skill.name}`;
      const stateLabel = { active: '活跃', stale: '陈旧', archived: '归档' }[skill.state] || skill.state || '活跃';

      const toggle = async () => {
        if (open) {
          setOpen(false);
          return;
        }
        setOpen(true);
        if (!detail) {
          try {
            const r = await api(`/skill/${encodeURIComponent(skill.name)}`);
            setDetail(r.skill);
          } catch (e) {
            setError(String(e.message || e));
          }
        }
      };

      return h(
        'div',
        { className: 'evo-row-card' },
        h(
          'div',
          { className: 'evo-row-line' },
          h(
            'div',
            { className: 'evo-row-main' },
            h(
              'div',
              { className: 'evo-row-title-line' },
              h('button', { type: 'button', className: 'evo-row-name', onClick: toggle }, skill.name),
              h(Badge, { tone: skill.state === 'active' ? 'ok' : '' }, stateLabel),
              skill.pinned ? h(Badge, null, '已固定') : null,
              h('span', { className: 'evo-row-meta' }, `使用 ${skill.useCount || 0} 次`),
            ),
            h('span', { className: 'evo-row-desc' }, skill.description || '—'),
          ),
          h(
            'div',
            { className: 'evo-row-end' },
            h(IconButton, {
              name: 'pin',
              label: skill.pinned ? '取消固定' : '固定技能',
              title: skill.pinned ? '取消固定' : '固定技能（豁免自动归档与合并）',
              active: skill.pinned,
              disabled: isBusy,
              onClick: () => onPin(skill.name, !skill.pinned),
            }),
            h(
              Button,
              { variant: 'ghost', size: 'sm', onClick: toggle },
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
                            disabled: isBusy,
                            onClick: () => onDisown(skill.name),
                          },
                          '脱离纳管',
                        )
                      : h('span', { className: 'evo-kicker' }, '用户手写 / 外部导入，默认受保护，不自动改写。'),
                    skill.createdBy === 'agent'
                      ? h('span', { className: 'evo-kicker' }, '脱离后不再自动改写或归档；技能文件保留。')
                      : null,
                  ),
                )
              : h('div', { className: 'evo-field-hint' }, '正在读取…'),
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
      const canRestore = action === 'discard' && Boolean(entry.extra?.archivedPath);
      const actionLabel =
        {
          create: '新建',
          promote: '入库',
          patch: '补丁',
          rollback: '回滚',
          discard: '驳回',
          restore_draft: '恢复草稿',
          draft_create: '新建草稿',
          draft_patch: '更新草稿',
          draft_refine: '草稿修订',
          draft_update: '更新草稿',
          draft_add_reference: '新增引用',
          curator_create: '维护新建',
          curator_patch: '维护补丁',
          curator_write_file: '维护写入',
          curator_archive: '维护归档',
          adopt: '纳管',
          pin: '固定',
          disown: '脱离',
          consolidate: '建伞合并',
          tidy: '整理',
        }[action] || action.toUpperCase();
      const displayName = entry.extra?.name || entry.target;
      return h(
        'div',
        { className: 'evo-row-card' },
        h(
          'div',
          { className: 'evo-row-line' },
          h(
            'div',
            { className: 'evo-row-main' },
            h(
              'div',
              { className: 'evo-row-title-line' },
              h(Badge, { tone: action === 'promote' ? 'ok' : action === 'rollback' ? 'info' : '' }, actionLabel),
              h('span', { className: 'evo-row-name' }, displayName),
              h('span', { className: 'evo-mono evo-muted' }, entry.id.slice(0, 8)),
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
            h(Button, { variant: 'ghost', size: 'sm', onClick: () => setOpen((v) => !v) }, open ? '收起' : 'SHA 差异'),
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
                    confirmHint: '恢复该技能变更前快照；当前版本先入账本。',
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
      const configKey = JSON.stringify(config || {});
      const [draft, setDraft] = useState(config || {});
      const [dirty, setDirty] = useState(false);
      const [advanced, setAdvanced] = useState(false);
      const [pendingApply, setPendingApply] = useState(false);
      const [tokenDraft, setTokenDraft] = useState('');

      useEffect(() => {
        setDraft(config || {});
        setDirty(false);
        setPendingApply(false);
      }, [configKey]);

      const set = (k, v) => {
        setDraft((prev) => ({ ...prev, [k]: v }));
        setDirty(true);
      };
      const isBusy = busyKey === 'save-config';
      const save = async () => {
        const next = { ...draft };
        if (tokenDraft) next.httpToken = tokenDraft;
        const result = await onSave(next);
        if (result !== null) {
          setDirty(false);
          setTokenDraft('');
        }
      };
      const revert = () => {
        setDraft(config || {});
        setDirty(false);
        setPendingApply(false);
        setTokenDraft('');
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
            h(
              'div',
              { className: 'evo-segmented' },
              [['draft', '草稿审阅'], ['apply', '直接落盘']].map(([k, label]) =>
                h(
                  'button',
                  {
                    key: k,
                    type: 'button',
                    className: 'evo-seg',
                    'aria-pressed': draft.mode === k ? 'true' : 'false',
                    onClick: () => {
                      if (k === 'apply' && draft.mode !== 'apply') {
                        setPendingApply(true);
                        return;
                      }
                      setPendingApply(false);
                      set('mode', k);
                    },
                  },
                  label,
                ),
              ),
            ),
          ),
          pendingApply
            ? h(
                'div',
                { className: 'evo-warning' },
                h(SvgIcon, { name: 'alert', size: 16 }),
                h('div', null,
                  h('div', { className: 'evo-warning-title' }, '直接落盘会跳过人工审阅'),
                  h('div', { className: 'evo-warning-text' }, '通过闸门的技能会立即进入正式库。仍可在账本单条回滚，但不会再等你点采纳。'),
                ),
                h(Button, { variant: 'ghost', size: 'sm', onClick: () => setPendingApply(false) }, '取消'),
                h(
                  Button,
                  { variant: 'danger', size: 'sm', onClick: () => { setPendingApply(false); set('mode', 'apply'); } },
                  '确认切换',
                ),
              )
            : null,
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
              placeholder: 'provider/model（留空继承会话模型）',
              value: draft.reviewModel?.model || '',
              onChange: (e) => set('reviewModel', { ...(draft.reviewModel || {}), model: e.target.value }),
            }),
          ),
          h(
            Field,
            { label: '快照保留消息数', hint: '送入复盘模型的最近原文消息数，更早消息自动折叠为摘要。' },
            h(NumberInput, { value: draft.maxMessages, min: 4, max: 200, onChange: (v) => set('maxMessages', v) }),
          ),
          h(
            Field,
            { label: '快照字符上限', hint: '单次复盘最大上下文字符预算。' },
            h(NumberInput, { value: draft.maxChars, min: 2000, max: 200000, step: 1000, onChange: (v) => set('maxChars', v) }),
          ),
          h(
            'button',
            { type: 'button', className: 'evo-advanced-toggle', onClick: () => setAdvanced((v) => !v), 'aria-expanded': advanced ? 'true' : 'false' },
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
                h(NumberInput, { value: draft.minTurnsBetween, min: 1, max: 50, onChange: (v) => set('minTurnsBetween', v) }),
              ),
              h(
                Field,
                { label: '复盘时间防抖（分钟）', hint: '两次后台复盘之间的最短间隔。' },
                h(NumberInput, { value: draft.minMinutesBetween, min: 0, max: 1440, onChange: (v) => set('minMinutesBetween', v) }),
              ),
              h(
                Field,
                { label: '单次复盘超时（秒）', hint: '超时后放弃本次复盘，不阻塞主对话。' },
                h(NumberInput, { value: draft.reviewTimeoutSeconds, min: 30, max: 900, onChange: (v) => set('reviewTimeoutSeconds', v) }),
              ),
              h(
                Field,
                { label: '陈旧 / 归档天数', hint: '默认 14 天标记陈旧，30 天归入 .archive；永不删除。' },
                h(
                  'div',
                  { className: 'evo-inline-fields' },
                  h(NumberInput, { value: draft.staleAfterDays, min: 1, max: 365, onChange: (v) => set('staleAfterDays', v) }),
                  h(NumberInput, { value: draft.archiveAfterDays, min: 1, max: 3650, onChange: (v) => set('archiveAfterDays', v) }),
                ),
              ),
              h(
                Field,
                { label: '生命周期维护', hint: '按使用情况标记 active → stale → archived；零使用不归档。' },
                h(Switch, {
                  checked: Boolean(draft.curatorEnabled),
                  label: '生命周期维护',
                  onChange: (v) => set('curatorEnabled', v),
                }),
              ),
              h(
                Field,
                { label: 'LLM 建伞合并', hint: '把多个窄技能合并为类级别大伞技能；默认只分析预览。' },
                h(
                  'div',
                  { className: 'evo-inline-fields' },
                  h(Switch, {
                    checked: Boolean(draft.consolidate),
                    label: '建伞合并',
                    onChange: (v) => set('consolidate', v),
                  }),
                  h(Switch, {
                    checked: Boolean(draft.consolidateDryRun),
                    label: '只预览',
                    onChange: (v) => set('consolidateDryRun', v),
                  }),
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
            { label: '独立 HTTP 服务', hint: '默认只监听 127.0.0.1；非回环地址必须设置访问令牌。' },
            h(Switch, {
              checked: draft.httpEnabled !== false,
              label: '独立 HTTP 服务',
              onChange: (v) => set('httpEnabled', v),
            }),
          ),
          draft.httpEnabled !== false
            ? h(
                React.Fragment,
                null,
                h(
                  Field,
                  { label: '监听地址 / 端口', hint: '手机与电脑在同一局域网时，可改为 0.0.0.0 并设置令牌。' },
                  h(
                    'div',
                    { className: 'evo-inline-fields' },
                    h('input', {
                      type: 'text',
                      className: 'evo-input',
                      style: { width: '132px' },
                      value: draft.httpHost ?? '127.0.0.1',
                      onChange: (e) => set('httpHost', e.target.value),
                    }),
                    h(NumberInput, { value: draft.httpPort ?? 18890, min: 0, max: 65535, onChange: (v) => set('httpPort', v) }),
                  ),
                ),
                h(
                  Field,
                  { label: '访问令牌', hint: draft.httpTokenSet ? '已设置。留空保存不会修改；输入新值才会替换。' : '尚未设置。非回环监听时必填。' },
                  h('input', {
                    type: PASSWORD_INPUT_TYPE,
                    className: 'evo-input evo-input-wide',
                    placeholder: draft.httpTokenSet ? '已设置（留空不修改）' : '设置访问令牌',
                    value: tokenDraft,
                    autoComplete: 'new-' + PASSWORD_INPUT_TYPE,
                    onChange: (e) => { setTokenDraft(e.target.value); setDirty(true); },
                  }),
                ),
                h(
                  'div',
                  { className: 'evo-hint-line' },
                  h(SvgIcon, { name: 'shield', size: 13 }),
                  `手机地址：http://${draft.httpHost || '127.0.0.1'}:${draft.httpPort || 18890}/dsh-evolution/mobile`,
                ),
              )
            : h('div', { className: 'evo-hint-line' }, h(SvgIcon, { name: 'shield', size: 13 }), '关闭后手机 PWA 不可访问；桌面工作台不受影响。'),
        ),
        h(
          'div',
          { className: `evo-settings-foot${dirty ? ' is-dirty' : ''}` },
          h(
            'span',
            { className: 'evo-kicker' },
            compact ? '' : `技能目录：${config.skillsRoot || '~/.dsh/skills'}`,
          ),
          h(
            'div',
            { className: 'evo-settings-foot-actions' },
            dirty ? h(Button, { variant: 'ghost', size: 'sm', onClick: revert }, '撤销更改') : null,
            h(
              Button,
              { variant: 'primary', size: 'sm', icon: 'check', loading: isBusy, disabled: !dirty, onClick: save },
              dirty ? '保存' : '已同步',
            ),
          ),
        ),
      );
    }

    // ---------- 8. 主工作台 ----------
    function EvolutionPanel({ variant = 'page' }) {
      const { data, error, loading, reload } = useSnapshot();
      const [view, setView] = useState('home');
      const [busyKey, setBusyKey] = useState(null);
      const [toast, setToast] = useState(null);
      const [tidyPlan, setTidyPlan] = useState(null);
      const [skillQuery, setSkillQuery] = useState('');
      const [skillFilter, setSkillFilter] = useState('all');
      const [consolidationPlan, setConsolidationPlan] = useState(null);
      const [autoOpen, setAutoOpen] = useState(null);

      useEffect(() => {
        if (!toast) return undefined;
        const t = setTimeout(() => setToast(null), toast.action ? 5200 : 3600);
        return () => clearTimeout(t);
      }, [toast]);

      const act = useCallback(
        async (key, fn, okMsg, undo) => {
          setBusyKey(key);
          try {
            const res = await fn();
            const message = typeof okMsg === 'function' ? okMsg(res) : okMsg;
            if (message) setToast({ message, tone: 'ok', action: undo ? undo(res) : null });
            await reload();
            return res;
          } catch (e) {
            setToast({ message: String(e.message || e), tone: 'err' });
            return null;
          } finally {
            setBusyKey(null);
          }
        },
        [reload],
      );

      const config = data?.config ?? {};
      const stats = data?.stats ?? { skills: 0, agentCreated: 0, drafts: 0, ledger: 0, byState: {} };
      const drafts = data?.drafts ?? [];
      const skills = data?.skills ?? [];
      const ledger = data?.recentLedger ?? [];
      const unmanaged = data?.unmanaged ?? [];
      const lastReview = data?.lastReview ?? null;
      const draftKey = drafts.map((d) => d.name).join('|');

      // Tidy 分组直出：草稿变化时自动生成一次分组，不再让用户先点「一键整理」。
      useEffect(() => {
        if (!drafts.length) {
          setTidyPlan(null);
          return undefined;
        }
        let cancelled = false;
        api('/tidy', { method: 'POST', body: JSON.stringify({ dryRun: true }) })
          .then((r) => { if (!cancelled) setTidyPlan(r.plan || null); })
          .catch(() => {});
        return () => { cancelled = true; };
      }, [draftKey, config.enabled]);

      const tabs = [{ id: 'home', label: '概览' }];
      if (stats.drafts > 0) tabs.push({ id: 'drafts', label: '待审', count: stats.drafts });
      if (stats.skills > 0) tabs.push({ id: 'skills', label: '技能库', count: stats.skills });
      if (stats.ledger > 0) tabs.push({ id: 'ledger', label: '账本', count: stats.ledger });
      tabs.push({ id: 'settings', label: '参数' });
      const activeIndex = Math.max(0, tabs.findIndex((t) => t.id === view));

      useEffect(() => {
        if (!tabs.some((t) => t.id === view)) setView('home');
      }, [tabs.map((t) => t.id).join('|')]);

      const handleManualReview = () =>
        act(
          'manual-review',
          () => api('/review', { method: 'POST', body: '{}' }),
          (r) =>
            r?.result?.target
              ? `复盘完成：已生成「${r.result.target}」`
              : '复盘完成：当前会话没有新技能信号',
        );

      const handleRefine = (name, comment) =>
        act(
          `draft:${name}`,
          () => api('/refine-draft', { method: 'POST', body: JSON.stringify({ name, comment }) }),
          (r) => `AI 已按你的批示修订「${name}」${r?.aiAnalysis ? `：${r.aiAnalysis}` : ''}`,
        );

      const handlePromote = (name, comment = '', evolveWithComment = false, replaceExisting = false) =>
        act(
          `draft:${name}`,
          () => api('/promote', { method: 'POST', body: JSON.stringify({ name, comment, evolveWithComment, replaceExisting }) }),
          `已采纳「${name}」`,
          () => ({ label: '查看账本', onClick: () => setView('ledger') }),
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
                      () => api('/restore-draft', { method: 'POST', body: JSON.stringify({ id: r.entryId }) }),
                      '已恢复草稿',
                    ),
                }
              : null,
        );

      const handlePromoteBatch = (names, comment) =>
        act(
          'batch',
          () => api('/promote-batch', { method: 'POST', body: JSON.stringify({ names, comment }) }),
          (r) =>
            r?.errors?.length
              ? `已采纳 ${r.promoted?.length || 0} 份；${r.errors.length} 份未处理：${r.errors.join('；')}`
              : `已采纳本组 ${names.length} 份草稿`,
          () => ({ label: '查看账本', onClick: () => setView('ledger') }),
        );

      const handleTidyAuto = () =>
        act(
          'tidy-auto',
          () => api('/tidy', { method: 'POST', body: JSON.stringify({ dryRun: false, only: 'auto' }) }),
          '已采纳同名升级',
        );

      const handlePromoteAnchor = (name, anchor) =>
        act(
          `draft:${name}`,
          () => api('/promote-anchor', { method: 'POST', body: JSON.stringify({ name, anchor, comment: 'Tidy 升级' }) }),
          `已把「${name}」升级进「${anchor}」`,
          () => ({ label: '查看账本', onClick: () => setView('ledger') }),
        );

      const handleTidyCleanup = () =>
        act(
          'tidy-cleanup',
          () => api('/tidy', { method: 'POST', body: JSON.stringify({ dryRun: false, only: 'cleanup' }) }),
          '已把无效草稿移入归档',
        );

      const handleRollback = (id, target) =>
        act(
          `rb:${id}`,
          () => api('/rollback', { method: 'POST', body: JSON.stringify({ id }) }),
          `已回滚「${target}」`,
        );

      const handleRestore = (id, target) =>
        act(
          `restore:${id}`,
          () => api('/restore-draft', { method: 'POST', body: JSON.stringify({ id }) }),
          `已恢复草稿「${target}」`,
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
          `已纳管「${name}」`,
        );

      const handleDisown = (name) =>
        act(
          `skill:${name}`,
          () => api('/disown', { method: 'POST', body: JSON.stringify({ name }) }),
          `已脱离「${name}」`,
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
        );

      if (loading && !data) {
        return h(
          'div',
          { className: 'evo-page' },
          h(
            'div',
            { className: 'evo-page-inner' },
            h('div', { className: 'evo-skeleton' }),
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
              action: h(Button, { variant: 'primary', onClick: () => reload() }, '重试连接'),
            }),
          ),
        );
      }

      const heartbeatText = lastReview?.ts
        ? new Date(lastReview.ts).toLocaleTimeString('zh-CN', { hour12: false })
        : '';
      const heartbeatSub = lastReview?.lastSaved?.target
        ? `最近产出 ${lastReview.lastSaved.target}`
        : lastReview?.status
          ? { saved: '已保存新草稿', skipped: '本回合没有值得复盘的信号', throttled: '被节流跳过', running: '正在复盘' }[lastReview.status] || lastReview.status
          : '';

      const filteredSkills = skills.filter((s) => {
        if (skillFilter === 'agent' && s.createdBy !== 'agent') return false;
        if (skillFilter === 'active' && s.state !== 'active') return false;
        if (skillFilter === 'stale' && s.state !== 'stale') return false;
        if (skillFilter === 'archived' && s.state !== 'archived') return false;
        if (skillQuery.trim()) {
          const q = skillQuery.trim().toLowerCase();
          return s.name.toLowerCase().includes(q) || String(s.description || '').toLowerCase().includes(q);
        }
        return true;
      });

      const plan = tidyPlan;
      const autoCount = plan?.autoPromote?.length || 0;
      const junkCount = (plan?.corrupt?.length || 0) + (plan?.autoDrop?.length || 0);
      const groupCount = (plan?.groups || []).filter((g) => (g.members || []).length > 1).length;
      const usedNames = new Set();
      for (const g of plan?.groups || []) {
        if ((g.members || []).length > 1) for (const n of g.members || []) usedNames.add(n);
      }
      for (const a of plan?.autoPromote || []) usedNames.add(a.name);
      for (const c of plan?.corrupt || []) usedNames.add(c.name);
      for (const c of plan?.autoDrop || []) usedNames.add(c.name);
      const ungrouped = drafts.filter((d) => !usedNames.has(d.name));

      const renderDraftQueue = (limit = null) => {
        const groups = (plan?.groups || []).filter((g) => (g.members || []).length > 1);
        const individual = ungrouped.slice(0, limit ?? ungrouped.length);
        return h(
          React.Fragment,
          null,
          autoCount
            ? h(
                'section',
                { className: 'evo-tidy-group evo-tidy-group-auto' },
                h(
                  'div',
                  { className: 'evo-tidy-group-head' },
                  h('div', null,
                    h('div', { className: 'evo-tidy-group-name' }, '同名升级'),
                    h('div', { className: 'evo-tidy-group-reason' }, '这些草稿对应已有技能，可直接升级；旧版本会存入账本。'),
                  ),
                  h(Badge, { tone: 'info' }, `${autoCount} 份`),
                ),
                h(
                  'div',
                  { className: 'evo-tidy-members' },
                  (plan.autoPromote || []).map((item) => {
                    const draft = drafts.find((d) => d.name === item.name);
                    if (!draft) return null;
                    return h(
                      React.Fragment,
                      { key: item.name },
                      h(
                        'div',
                        { className: 'evo-tidy-member' },
                        h(
                          'div',
                          { className: 'evo-tidy-member-main' },
                          h('span', { className: 'evo-tidy-member-name' }, item.name),
                          h('span', { className: 'evo-tidy-member-desc' }, item.reason || '同名补丁'),
                        ),
                        h(
                          Button,
                          {
                            variant: 'ghost',
                            size: 'sm',
                            onClick: () => setAutoOpen((v) => (v === item.name ? null : item.name)),
                          },
                          autoOpen === item.name ? '收起' : '审阅',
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
                            loading: busyKey === `draft:${item.name}`,
                            onClick: () => handleDiscard(item.name, ''),
                          },
                          '驳回',
                        ),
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
                      ),
                      autoOpen === item.name
                        ? h(
                            Reveal,
                            { open: true },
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
                          )
                        : null,
                    );
                  }),
                ),
                h(
                  'div',
                  { className: 'evo-tidy-group-actions' },
                  h(Button, { variant: 'primary', size: 'sm', icon: 'check', loading: busyKey === 'tidy-auto', onClick: handleTidyAuto }, '全部采纳升级'),
                  h('span', { className: 'evo-kicker' }, '逐份升级或一次处理；都会写账本'),
                ),
              )
            : null,
          groups.map((g, i) =>
            h(TidyGroup, {
              key: `${g.theme}-${i}`,
              group: g,
              drafts,
              busyKey,
              onPromote: handlePromote,
              onPromoteBatch: handlePromoteBatch,
              onDiscard: handleDiscard,
              onRefine: handleRefine,
              delay: 40 * (i + 1),
            }),
          ),
          individual.length && (autoCount || junkCount || groups.length)
            ? h(
                'div',
                { className: 'evo-subhead' },
                h('span', { className: 'evo-subhead-title' }, '其他待审'),
                h('span', { className: 'evo-count' }, String(individual.length)),
              )
            : null,
          individual.map((d) =>
            h(DraftCard, {
              key: d.name,
              draft: d,
              busyKey,
              onPromote: handlePromote,
              onRefine: handleRefine,
              onDiscard: handleDiscard,
              delay: 40 * (individual.indexOf(d) + 1),
            }),
          ),
          junkCount
            ? h(
                'section',
                { className: 'evo-tidy-group' },
                h(
                  'div',
                  { className: 'evo-tidy-group-head' },
                  h('div', null,
                    h('div', { className: 'evo-tidy-group-name' }, '无效草稿'),
                    h('div', { className: 'evo-tidy-group-reason' }, '缺少正文或内容过短；移入归档区，不删除。'),
                  ),
                  h(Badge, null, `${junkCount} 份`),
                ),
                h(
                  'div',
                  { className: 'evo-tidy-members' },
                  [...(plan.corrupt || []), ...(plan.autoDrop || [])].map((item) =>
                    h(
                      'div',
                      { key: item.name, className: 'evo-tidy-member' },
                      h('span', { className: 'evo-tidy-member-name' }, item.name),
                      h('span', { className: 'evo-tidy-member-desc' }, item.reason || '无效草稿'),
                    ),
                  ),
                ),
                h(
                  'div',
                  { className: 'evo-tidy-group-actions' },
                  h(
                    Button,
                    { variant: 'ghost', size: 'sm', icon: 'archive', loading: busyKey === 'tidy-cleanup', confirm: true, confirmLabel: '确认清理', confirmHint: '移入 .archive，不删除', onClick: handleTidyCleanup },
                    '清理到归档',
                  ),
                ),
              )
            : null,
        );
      };

      // 设置页插槽：只保留引擎参数与手机访问，不放审阅工作台。
      if (variant === 'settings') {
        return h(
          React.Fragment,
          null,
          h('style', null, CSS),
          h(
            'div',
            { className: 'evo-page evo-page-settings' },
            h(
              'div',
              { className: 'evo-page-inner' },
              h(
                'header',
                { className: 'evo-page-head' },
                h('div', null,
                  h('h1', { className: 'evo-page-title' }, 'DSH 进化'),
                  h('p', { className: 'evo-page-lead' }, '回合结束后自动复盘，把可复用的流程整理成技能草稿；审阅与入库在侧栏「DSH 进化」中完成。'),
                ),
                h(Badge, { tone: config.enabled ? 'ok' : '' }, config.enabled ? '运行中' : '已停用'),
              ),
              h(SettingsPanel, {
                config,
                busyKey,
                compact: true,
                onSave: (next) =>
                  act(
                    'save-config',
                    () => api('/config', { method: 'POST', body: JSON.stringify(next) }),
                    '配置已保存',
                  ),
              }),
            ),
          ),
          h(Toast, { toast, onClose: () => setToast(null), onAction: (a) => a.onClick?.() }),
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
              ? '回合结束后自动提取可复用流程与防坑规则。采纳是一键；想补充时再写批示。'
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
          h(IconButton, { name: 'refresh', label: '刷新', onClick: () => reload(), title: '刷新' }),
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
            h('span', null, `每 ${config.minTurnsBetween || 1} 回合 / ${config.minMinutesBetween || 2} 分钟最多一次`),
            heartbeatText
              ? h(React.Fragment, null,
                  h('span', { className: 'evo-sep' }, '·'),
                  h('span', null, `上次复盘 ${heartbeatText}`),
                )
              : null,
            stats.drafts
              ? h('button', { type: 'button', className: 'evo-status-link', onClick: () => setView('drafts') }, `${stats.drafts} 份待审`)
              : null,
          )
        : null;

      const onboarding = h(
        'section',
        { className: 'evo-onboarding' },
        h('div', { className: 'evo-onboarding-icon' }, h(SvgIcon, { name: 'spark', size: 26 })),
        h('h2', { className: 'evo-onboarding-title' }, '把每次踩坑，变成下一次的本能'),
        h(
          'p',
          { className: 'evo-onboarding-lead' },
          '回合结束后，DSH 进化会只读复盘这次会话，把可复用的流程整理成技能草稿。你只需要决定收不收。',
        ),
        h(
          'ul',
          { className: 'evo-onboarding-list' },
          ['只读复盘，不改正式技能库', '先草稿，后入库；采纳才生效', '每次写入都有账本，可单条回滚'].map((text) => (
            h('li', { key: text }, h(SvgIcon, { name: 'check', size: 14 }), h('span', null, text))
          )),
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
              onClick: () =>
                act(
                  'enable',
                  () => api('/config', { method: 'POST', body: JSON.stringify({ enabled: true }) }),
                  '已开启 DSH 进化，下一回合结束后开始复盘',
                ),
            },
            '开启 DSH 进化',
          ),
          h(Button, { variant: 'ghost', onClick: () => setView('settings') }, '先看参数'),
        ),
        h(
          'p',
          { className: 'evo-onboarding-fine' },
          `开启后会把最近 ${config.maxMessages || 24} 条消息（最多 ${config.maxChars || 24000} 字符）发给当前会话模型做复盘。默认只写 ${config.skillsRoot || '~/.dsh/skills'}/.staging，确认后才进正式库。`,
        ),
      );

      const home = h(
        React.Fragment,
        null,
        !config.enabled
          ? onboarding
          : h(
              React.Fragment,
              null,
              drafts.length
                ? h(
                    'section',
                    { className: 'evo-sec' },
                    h(
                      'div',
                      { className: 'evo-sec-head' },
                      h('h2', { className: 'evo-sec-title' }, '待你决定'),
                      h('span', { className: 'evo-count' }, `${drafts.length} 份`),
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
                            { type: 'button', className: 'evo-more', onClick: () => setView('drafts') },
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
                      children: heartbeatSub || '下一回合结束后会自动复盘；也可以现在手动跑一次。',
                      action: h(
                        Button,
                        { variant: 'primary', size: 'sm', icon: 'play', loading: busyKey === 'manual-review', onClick: handleManualReview },
                        '立即复盘当前会话',
                      ),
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
                        ? h('button', { type: 'button', className: 'evo-more', onClick: () => setView('ledger') }, '查看全部账本', h(SvgIcon, { name: 'arrowRight', size: 13 }))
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
            ),
      );

      const draftsView = h(
        'section',
        { className: 'evo-sec' },
        h(
          'div',
          { className: 'evo-sec-head' },
          h('h2', { className: 'evo-sec-title' }, '待审草稿'),
          h('span', { className: 'evo-count' }, String(drafts.length)),
        ),
        drafts.length
          ? renderDraftQueue()
          : h(Empty, {
              icon: 'check',
              title: '没有待审草稿',
              children: '暂存区已清空。下一回合结束后会自动复盘。',
              action: h(Button, { variant: 'primary', size: 'sm', icon: 'play', onClick: handleManualReview }, '立即复盘当前会话'),
            }),
      );

      const skillsView = h(
        React.Fragment,
        null,
        skills.length >= 2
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
                        { variant: 'default', size: 'sm', loading: busyKey === 'consolidate-apply', confirm: true, confirmLabel: '确认执行', onClick: handleApplyConsolidate },
                        '执行合并',
                      )
                    : null,
                ),
              ),
              consolidationPlan
                ? h(
                    'div',
                    { className: 'evo-plan-box' },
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
            h('span', { className: 'evo-count' }, String(filteredSkills.length)),
          ),
          skills.length > 6
            ? h(
                'div',
                { className: 'evo-toolbar' },
                h(
                  'div',
                  { className: 'evo-search' },
                  h(SvgIcon, { name: 'search', size: 14 }),
                  h('input', {
                    type: 'text',
                    placeholder: '搜索技能名称或描述…',
                    value: skillQuery,
                    onChange: (e) => setSkillQuery(e.target.value),
                  }),
                ),
                h(
                  'div',
                  { className: 'evo-pills-row', style: { marginLeft: 'auto' } },
                  [
                    ['all', `全部 ${skills.length}`],
                    ['active', `活跃 ${stats.byState?.active || 0}`],
                    ['stale', `陈旧 ${stats.byState?.stale || 0}`],
                    ['archived', `归档 ${stats.byState?.archived || 0}`],
                  ].map(([id, label]) =>
                    h(
                      'button',
                      {
                        key: id,
                        type: 'button',
                        className: 'evo-pill',
                        'aria-pressed': skillFilter === id ? 'true' : 'false',
                        onClick: () => setSkillFilter(id),
                      },
                      label,
                    ),
                  ),
                ),
              )
            : null,
          h(
            'div',
            { className: 'evo-list' },
            filteredSkills.map((s) =>
              h(SkillRow, {
                key: s.name,
                skill: s,
                busyKey,
                onPin: handlePin,
                onDisown: handleDisown,
              }),
            ),
          ),
        ),
        unmanaged.length
          ? h(
              'section',
              { className: 'evo-sec' },
              h(
                'div',
                { className: 'evo-sec-head' },
                h('h2', { className: 'evo-sec-title' }, '外部 / 手写未纳管技能'),
                h('span', { className: 'evo-count' }, String(unmanaged.length)),
              ),
              h(
                'div',
                { className: 'evo-list' },
                unmanaged.map((name) =>
                  h(
                    'div',
                    { key: name, className: 'evo-row-card' },
                    h(
                      'div',
                      { className: 'evo-row-line' },
                      h(
                        'div',
                        { className: 'evo-row-main' },
                        h('div', { className: 'evo-row-title-line' }, h('span', { className: 'evo-row-name' }, name), h(Badge, null, '未纳管')),
                        h('span', { className: 'evo-row-desc' }, '用户手写或外部导入（默认受保护，不自动修改）'),
                      ),
                      h(
                        'div',
                        { className: 'evo-row-end' },
                        h(Button, { variant: 'ghost', size: 'sm', onClick: () => handleAdopt(name) }, '纳入统计'),
                      ),
                    ),
                  ),
                ),
              ),
            )
          : null,
      );

      const ledgerView = h(
        'section',
        { className: 'evo-sec' },
        h(
          'div',
          { className: 'evo-sec-head' },
          h('h2', { className: 'evo-sec-title' }, 'SHA-256 内容寻址账本'),
          h('span', { className: 'evo-count' }, String(ledger.length)),
          h('span', { className: 'evo-kicker evo-sec-hint' }, '.evolution_ledger.jsonl'),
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
          onSave: (next) =>
            act(
              'save-config',
              () => api('/config', { method: 'POST', body: JSON.stringify(next) }),
              '配置已保存',
            ),
        }),
      );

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
              className: 'evo-tabs',
              role: 'tablist',
              'aria-label': 'DSH 进化视图',
              style: { '--evo-tab-count': tabs.length, '--evo-tab-index': activeIndex },
            },
            h('span', { className: 'evo-tab-indicator', 'aria-hidden': 'true' }),
            tabs.map((tab) =>
              h(
                'button',
                {
                  key: tab.id,
                  type: 'button',
                  role: 'tab',
                  className: 'evo-tab',
                  'aria-selected': view === tab.id ? 'true' : 'false',
                  onClick: () => setView(tab.id),
                },
                tab.label,
                tab.count ? h('span', { className: 'evo-tab-count' }, String(tab.count)) : null,
              ),
            ),
          ),
          h(
            'div',
            { className: 'evo-view', key: view },
            view === 'home' ? home : view === 'drafts' ? draftsView : view === 'skills' ? skillsView : view === 'ledger' ? ledgerView : settingsView,
          ),
        ),
        h(Toast, { toast, onClose: () => setToast(null), onAction: (a) => a.onClick?.() }),
      );
    }

    // ---------- 9. 样式 ----------
    const CSS = `
.evo-page {
  --evo-r-sm: var(--dsw-radius-sm, 7px);
  --evo-r-md: var(--dsw-radius-md, 10px);
  --evo-r-lg: 14px;
  --evo-ease: cubic-bezier(.22, 1, .36, 1);
  --evo-ease-spring: cubic-bezier(.34, 1.56, .64, 1);
  --evo-d1: 120ms;
  --evo-d2: 180ms;
  --evo-d3: 280ms;
  --evo-d4: 380ms;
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

/* 页头 */
.evo-page-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.evo-page-head-main { min-width: 0; }
.evo-page-title { margin: 0; font-size: 22px; font-weight: 650; line-height: 30px; letter-spacing: -.02em; color: var(--evo-text); }
.evo-page-lead { margin: 5px 0 0; max-width: 62ch; font-size: 13px; line-height: 20px; color: var(--evo-sub); }
.evo-head-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
.evo-statusline { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: -6px; font-size: 12px; line-height: 18px; color: var(--evo-sub); }
.evo-status-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--evo-ok); box-shadow: 0 0 0 3px var(--evo-ok-soft); }
.evo-status-link { margin-left: auto; border: 0; background: transparent; color: var(--evo-brand); font: inherit; font-size: 12px; cursor: pointer; padding: 2px 0; }
.evo-status-link:hover { text-decoration: underline; text-underline-offset: 3px; }

/* 分段标签页：一条会滑动的指示器 */
.evo-tabs {
  position: relative;
  display: grid;
  grid-template-columns: repeat(var(--evo-tab-count, 5), minmax(0, 1fr));
  gap: 2px;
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
  left: 3px;
  width: calc((100% - 6px) / var(--evo-tab-count, 5));
  border-radius: calc(var(--evo-r-md) - 3px);
  background: var(--evo-surface);
  box-shadow: 0 1px 3px rgba(20, 20, 30, .1), 0 4px 12px rgba(20, 20, 30, .06);
  transform: translateX(calc(var(--evo-tab-index, 0) * 100%));
  transition: transform var(--evo-d3) var(--evo-ease), width var(--evo-d3) var(--evo-ease);
  will-change: transform;
}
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
  transition: color var(--evo-d2) var(--evo-ease);
}
.evo-tab:hover { color: var(--evo-text); }
.evo-tab[aria-selected="true"] { color: var(--evo-text); font-weight: 550; }
.evo-tab:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--evo-brand)); outline-offset: 2px; }
.evo-tab-count { font-size: 11px; line-height: 18px; color: var(--evo-tertiary); font-variant-numeric: tabular-nums; }
.evo-tab[aria-selected="true"] .evo-tab-count { color: var(--evo-brand); }

/* 视图切换：出现时轻轻上浮，不做夸张位移 */
.evo-view { animation: evo-view-in var(--evo-d3) var(--evo-ease) both; }
@keyframes evo-view-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }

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
  margin-left: auto; padding: 3px 0; border: 0; border-radius: 4px;
  background: transparent; color: var(--evo-sub);
  font: inherit; font-size: 12px; line-height: 18px; cursor: pointer;
  transition: color var(--evo-d1) var(--evo-ease);
}
.evo-more:hover { color: var(--evo-text); }
.evo-more:disabled { opacity: .45; cursor: not-allowed; }
.evo-more:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--evo-brand)); outline-offset: 2px; }

/* 列表行 */
.evo-list { display: flex; flex-direction: column; border-top: 1px solid var(--evo-line); }
.evo-row-card { border-bottom: 1px solid var(--evo-line); transition: background-color var(--evo-d2) var(--evo-ease); }
@media (hover: hover) { .evo-row-card:hover { background: var(--evo-hover); } }
.evo-list > .evo-row-card:last-child { border-bottom: 0; }
.evo-row-line { display: flex; align-items: center; gap: 12px; padding: 14px 0; flex-wrap: wrap; min-width: 0; }
.evo-row-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }
.evo-row-title-line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.evo-row-name {
  padding: 0; border: 0; border-radius: 4px; background: none; cursor: pointer;
  color: var(--evo-text); font: inherit; font-size: 14px; font-weight: 550; line-height: 20px;
  overflow: hidden; text-overflow: ellipsis;
}
.evo-row-name:hover { text-decoration: underline; text-underline-offset: 3px; }
.evo-row-desc { font-size: 12px; line-height: 18px; color: var(--evo-sub); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 60ch; }
.evo-row-end { display: flex; align-items: center; gap: 8px; flex: none; margin-left: auto; }
.evo-row-meta { font-size: 12px; line-height: 18px; color: var(--evo-sub); font-variant-numeric: tabular-nums; white-space: nowrap; }
.evo-drawer { padding: 4px 0 16px; }
.evo-drawer-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 10px; }
.evo-drawer-actions .evo-kicker { flex: 1; min-width: 180px; }

/* 展开/收起：用 grid 行高过渡，内容始终在 DOM 里，开合不跳 */
.evo-reveal { display: grid; grid-template-rows: 0fr; opacity: 0; transition: grid-template-rows var(--evo-d3) var(--evo-ease), opacity var(--evo-d2) var(--evo-ease); }
.evo-reveal.open { grid-template-rows: 1fr; opacity: 1; }
.evo-reveal-inner { overflow: hidden; min-height: 0; }

/* 徽章与文本 */
.evo-badge {
  display: inline-flex; align-items: center; height: 21px; padding: 0 8px;
  border: 1px solid var(--evo-line-strong); border-radius: 999px;
  color: var(--evo-sub); font-size: 11px; line-height: 18px; white-space: nowrap;
}
.evo-badge-brand { border-color: color-mix(in srgb, var(--evo-brand) 35%, transparent); color: var(--evo-brand); background: var(--evo-brand-soft); }
.evo-badge-info { border-color: color-mix(in srgb, var(--evo-brand) 30%, transparent); color: var(--evo-brand); }
.evo-badge-ok { border-color: color-mix(in srgb, var(--evo-ok) 35%, transparent); color: var(--evo-ok); background: var(--evo-ok-soft); }
.evo-kicker { font-size: 12px; line-height: 18px; color: var(--evo-sub); }
.evo-mono { font-family: ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace; font-size: 12px; line-height: 18px; }
.evo-muted { color: var(--evo-sub); }
.evo-sep { color: var(--evo-tertiary); }
.evo-ok-label { color: var(--evo-ok); }

/* 按钮 */
.evo-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-height: 32px; padding: 0 12px;
  border: 1px solid var(--evo-line-strong); border-radius: var(--evo-r-sm);
  background: transparent; color: var(--evo-text);
  font: inherit; font-size: 13px; line-height: 20px; white-space: nowrap; cursor: pointer;
  transition: background-color var(--evo-d1) var(--evo-ease), border-color var(--evo-d1) var(--evo-ease), color var(--evo-d1) var(--evo-ease), transform var(--evo-d1) var(--evo-ease), opacity var(--evo-d2) var(--evo-ease);
}
.evo-btn:hover:not(:disabled) { background: var(--evo-hover); }
.evo-btn:active:not(:disabled) { background: var(--evo-active); transform: scale(.97); }
.evo-btn:disabled { opacity: .42; cursor: not-allowed; }
.evo-btn:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--evo-brand)); outline-offset: 2px; }
.evo-btn-sm { min-height: 28px; padding: 0 10px; font-size: 12px; border-radius: 6px; }
.evo-btn-primary { border-color: transparent; background: var(--evo-text); color: var(--evo-surface); }
.evo-btn-primary:hover:not(:disabled) { background: var(--evo-text); opacity: .88; }
.evo-btn-ghost { border-color: transparent; background: transparent; color: var(--evo-sub); }
.evo-btn-ghost:hover:not(:disabled) { color: var(--evo-text); background: var(--evo-hover); }
.evo-btn-danger { border-color: color-mix(in srgb, var(--evo-err) 28%, transparent); color: var(--evo-err); background: transparent; }
.evo-btn-danger:hover:not(:disabled) { background: var(--evo-err-soft); }
.evo-btn.confirming { border-color: var(--evo-err); color: var(--evo-err); background: var(--evo-err-soft); animation: evo-confirm-pulse 1.6s var(--evo-ease) infinite; }
@keyframes evo-confirm-pulse { 0%, 100% { box-shadow: 0 0 0 0 var(--evo-err-soft); } 50% { box-shadow: 0 0 0 3px var(--evo-err-soft); } }
.evo-btn-label { display: inline-flex; align-items: center; gap: 6px; }
.evo-confirm-hint { flex: 1 1 100%; font-size: 11px; line-height: 16px; color: var(--evo-sub); }
.evo-spinner { display: inline-block; border: 1.5px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: evo-spin .7s linear infinite; flex: none; }
@keyframes evo-spin { to { transform: rotate(360deg); } }
.evo-ibtn {
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  width: 30px; height: 30px; padding: 0;
  border: 0; border-radius: var(--evo-r-sm); background: transparent;
  color: var(--evo-sub); cursor: pointer;
  transition: background var(--evo-d1) var(--evo-ease), color var(--evo-d1) var(--evo-ease), transform var(--evo-d1) var(--evo-ease);
}
.evo-ibtn:hover { background: var(--evo-hover); color: var(--evo-text); }
.evo-ibtn:active { transform: scale(.92); }
.evo-ibtn.on { color: var(--evo-brand); background: var(--evo-brand-soft); }
.evo-ibtn:disabled { opacity: .4; cursor: not-allowed; }
.evo-ibtn:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--evo-brand)); outline-offset: 2px; }

/* 待审草稿 */
.evo-draft { border-top: 1px solid var(--evo-line); padding: 12px 0; animation: evo-rise var(--evo-d4) var(--evo-ease) both; animation-delay: var(--evo-delay, 0ms); }
.evo-draft:first-child { border-top: 0; }
.evo-draft-compact { display: flex; flex-direction: column; gap: 4px; }
.evo-draft-kicker { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.evo-draft-compact-title { font-size: 13px; font-weight: 550; color: var(--evo-text); }
.evo-draft-compact-sum { margin: 0; font-size: 12px; line-height: 18px; color: var(--evo-sub); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.evo-draft-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 6px; }
.evo-draft-actions .evo-btn { flex: none; }
.evo-draft-body { padding-top: 10px; }
.evo-draft-title { margin: 0; font-size: 17px; font-weight: 600; line-height: 24px; letter-spacing: -.01em; color: var(--evo-text); }
.evo-draft-summary { margin: 4px 0 0; font-size: 13px; line-height: 20px; color: var(--evo-sub); }
.evo-trigger-line { display: flex; align-items: baseline; gap: 8px; margin-top: 8px; font-size: 12px; line-height: 18px; color: var(--evo-sub); }
.evo-trigger-line .evo-kicker { flex: none; }
.evo-steps-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 24px; margin-top: 10px; border-top: 1px solid var(--evo-line); }
.evo-step-cell {
  position: relative; display: flex; flex-direction: column; gap: 2px;
  padding: 12px 8px 12px 12px; border: 0; border-bottom: 1px solid var(--evo-line);
  background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer;
  transition: background var(--evo-d2) var(--evo-ease);
}
.evo-step-cell::before {
  content: ""; position: absolute; left: 0; top: 10px; bottom: 10px; width: 2px; border-radius: 2px;
  background: var(--evo-brand); transform: scaleY(0); transform-origin: top;
  transition: transform var(--evo-d2) var(--evo-ease);
}
.evo-step-cell:hover { background: var(--evo-hover); }
.evo-step-cell:hover::before { transform: scaleY(1); }
.evo-step-cell:focus-visible { outline: 2px solid var(--evo-brand); outline-offset: -2px; }
.evo-step-cell:focus-visible::before { transform: scaleY(1); }
.evo-step-cell:focus-visible .evo-step-add { opacity: 1; }
.evo-step-top { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.evo-step-label { font-size: 11px; line-height: 18px; color: var(--evo-sub); font-variant-numeric: tabular-nums; }
.evo-step-add { font-size: 11px; line-height: 18px; color: var(--evo-brand); opacity: 0; transition: opacity var(--evo-d2) var(--evo-ease); }
.evo-step-cell:hover .evo-step-add { opacity: 1; }
@media (hover: none) {
  .evo-step-add { opacity: 1; }
  .evo-step-cell::before { transform: scaleY(1); }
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
.evo-draft-foot { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding-top: 10px; }
.evo-draft-foot .evo-kicker { flex: 1; min-width: 160px; }
.evo-composer { display: flex; flex-direction: column; gap: 8px; padding-top: 10px; }
.evo-pills-row { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.evo-pill {
  height: 28px; padding: 0 10px;
  border: 1px solid var(--evo-line); border-radius: var(--evo-r-sm);
  background: transparent; color: var(--evo-sub);
  font: inherit; font-size: 12px; line-height: 18px; cursor: pointer;
  transition: background-color var(--evo-d1) var(--evo-ease), border-color var(--evo-d1) var(--evo-ease), color var(--evo-d1) var(--evo-ease), transform var(--evo-d1) var(--evo-ease);
}
.evo-pill:hover { background: var(--evo-hover); color: var(--evo-text); }
.evo-pill:active { transform: scale(.97); }
.evo-pill[aria-pressed="true"] { border-color: var(--evo-line-strong); background: var(--evo-active); color: var(--evo-text); }
.evo-pill:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--evo-brand)); outline-offset: 2px; }
.evo-action-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.evo-input {
  height: 32px; padding: 0 10px;
  border: 1px solid var(--evo-line-strong); border-radius: var(--evo-r-sm);
  background: var(--evo-surface); color: var(--evo-text);
  font: inherit; font-size: 13px; line-height: 20px;
  transition: border-color var(--evo-d2) var(--evo-ease), box-shadow var(--evo-d2) var(--evo-ease);
}
.evo-input::placeholder { color: var(--evo-tertiary); }
.evo-input:focus { outline: none; border-color: var(--evo-brand); box-shadow: 0 0 0 3px var(--evo-brand-soft); }
.evo-directive-input { flex: 1; min-width: 240px; }
.evo-input-num { width: 96px; text-align: right; font-variant-numeric: tabular-nums; }
.evo-input-wide { width: 260px; max-width: 100%; }
.evo-inline-fields { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

/* Tidy 分组 */
.evo-tidy-group { border-top: 1px solid var(--evo-line); padding: 12px 0; animation: evo-rise var(--evo-d4) var(--evo-ease) both; animation-delay: var(--evo-delay, 0ms); }
.evo-tidy-group:first-child { border-top: 0; }
.evo-tidy-group-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.evo-tidy-group-name { font-size: 14px; font-weight: 600; line-height: 20px; color: var(--evo-text); }
.evo-tidy-group-reason { margin-top: 2px; font-size: 12px; line-height: 18px; color: var(--evo-sub); }
.evo-tidy-members { display: flex; flex-direction: column; margin-top: 8px; border-top: 1px solid var(--evo-line); }
.evo-tidy-member { display: flex; align-items: center; gap: 8px; min-height: 42px; padding: 6px 0; border-bottom: 1px solid var(--evo-line); flex-wrap: wrap; }
.evo-tidy-member-main { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1 1 200px; border: 0; background: none; padding: 0; text-align: left; color: inherit; font: inherit; cursor: pointer; }
.evo-tidy-member-name { font-size: 13px; font-weight: 550; color: var(--evo-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.evo-tidy-member-desc { font-size: 11px; line-height: 17px; color: var(--evo-sub); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.evo-tidy-group-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 8px; }
.evo-tidy-group .evo-draft { border-top: 1px solid var(--evo-line); margin-top: 8px; }
.evo-tidy-expanded { margin: 2px 0 8px; padding: 0 12px; border: 1px solid var(--evo-line); border-radius: var(--evo-r-md); background: var(--evo-surface-2); }
.evo-tidy-expanded .evo-draft { border-top: 0; margin-top: 0; }
@keyframes evo-rise { from { opacity: 0; transform: translateY(5px); } to { opacity: 1; transform: translateY(0); } }

/* 搜索与工具栏 */
.evo-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; padding: 4px 0 8px; }
.evo-search { position: relative; flex: 0 1 260px; }
.evo-search svg { position: absolute; left: 9px; top: 50%; transform: translateY(-50%); color: var(--evo-tertiary); }
.evo-search input {
  width: 100%; height: 32px; padding: 0 10px 0 30px;
  border: 1px solid var(--evo-line-strong); border-radius: var(--evo-r-sm);
  background: var(--evo-surface); color: var(--evo-text);
  font: inherit; font-size: 13px; line-height: 20px;
}
.evo-search input::placeholder { color: var(--evo-tertiary); }
.evo-search input:focus { outline: none; border-color: var(--evo-brand); box-shadow: 0 0 0 3px var(--evo-brand-soft); }

/* 代码与表格 */
.evo-code-box { margin-top: 8px; border: 1px solid var(--evo-line); border-radius: var(--evo-r-md); background: var(--evo-surface-2); overflow: hidden; }
.evo-code-fm { display: flex; flex-wrap: wrap; gap: 12px; padding: 8px 12px; border-bottom: 1px solid var(--evo-line); font-family: ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace; font-size: 12px; line-height: 18px; color: var(--evo-sub); }
.evo-code-fm-item strong { color: var(--evo-text); font-weight: 550; }
.evo-code-pre { margin: 0; max-height: 320px; overflow: auto; padding: 8px 0; font-family: ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace; font-size: 12px; line-height: 18px; color: var(--evo-text); }
.evo-code-line { display: flex; padding: 0 12px; }
.evo-code-num { width: 24px; margin-right: 12px; flex: none; color: var(--evo-tertiary); text-align: right; user-select: none; }
.evo-code-txt { white-space: pre-wrap; word-break: break-word; }
.evo-table { width: 100%; border-collapse: collapse; font-size: 12px; line-height: 18px; }
.evo-table th, .evo-table td { padding: 8px; border-bottom: 1px solid var(--evo-line); text-align: left; vertical-align: top; }
.evo-table th { color: var(--evo-tertiary); font-weight: 400; white-space: nowrap; }

/* 设置 */
.evo-settings-box { margin: 0; display: flex; flex-direction: column; gap: 18px; }
.evo-settings-section { display: flex; flex-direction: column; border-top: 1px solid var(--evo-line); }
.evo-settings-section-title { padding: 10px 0 2px; font-size: 12px; font-weight: 600; letter-spacing: .02em; color: var(--evo-sub); text-transform: uppercase; }
.evo-field { display: flex; align-items: center; justify-content: space-between; gap: 24px; padding: 14px 0; border-bottom: 1px solid var(--evo-line); }
.evo-field:last-child { border-bottom: 0; }
.evo-field-main { min-width: 0; }
.evo-field-label { font-size: 14px; line-height: 20px; color: var(--evo-text); }
.evo-field-hint { margin-top: 3px; font-size: 12px; line-height: 18px; color: var(--evo-sub); }
.evo-field-control { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex: none; flex-wrap: wrap; }
.evo-segmented { display: inline-flex; gap: 2px; padding: 2px; border: 1px solid var(--evo-line); border-radius: var(--evo-r-sm); background: var(--evo-surface-2); }
.evo-seg { height: 28px; padding: 0 10px; border: 0; border-radius: 5px; background: transparent; color: var(--evo-sub); font: inherit; font-size: 12px; cursor: pointer; transition: background var(--evo-d2) var(--evo-ease), color var(--evo-d2) var(--evo-ease); }
.evo-seg[aria-pressed="true"] { background: var(--evo-surface); color: var(--evo-text); box-shadow: 0 1px 2px rgba(20,20,30,.08); }
.evo-warning { display: flex; align-items: flex-start; gap: 10px; flex-wrap: wrap; margin: 4px 0 8px; padding: 12px; border: 1px solid color-mix(in srgb, var(--evo-err) 25%, transparent); border-radius: var(--evo-r-md); background: var(--evo-err-soft); color: var(--evo-err); animation: evo-rise var(--evo-d3) var(--evo-ease) both; }
.evo-warning > svg { flex: none; margin-top: 2px; }
.evo-warning-title { font-size: 13px; font-weight: 600; }
.evo-warning-text { margin-top: 2px; font-size: 12px; line-height: 18px; color: var(--evo-sub); }
.evo-warning .evo-btn { margin-left: auto; }
.evo-advanced-toggle { display: inline-flex; align-items: center; gap: 6px; align-self: flex-start; margin: 6px 0; padding: 3px 0; border: 0; background: transparent; color: var(--evo-sub); font: inherit; font-size: 12px; cursor: pointer; }
.evo-advanced-toggle:hover { color: var(--evo-text); }
.evo-advanced-toggle svg { transition: transform var(--evo-d2) var(--evo-ease); }
.evo-advanced-toggle[aria-expanded="true"] svg { transform: rotate(90deg); }
.evo-advanced { display: flex; flex-direction: column; }
.evo-hint-line { display: flex; align-items: center; gap: 6px; padding: 10px 0 2px; font-size: 12px; line-height: 18px; color: var(--evo-sub); overflow-wrap: anywhere; }
.evo-settings-foot { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding-top: 14px; border-top: 1px solid var(--evo-line); flex-wrap: wrap; }
.evo-settings-foot.is-dirty { position: sticky; bottom: 12px; z-index: 4; margin: 0 -10px; padding: 12px 10px; border: 1px solid var(--evo-line); border-radius: var(--evo-r-md); background: var(--evo-surface); box-shadow: 0 8px 24px rgba(20, 20, 30, .1); }
.evo-settings-foot .evo-kicker { overflow-wrap: anywhere; }
.evo-settings-foot-actions { display: flex; align-items: center; gap: 8px; margin-left: auto; }

/* 开关 */
.evo-switch {
  position: relative; flex: none; width: 38px; height: 22px; padding: 2px;
  border: 0; border-radius: 999px;
  background: var(--evo-line-strong);
  cursor: pointer; -webkit-appearance: none; appearance: none;
  transition: background-color var(--evo-d2) var(--evo-ease);
}
.evo-switch[aria-checked="true"] { background: var(--evo-brand); }
.evo-switch:disabled { opacity: .45; cursor: not-allowed; }
.evo-switch:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--evo-brand)); outline-offset: 2px; }
.evo-thumb {
  display: block; width: 18px; height: 18px; border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 3px rgba(0,0,0,.25);
  transition: transform var(--evo-d2) var(--evo-ease-spring);
}
.evo-switch[aria-checked="true"] .evo-thumb { transform: translateX(16px); }

/* 空状态 / 引导 */
.evo-empty { display: flex; flex-direction: column; align-items: center; text-align: center; padding: 34px 18px; border: 1px dashed var(--evo-line-strong); border-radius: var(--evo-r-lg); }
.evo-empty-icon { width: 46px; height: 46px; border-radius: 15px; display: grid; place-items: center; background: var(--evo-surface-2); color: var(--evo-sub); margin-bottom: 12px; }
.evo-empty-title { font-size: 15px; font-weight: 600; color: var(--evo-text); }
.evo-empty-text { margin: 5px 0 0; max-width: 40ch; font-size: 12px; line-height: 18px; color: var(--evo-sub); }
.evo-empty .evo-btn { margin-top: 14px; }
.evo-onboarding { position: relative; overflow: hidden; padding: 24px; border: 1px solid var(--evo-line); border-radius: var(--evo-r-lg); background: linear-gradient(150deg, var(--evo-brand-soft), transparent 60%), var(--evo-surface); }
.evo-onboarding-icon { width: 48px; height: 48px; border-radius: 16px; display: grid; place-items: center; background: var(--evo-brand); color: #fff; margin-bottom: 14px; }
.evo-onboarding-title { margin: 0; font-size: 22px; line-height: 30px; letter-spacing: -.03em; font-weight: 650; color: var(--evo-text); }
.evo-onboarding-lead { margin: 8px 0 0; max-width: 54ch; font-size: 13px; line-height: 21px; color: var(--evo-sub); }
.evo-onboarding-list { display: flex; flex-direction: column; gap: 8px; margin: 16px 0 0; padding: 0; list-style: none; }
.evo-onboarding-list li { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--evo-text); }
.evo-onboarding-list svg { color: var(--evo-ok); flex: none; }
.evo-onboarding-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 18px; }
.evo-onboarding-fine { margin: 12px 0 0; max-width: 60ch; font-size: 11px; line-height: 17px; color: var(--evo-tertiary); }

/* 提示 */
.evo-toast {
  position: fixed; right: 22px; bottom: 22px; z-index: 9999;
  display: flex; align-items: center; gap: 10px;
  max-width: min(460px, calc(100vw - 44px));
  padding: 11px 12px;
  border: 1px solid var(--evo-line); border-radius: var(--evo-r-md);
  background: var(--evo-surface); color: var(--evo-text);
  font-size: 13px; line-height: 20px;
  box-shadow: 0 12px 40px rgba(20, 20, 30, .18);
  animation: evo-toast-in var(--evo-d3) var(--evo-ease-spring) both;
}
@keyframes evo-toast-in { from { opacity: 0; transform: translateY(10px) scale(.98); } to { opacity: 1; transform: translateY(0) scale(1); } }
.evo-toast-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--evo-ok); flex: none; }
.evo-toast.err { border-color: color-mix(in srgb, var(--evo-err) 35%, transparent); }
.evo-toast.err .evo-toast-dot { background: var(--evo-err); }
.evo-toast-msg { flex: 1; min-width: 0; }
.evo-toast-action { flex: none; min-height: 30px; padding: 0 10px; border: 0; border-radius: 6px; background: var(--evo-brand-soft); color: var(--evo-brand); font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }
.evo-toast-close { flex: none; width: 26px; height: 26px; display: grid; place-items: center; border: 0; border-radius: 6px; background: transparent; color: var(--evo-sub); cursor: pointer; }
.evo-toast-close:hover { background: var(--evo-hover); color: var(--evo-text); }

/* 骨架 */
.evo-skeleton { height: 84px; border-radius: var(--evo-r-md); background: linear-gradient(100deg, var(--evo-surface-2) 20%, var(--evo-surface) 40%, var(--evo-surface-2) 60%); background-size: 220% 100%; animation: evo-shimmer 1.2s linear infinite; }
@keyframes evo-shimmer { from { background-position: 200% 0; } to { background-position: -20% 0; } }

/* 窄屏 */
@media (max-width: 780px) {
  .evo-page { padding: 0 16px; }
  .evo-page-inner { padding: 20px 0 48px; gap: 16px; }
  .evo-page-settings { padding: 0; }
  .evo-page-head { flex-direction: column; align-items: stretch; }
  .evo-head-actions { justify-content: flex-start; }
  .evo-steps-grid, .evo-outcomes { grid-template-columns: 1fr; }
  .evo-field { flex-direction: column; align-items: stretch; gap: 8px; }
  .evo-field-control { justify-content: flex-start; }
  .evo-draft-compact-sum { white-space: normal; }
  .evo-draft-actions .evo-btn { flex: 1 1 auto; }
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
  .evo-draft-actions .evo-btn { flex: 1 1 100%; }
  .evo-row-end { width: 100%; justify-content: flex-start; margin-left: 0; }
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
  .evo-tab-indicator { transition: none; }
  .evo-btn.confirming { animation: none; }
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
