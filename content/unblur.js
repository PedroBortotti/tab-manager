(function () {
  const ROOT = document.documentElement;
  const STYLE_ID = "utilsbr-unblur-inline";
  const MEDIA_SELECTOR = "img, video, canvas, svg, picture, iframe, embed, object";

  const DEFAULT_SETTINGS = {
    enabled: false,
    autoRun: false,
    aggressive: true,
    watchDom: true,
    showToast: true,
  };

  let settings = { ...DEFAULT_SETTINGS };
  let observer = null;
  let scanTimer = null;
  let lastCount = 0;
  let active = false;
  let scanning = false;

  function safeSendStats(count, isActive) {
    try {
      if (!chrome?.runtime?.id) return;
      chrome.runtime.sendMessage(
        { type: "unblur-stats", count, active: isActive },
        () => void chrome.runtime?.lastError
      );
    } catch {
      // Extension context invalidated after extension reload.
    }
  }

  function hasBlur(value) {
    return typeof value === "string" && /blur\s*\(/i.test(value);
  }

  function stripBlur(value) {
    if (!hasBlur(value)) return null;
    const next = value.replace(/blur\s*\([^)]*\)/gi, "").replace(/\s+/g, " ").trim();
    return next.length ? next : "none";
  }

  function clearElementBlur(el, aggressive) {
    if (!el || el.nodeType !== 1) return 0;
    if (el.id === STYLE_ID) return 0;
    if (el.localName === "utilsbr-unblur-toast") return 0;

    let hits = 0;
    const style = el.style;

    const apply = (prop, value) => {
      style.setProperty(prop, value, "important");
      hits += 1;
    };

    if (aggressive) {
      for (const prop of ["filter", "backdrop-filter"]) {
        try {
          const value = getComputedStyle(el).getPropertyValue(prop);
          if (value && value !== "none") apply(prop, "none");
        } catch {
          // ignore
        }
        const inline = style.getPropertyValue(prop);
        if (inline && inline !== "none") apply(prop, "none");
      }
      return hits;
    }

    for (const prop of ["filter", "backdrop-filter"]) {
      const inline = style.getPropertyValue(prop);
      const cleanedInline = stripBlur(inline);
      if (cleanedInline != null) {
        apply(prop, cleanedInline);
      }
    }

    try {
      const computed = getComputedStyle(el);
      for (const prop of ["filter", "backdrop-filter"]) {
        const value = computed.getPropertyValue(prop);
        const cleaned = stripBlur(value);
        if (cleaned == null) continue;
        apply(prop, cleaned);
      }
    } catch {
      // Cross-origin / detached.
    }

    return hits;
  }

  function walk(root, aggressive) {
    let hits = 0;
    if (!root) return hits;

    const visit = (node) => {
      hits += clearElementBlur(node, aggressive);
      if (node.shadowRoot) {
        hits += walk(node.shadowRoot, aggressive);
      }
    };

    if (root.nodeType === 1) visit(root);

    if (root.querySelectorAll) {
      root.querySelectorAll("*").forEach(visit);
    }

    return hits;
  }

  function ensureOverrideStyle() {
    let el = document.getElementById(STYLE_ID);
    if (el) return el;
    el = document.createElement("style");
    el.id = STYLE_ID;
    el.textContent = `
      html.utilsbr-unblur-on,
      html.utilsbr-unblur-on *:not(utilsbr-unblur-toast),
      html.utilsbr-unblur-on *::before,
      html.utilsbr-unblur-on *::after {
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
      }
      html.utilsbr-unblur-on img,
      html.utilsbr-unblur-on video,
      html.utilsbr-unblur-on canvas,
      html.utilsbr-unblur-on svg,
      html.utilsbr-unblur-on picture,
      html.utilsbr-unblur-on iframe,
      html.utilsbr-unblur-on embed,
      html.utilsbr-unblur-on object,
      html.utilsbr-unblur-on [style*="blur" i],
      html.utilsbr-unblur-on [class*="blur" i],
      html.utilsbr-unblur-on [id*="blur" i] {
        filter: none !important;
        -webkit-filter: none !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
      }
      html.utilsbr-unblur-on.utilsbr-unblur-aggressive,
      html.utilsbr-unblur-on.utilsbr-unblur-aggressive *:not(utilsbr-unblur-toast),
      html.utilsbr-unblur-on.utilsbr-unblur-aggressive *::before,
      html.utilsbr-unblur-on.utilsbr-unblur-aggressive *::after {
        filter: none !important;
        -webkit-filter: none !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
      }
    `;
    (document.head || document.documentElement).appendChild(el);
    return el;
  }

  function showToast(count) {
    if (!settings.showToast) return;
    const host = document.documentElement;
    if (!host) return;

    const prev = host.querySelector("utilsbr-unblur-toast");
    if (prev) prev.remove();

    const toast = document.createElement("utilsbr-unblur-toast");
    toast.textContent =
      count > 0
        ? `Unblur: ${count} ajuste(s) de blur aplicados`
        : "Unblur ativo — blur bloqueado nesta página";
    Object.assign(toast.style, {
      position: "fixed",
      zIndex: "2147483647",
      right: "16px",
      bottom: "16px",
      maxWidth: "280px",
      padding: "10px 14px",
      borderRadius: "8px",
      background: "linear-gradient(135deg, #663399 0%, #48265f 100%)",
      color: "#fff",
      font: "600 13px/1.35 Segoe UI, system-ui, sans-serif",
      boxShadow: "0 4px 16px rgba(72, 38, 95, 0.35)",
      opacity: "1",
      transition: "opacity 0.3s ease",
      pointerEvents: "none",
    });
    host.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = "0";
      setTimeout(() => toast.remove(), 300);
    }, 2800);
  }

  function applyRootClasses(on) {
    ROOT.classList.toggle("utilsbr-unblur-on", on);
    ROOT.classList.toggle("utilsbr-unblur-aggressive", on && settings.aggressive);
  }

  function stopObserver() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (scanTimer) {
      clearTimeout(scanTimer);
      scanTimer = null;
    }
  }

  function scheduleScan() {
    if (scanning || scanTimer) return;
    scanTimer = setTimeout(() => {
      scanTimer = null;
      runScan(false);
    }, 150);
  }

  function startObserver() {
    stopObserver();
    if (!settings.watchDom || !active) return;

    observer = new MutationObserver(() => {
      if (!scanning) scheduleScan();
    });
    observer.observe(ROOT, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["style", "class"],
    });
  }

  function runScan(announce) {
    if (!active || scanning) return lastCount;
    scanning = true;
    ensureOverrideStyle();
    applyRootClasses(true);

    let hits = 0;
    try {
      hits = walk(document.documentElement, settings.aggressive);

      document.querySelectorAll(MEDIA_SELECTOR).forEach((media) => {
        hits += clearElementBlur(media, settings.aggressive);
        let parent = media.parentElement;
        for (let depth = 0; parent && depth < 5; depth += 1) {
          hits += clearElementBlur(parent, settings.aggressive);
          parent = parent.parentElement;
        }
      });
    } catch {
      // ignore
    } finally {
      scanning = false;
    }

    lastCount = hits;
    safeSendStats(hits, true);

    if (announce) showToast(hits);
    return hits;
  }

  function activate(announce) {
    active = true;
    ensureOverrideStyle();
    applyRootClasses(true);
    const count = runScan(announce);
    startObserver();
    return count;
  }

  function deactivate() {
    active = false;
    stopObserver();
    applyRootClasses(false);
    const style = document.getElementById(STYLE_ID);
    if (style) style.remove();
    lastCount = 0;
    safeSendStats(0, false);
  }

  async function loadSettings() {
    try {
      const stored = await chrome.storage.sync.get({ unblur: DEFAULT_SETTINGS });
      settings = { ...DEFAULT_SETTINGS, ...(stored.unblur || {}) };
    } catch {
      settings = { ...DEFAULT_SETTINGS };
    }
    return settings;
  }

  async function syncFromSettings(announce) {
    await loadSettings();
    if (!settings.enabled) {
      deactivate();
      return;
    }
    if (settings.autoRun) {
      activate(announce);
    } else if (active) {
      runScan(false);
      startObserver();
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "unblur-run") {
      loadSettings().then(() => {
        const count = activate(true);
        sendResponse({ ok: true, count, active: true });
      });
      return true;
    }

    if (message?.type === "unblur-stop") {
      deactivate();
      sendResponse({ ok: true, count: 0, active: false });
      return true;
    }

    if (message?.type === "unblur-toggle") {
      loadSettings().then(() => {
        if (active) {
          deactivate();
          sendResponse({ ok: true, count: 0, active: false });
        } else {
          const count = activate(true);
          sendResponse({ ok: true, count, active: true });
        }
      });
      return true;
    }

    if (message?.type === "unblur-get-status") {
      sendResponse({ ok: true, count: lastCount, active });
      return true;
    }

    if (message?.type === "unblur-settings-changed") {
      syncFromSettings(false).then(() => {
        sendResponse({ ok: true, active, count: lastCount });
      });
      return true;
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync" || !changes.unblur) return;
    syncFromSettings(false).catch(() => {});
  });

  loadSettings().then(() => {
    if (settings.enabled && settings.autoRun) {
      activate(false);
    }
  });
})();
