(() => {
  const doc = document.documentElement;
  const panels = Array.from(document.querySelectorAll('[data-lang-panel]'));
  const langLinks = Array.from(document.querySelectorAll('[data-set-lang]'));
  const enTextNodes = Array.from(document.querySelectorAll('[data-en]'));
  const enAriaNodes = Array.from(document.querySelectorAll('[data-en-aria-label]'));
  const copyButtons = Array.from(document.querySelectorAll('[data-copy]'));
  const navToggle = document.querySelector('.nav-toggle');
  const nav = document.getElementById('site-nav');
  const navBackdrop = document.querySelector('.nav-backdrop');
  const toast = document.querySelector('.toast');

  const originalText = new WeakMap();
  const originalAria = new WeakMap();

  enTextNodes.forEach((node) => originalText.set(node, node.innerHTML));
  enAriaNodes.forEach((node) => originalAria.set(node, node.getAttribute('aria-label') || ''));

  const meta = {
    zh: {
      title: 'DSH 进化 — 闭环技能自进化 | dsh-evolution',
      description:
        'DSH 进化（dsh-evolution）：回合后只读复盘、四道代码级闸门、SHA-256 账本回滚、Tidy 分组审阅与桌面/手机 PWA。',
    },
    en: {
      title: 'DSH Evolution — closed-loop skill evolution | dsh-evolution',
      description:
        'DSH Evolution (dsh-evolution): read-only post-turn review, four code-level gates, SHA-256 ledger rollback, Tidy review, and a desktop/mobile PWA for DeepSeek Harness.',
    },
  };

  let currentLang = doc.dataset.lang === 'en' ? 'en' : 'zh';
  let toastTimer = 0;

  function setMetaContent(selector, value) {
    const node = document.querySelector(selector);
    if (node) node.setAttribute('content', value);
  }

  function applyLang(lang, options = {}) {
    const next = lang === 'en' ? 'en' : 'zh';
    const { persist = true, updateUrl = true } = options;
    currentLang = next;

    doc.dataset.lang = next;
    doc.lang = next === 'en' ? 'en' : 'zh-CN';

    panels.forEach((panel) => {
      panel.setAttribute('aria-hidden', panel.dataset.langPanel === next ? 'false' : 'true');
    });

    langLinks.forEach((link) => {
      link.setAttribute('aria-pressed', String(link.dataset.setLang === next));
    });

    enTextNodes.forEach((node) => {
      node.innerHTML = next === 'en' ? node.dataset.en : originalText.get(node);
    });

    enAriaNodes.forEach((node) => {
      node.setAttribute('aria-label', next === 'en' ? node.dataset.enAriaLabel : originalAria.get(node));
    });

    copyButtons.forEach((button) => {
      const label =
        next === 'en'
          ? button.dataset.copyLabelEn || 'Copy'
          : button.dataset.copyLabelZh || '复制';
      button.setAttribute('aria-label', label);
      button.setAttribute('title', label);
    });

    document.title = meta[next].title;
    setMetaContent('meta[name="description"]', meta[next].description);
    setMetaContent('meta[property="og:title"]', meta[next].title);
    setMetaContent('meta[property="og:description"]', meta[next].description);
    setMetaContent('meta[name="twitter:title"]', meta[next].title);
    setMetaContent('meta[name="twitter:description"]', meta[next].description);

    if (persist) {
      try {
        localStorage.setItem('dsh-evo-lang', next);
      } catch (error) {}
    }

    if (updateUrl) {
      const url = new URL(window.location.href);
      url.searchParams.set('lang', next);
      window.history.replaceState(null, '', url);
    }

    closeNav();
  }

  function showToast(message) {
    if (!toast) return;
    window.clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.add('show');
    toastTimer = window.setTimeout(() => toast.classList.remove('show'), 1800);
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (error) {}
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(area);
      return ok;
    } catch (error) {
      return false;
    }
  }

  function selectCode(button) {
    const code = button.parentElement && button.parentElement.querySelector('code');
    if (!code) return false;
    try {
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      return true;
    } catch (error) {
      return false;
    }
  }

  function closeNav() {
    if (!nav || !navToggle) return;
    nav.classList.remove('is-open');
    navToggle.setAttribute('aria-expanded', 'false');
    if (navBackdrop) navBackdrop.hidden = true;
  }

  langLinks.forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      applyLang(link.dataset.setLang, { persist: true, updateUrl: true });
    });
  });

  if (navToggle && nav) {
    navToggle.addEventListener('click', () => {
      const open = nav.classList.toggle('is-open');
      navToggle.setAttribute('aria-expanded', String(open));
      if (navBackdrop) navBackdrop.hidden = !open;
    });

    nav.addEventListener('click', (event) => {
      if (event.target.closest('a')) closeNav();
    });

    document.addEventListener('click', (event) => {
      if (!nav.classList.contains('is-open')) return;
      if (nav.contains(event.target) || navToggle.contains(event.target)) return;
      closeNav();
    });

    if (navBackdrop) {
      navBackdrop.addEventListener('click', closeNav);
    }

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeNav();
    });

    window.addEventListener('resize', () => {
      if (window.innerWidth > 880) closeNav();
    });
  }

  copyButtons.forEach((button) => {
    button.addEventListener('click', async () => {
      const text = button.dataset.copy || '';
      const ok = await copyText(text);
      if (ok) {
        button.classList.add('is-copied');
        window.setTimeout(() => button.classList.remove('is-copied'), 1400);
        showToast(currentLang === 'en' ? 'Copied to clipboard' : '已复制到剪贴板');
      } else if (selectCode(button)) {
        showToast(
          currentLang === 'en'
            ? 'Command selected — press Ctrl/Cmd+C'
            : '已选中命令，请按 Ctrl/Cmd+C'
        );
      } else {
        showToast(currentLang === 'en' ? 'Copy failed — select the command manually' : '复制失败，请手动选择命令');
      }
    });
  });

  const initialUrlLang = new URLSearchParams(window.location.search).get('lang');
  applyLang(currentLang, {
    persist: initialUrlLang === 'zh' || initialUrlLang === 'en',
    updateUrl: false,
  });
})();