document.addEventListener("DOMContentLoaded", () => {
  const tabsList = document.getElementById("tabs");
  const tabsCount = document.getElementById("tabsCount");
  const emptyTabs = document.getElementById("emptyTabs");
  const toggleTabsButton = document.getElementById("toggleTabsButton");
  const tabsPanel = document.getElementById("tabsPanel");
  const advancedToggle = document.getElementById("advancedToggle");
  const advancedPanel = document.getElementById("advancedPanel");
  const feedbackBanner = document.getElementById("feedbackBanner");

  // Dedupe elements
  const dedupeCard = document.getElementById("dedupeCard");
  const dedupeGearBtn = document.getElementById("dedupeGearBtn");
  const dedupeAdvancedPanel = document.getElementById("dedupeAdvancedPanel");
  const dedupeEnabled = document.getElementById("dedupeEnabled");
  const dedupeAutoGroup = document.getElementById("dedupeAutoGroup");
  const dedupeStatusPill = document.getElementById("dedupeStatusPill");
  const formTabsWrapper = document.getElementById("formTabsWrapper");
  const formTabsCount = document.getElementById("formTabsCount");
  const removeDupesBtn = document.getElementById("removeDupesBtn");
  const dedupeKeepTab = document.getElementById("dedupeKeepTab");
  const dedupeGroupColor = document.getElementById("dedupeGroupColor");
  const dedupeCollapseGroups = document.getElementById("dedupeCollapseGroups");
  const dedupeProtectForms = document.getElementById("dedupeProtectForms");
  const dedupeIgnoreHash = document.getElementById("dedupeIgnoreHash");
  const dedupeIgnoreQuery = document.getElementById("dedupeIgnoreQuery");

  // Unblur elements
  const unblurCard = document.getElementById("unblurCard");
  const unblurGearBtn = document.getElementById("unblurGearBtn");
  const unblurAdvancedPanel = document.getElementById("unblurAdvancedPanel");
  const unblurEnabled = document.getElementById("unblurEnabled");
  const unblurAutoRun = document.getElementById("unblurAutoRun");
  const unblurAggressive = document.getElementById("unblurAggressive");
  const unblurStatusPill = document.getElementById("unblurStatusPill");
  const unblurRunBtn = document.getElementById("unblurRunBtn");
  const unblurToggleTabBtn = document.getElementById("unblurToggleTabBtn");
  const unblurWatchDom = document.getElementById("unblurWatchDom");
  const unblurShowToast = document.getElementById("unblurShowToast");
  const unblurBadgeColor = document.getElementById("unblurBadgeColor");

  // Tab Manager general options
  const globalGearBtn = document.getElementById("globalGearBtn");
  const globalSettingsPanel = document.getElementById("globalSettingsPanel");
  const tmDebounceMs = document.getElementById("tmDebounceMs");
  const tmBadgeColor = document.getElementById("tmBadgeColor");
  const tmDedupeImport = document.getElementById("tmDedupeImport");
  const tmActivateImported = document.getElementById("tmActivateImported");
  const badgeRadios = document.querySelectorAll('input[name="badgeMode"]');

  function showFeedback(text, isError = false) {
    if (!text) {
      feedbackBanner.hidden = true;
      return;
    }
    feedbackBanner.textContent = text;
    feedbackBanner.classList.toggle("error", isError);
    feedbackBanner.hidden = false;
  }

  function closePanels() {
    tabsPanel.hidden = true;
    advancedPanel.hidden = true;
    toggleTabsButton.setAttribute("aria-expanded", "false");
    advancedToggle.setAttribute("aria-expanded", "false");
  }

  async function updateSetting(section, patch) {
    const res = await chrome.runtime.sendMessage({
      type: "update-settings",
      section,
      patch,
    });
    if (!res?.ok) {
      showFeedback(res?.error || "Falha ao salvar configuração.", true);
    }
    await refreshDashboard();
  }

  async function refreshDashboard() {
    const state = await chrome.runtime.sendMessage({ type: "get-dashboard-state" });
    if (!state?.ok) return;

    const { settings, dedupeStats, unblurStatus } = state;

    // Tab Manager settings & badge radio
    const tm = settings.tabManager || {};
    tmBadgeColor.value = tm.badgeColor || "blue";
    tmDedupeImport.checked = tm.dedupeImport !== false;
    tmActivateImported.checked = Boolean(tm.activateImported);
    tmDebounceMs.value = String(tm.debounceMs || 350);
    const activeBadgeMode = tm.badgeMode || "tabs";
    badgeRadios.forEach((radio) => {
      radio.checked = radio.value === activeBadgeMode;
    });

    // Window tabs count
    const winCount = dedupeStats.windowTabs || 0;
    tabsCount.textContent = `${winCount} ${winCount === 1 ? "aba" : "abas"}`;

    // Dedupe UI
    dedupeEnabled.checked = Boolean(settings.dedupe.enabled);
    dedupeAutoGroup.checked = Boolean(settings.dedupe.autoGroup);
    dedupeKeepTab.value = settings.dedupe.keepTab;
    dedupeGroupColor.value = settings.dedupe.groupColor || "red";
    dedupeCollapseGroups.checked = Boolean(settings.dedupe.collapseGroups);
    dedupeProtectForms.checked = Boolean(settings.dedupe.protectForms);
    dedupeIgnoreHash.checked = Boolean(settings.dedupe.ignoreHash);
    dedupeIgnoreQuery.checked = Boolean(settings.dedupe.ignoreQuery);
    dedupeCard.classList.toggle("is-disabled", !settings.dedupe.enabled);

    formTabsWrapper.hidden = !settings.dedupe.protectForms;
    formTabsCount.textContent = String(dedupeStats.formTabs || 0);
    const dupes = dedupeStats.duplicateTabs || 0;

    dedupeStatusPill.classList.remove("active", "warn");
    if (!settings.dedupe.enabled) {
      dedupeStatusPill.textContent = "Desativado";
      removeDupesBtn.disabled = true;
      removeDupesBtn.textContent = "Dedupe desativado";
    } else if (dupes > 0) {
      dedupeStatusPill.textContent = `${dupes} duplicata${dupes > 1 ? "s" : ""}`;
      dedupeStatusPill.classList.add("warn");
      removeDupesBtn.disabled = false;
      removeDupesBtn.textContent = `Remover ${dupes} duplicada${dupes > 1 ? "s" : ""}`;
    } else {
      dedupeStatusPill.textContent = "Limpo";
      dedupeStatusPill.classList.add("active");
      removeDupesBtn.disabled = true;
      removeDupesBtn.textContent = "Nenhuma duplicata";
    }

    // Unblur UI
    unblurEnabled.checked = Boolean(settings.unblur.enabled);
    unblurAutoRun.checked = Boolean(settings.unblur.autoRun);
    unblurAggressive.checked = Boolean(settings.unblur.aggressive);
    unblurWatchDom.checked = Boolean(settings.unblur.watchDom);
    unblurShowToast.checked = Boolean(settings.unblur.showToast);
    unblurBadgeColor.value = settings.unblur.badgeColor || "purple";
    unblurCard.classList.toggle("is-disabled", !settings.unblur.enabled);

    unblurStatusPill.classList.remove("active", "warn");
    if (!settings.unblur.enabled) {
      unblurStatusPill.textContent = "Desativado";
      unblurToggleTabBtn.textContent = "Ativar nesta aba";
    } else if (unblurStatus.active) {
      unblurStatusPill.textContent = `Ativo · ${unblurStatus.count}`;
      unblurStatusPill.classList.add("active");
      unblurToggleTabBtn.textContent = "Desativar aba";
    } else {
      unblurStatusPill.textContent = "Inativo";
      unblurToggleTabBtn.textContent = "Ativar aba";
    }
  }

  dedupeGearBtn.addEventListener("click", () => {
    const willOpen = dedupeAdvancedPanel.hidden;
    dedupeAdvancedPanel.hidden = !willOpen;
    dedupeGearBtn.setAttribute("aria-expanded", String(willOpen));
  });

  unblurGearBtn.addEventListener("click", () => {
    const willOpen = unblurAdvancedPanel.hidden;
    unblurAdvancedPanel.hidden = !willOpen;
    unblurGearBtn.setAttribute("aria-expanded", String(willOpen));
  });

  globalGearBtn.addEventListener("click", () => {
    const willOpen = globalSettingsPanel.hidden;
    globalSettingsPanel.hidden = !willOpen;
    globalGearBtn.setAttribute("aria-expanded", String(willOpen));
  });

  badgeRadios.forEach((radio) => {
    radio.addEventListener("change", () => {
      if (radio.checked) {
        updateSetting("tabManager", { badgeMode: radio.value });
      }
    });
  });

  tmDebounceMs.addEventListener("change", () => {
    const val = Math.min(5000, Math.max(100, Number(tmDebounceMs.value) || 350));
    tmDebounceMs.value = String(val);
    updateSetting("tabManager", { debounceMs: val });
  });

  tmBadgeColor.addEventListener("change", () => {
    updateSetting("tabManager", { badgeColor: tmBadgeColor.value });
  });
  tmDedupeImport.addEventListener("change", () => {
    updateSetting("tabManager", { dedupeImport: tmDedupeImport.checked });
  });
  tmActivateImported.addEventListener("change", () => {
    updateSetting("tabManager", { activateImported: tmActivateImported.checked });
  });

  // Dedupe events
  dedupeEnabled.addEventListener("change", () => {
    updateSetting("dedupe", { enabled: dedupeEnabled.checked });
  });
  dedupeAutoGroup.addEventListener("change", () => {
    updateSetting("dedupe", { autoGroup: dedupeAutoGroup.checked });
  });
  dedupeKeepTab.addEventListener("change", () => {
    updateSetting("dedupe", { keepTab: dedupeKeepTab.value });
  });
  dedupeGroupColor.addEventListener("change", () => {
    updateSetting("dedupe", { groupColor: dedupeGroupColor.value });
  });
  dedupeCollapseGroups.addEventListener("change", () => {
    updateSetting("dedupe", { collapseGroups: dedupeCollapseGroups.checked });
  });
  dedupeProtectForms.addEventListener("change", () => {
    updateSetting("dedupe", { protectForms: dedupeProtectForms.checked });
  });
  dedupeIgnoreHash.addEventListener("change", () => {
    updateSetting("dedupe", { ignoreHash: dedupeIgnoreHash.checked });
  });
  dedupeIgnoreQuery.addEventListener("change", () => {
    updateSetting("dedupe", { ignoreQuery: dedupeIgnoreQuery.checked });
  });

  removeDupesBtn.addEventListener("click", async () => {
    removeDupesBtn.disabled = true;
    removeDupesBtn.textContent = "Removendo...";
    const res = await chrome.runtime.sendMessage({ type: "remove-duplicates" });
    if (res?.ok) {
      showFeedback(
        res.removed > 0
          ? `${res.removed} aba(s) duplicada(s) fechada(s).`
          : "Nenhuma duplicata para remover."
      );
    } else {
      showFeedback(res?.error || "Erro ao remover duplicatas.", true);
    }
    await refreshDashboard();
    if (!tabsPanel.hidden) await renderTabs();
  });

  // Unblur events
  unblurEnabled.addEventListener("change", () => {
    updateSetting("unblur", { enabled: unblurEnabled.checked });
  });
  unblurAutoRun.addEventListener("change", () => {
    updateSetting("unblur", { autoRun: unblurAutoRun.checked });
  });
  unblurAggressive.addEventListener("change", () => {
    updateSetting("unblur", { aggressive: unblurAggressive.checked });
  });
  unblurWatchDom.addEventListener("change", () => {
    updateSetting("unblur", { watchDom: unblurWatchDom.checked });
  });
  unblurShowToast.addEventListener("change", () => {
    updateSetting("unblur", { showToast: unblurShowToast.checked });
  });
  unblurBadgeColor.addEventListener("change", () => {
    updateSetting("unblur", { badgeColor: unblurBadgeColor.value });
  });

  unblurRunBtn.addEventListener("click", async () => {
    unblurRunBtn.disabled = true;
    unblurRunBtn.textContent = "Aplicando...";
    const res = await chrome.runtime.sendMessage({ type: "unblur-run-active" });
    unblurRunBtn.disabled = false;
    unblurRunBtn.textContent = "Remover blur agora";

    if (res?.ok) {
      showFeedback(
        res.count > 0
          ? `Unblur aplicado (${res.count} ajuste(s)).`
          : "Unblur ativo nesta aba."
      );
    } else {
      showFeedback(res?.error || "Não foi possível aplicar nesta aba.", true);
    }
    await refreshDashboard();
  });

  unblurToggleTabBtn.addEventListener("click", async () => {
    unblurToggleTabBtn.disabled = true;
    const res = await chrome.runtime.sendMessage({ type: "unblur-toggle-active" });
    unblurToggleTabBtn.disabled = false;

    if (res?.ok) {
      showFeedback(res.active ? "Unblur ativado nesta aba." : "Unblur desativado nesta aba.");
    } else {
      showFeedback(res?.error || "Não foi possível alternar nesta aba.", true);
    }
    await refreshDashboard();
  });

  // Tab list & Import/Export
  toggleTabsButton.addEventListener("click", async () => {
    const willOpen = tabsPanel.hidden;
    closePanels();
    if (willOpen) {
      await renderTabs();
      tabsPanel.hidden = false;
      toggleTabsButton.setAttribute("aria-expanded", "true");
    }
  });

  advancedToggle.addEventListener("click", () => {
    const willOpen = advancedPanel.hidden;
    closePanels();
    if (willOpen) {
      advancedPanel.hidden = false;
      advancedToggle.setAttribute("aria-expanded", "true");
    }
  });

  document.getElementById("saveTabsButton").addEventListener("click", exportTabs);
  document.getElementById("importTabsButton").addEventListener("click", () => {
    chrome.tabs.create({ url: chrome.runtime.getURL("import.html") });
  });

  async function renderTabs() {
    const tabs = await chrome.tabs.query({ currentWindow: true });
    tabsList.innerHTML = "";
    emptyTabs.hidden = tabs.length > 0;

    tabs.forEach((tab) => {
      const item = document.createElement("li");
      item.className = "tab-item";

      const favicon = document.createElement("img");
      favicon.className = "tab-favicon" + (tab.favIconUrl ? "" : " placeholder");
      favicon.alt = "";
      if (tab.favIconUrl) {
        favicon.src = tab.favIconUrl;
      }

      const link = document.createElement("button");
      link.type = "button";
      link.className = "tab-link";
      link.textContent = tab.title || tab.url || "Aba sem título";
      link.title = tab.url || "";
      link.addEventListener("click", () => chrome.tabs.update(tab.id, { active: true }));

      const closeButton = document.createElement("button");
      closeButton.type = "button";
      closeButton.className = "close-btn";
      closeButton.setAttribute("aria-label", "Fechar aba");
      closeButton.textContent = "✕";
      closeButton.addEventListener("click", async (event) => {
        event.stopPropagation();
        await chrome.tabs.remove(tab.id);
        await renderTabs();
        await refreshDashboard();
      });

      item.append(favicon, link, closeButton);
      tabsList.appendChild(item);
    });
  }

  async function exportTabs() {
    try {
      const tabs = await chrome.tabs.query({ currentWindow: true });
      const payload = tabs.map((tab) => ({
        title: tab.title || "",
        url: tab.url || "",
      }));
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      const date = new Date().toISOString().slice(0, 10);

      anchor.href = url;
      anchor.download = `tab-manager-${date}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
      showFeedback(`${payload.length} aba(s) exportada(s).`);
    } catch (error) {
      showFeedback("Erro ao exportar abas.", true);
      console.error("Erro ao exportar abas:", error);
    }
  }

  refreshDashboard().catch(console.error);
});
