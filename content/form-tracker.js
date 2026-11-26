(function () {
  const controls = "input:not([type=hidden]):not([type=button]):not([type=submit]):not([type=reset]):not([type=image]), textarea, select";
  let dirty = false;
  let reporting = false;

  function snapshot() {
    const values = new Map();
    document.querySelectorAll(controls).forEach((el, index) => {
      if (el.disabled || el.readOnly) return;
      const key = el.name || el.id || `${el.tagName}-${index}`;
      if (el.type === "checkbox" || el.type === "radio") {
        values.set(key, el.checked);
      } else {
        values.set(key, el.value);
      }
    });
    return values;
  }

  let baseline = snapshot();

  function evaluateDirty() {
    const current = snapshot();
    if (current.size === 0) {
      return false;
    }
    for (const [key, value] of current.entries()) {
      if (!baseline.has(key)) {
        if (String(value).length > 0) return true;
        continue;
      }
      if (baseline.get(key) !== value) {
        return true;
      }
    }
    return false;
  }

  function report() {
    const next = evaluateDirty();
    if (next === dirty) return;
    dirty = next;
    reporting = true;
    try {
      if (!chrome?.runtime?.id) {
        reporting = false;
        return;
      }
      chrome.runtime.sendMessage({ type: "form-dirty", dirty }, () => {
        reporting = false;
        void chrome.runtime?.lastError;
      });
    } catch {
      reporting = false;
    }
  }

  document.addEventListener("input", report, true);
  document.addEventListener("change", report, true);

  document.addEventListener("submit", () => {
    baseline = snapshot();
    report();
  });

  window.addEventListener("pageshow", () => {
    baseline = snapshot();
    dirty = false;
    report();
  });

  report();
})();
