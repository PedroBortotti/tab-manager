const DEFAULT_DEDUPE_SETTINGS = {
  enabled: false,
  autoGroup: true,
  collapseGroups: false,
  protectForms: false,
  keepTab: "last",
  groupColor: "red",
  groupTitle: "",
  formGroupColor: "orange",
  formGroupTitle: "Formulários",
  ignoreHash: true,
  ignoreQuery: false,
};

const DEFAULT_UNBLUR_SETTINGS = {
  enabled: false,
  autoRun: false,
  aggressive: true,
  watchDom: true,
  showToast: true,
  badgeColor: "purple",
};

const DEFAULT_TAB_MANAGER_SETTINGS = {
  dedupeImport: true,
  activateImported: false,
  badgeMode: "tabs", // "tabs" | "dedupe" | "unblur"
  badgeColor: "blue",
  debounceMs: 350,
};

const BADGE_COLOR_HEX = {
  grey: "#5f6368",
  blue: "#2563eb",
  red: "#dc3545",
  yellow: "#d97706",
  green: "#16a34a",
  pink: "#db2777",
  purple: "#663399",
  cyan: "#0891b2",
  orange: "#ea580c",
};

const NO_GROUP = chrome.tabGroups.TAB_GROUP_ID_NONE;

let debounceTimer = null;
let settingsCache = {
  dedupe: { ...DEFAULT_DEDUPE_SETTINGS },
  unblur: { ...DEFAULT_UNBLUR_SETTINGS },
  tabManager: { ...DEFAULT_TAB_MANAGER_SETTINGS },
};
let lastUnblurActive = false;
let lastUnblurCount = 0;
const formDirtyTabs = new Set();
const managedDuplicateGroupIds = new Set();

function normalizeUrl(rawUrl, dedupeSettings) {
  if (!rawUrl || typeof rawUrl !== "string") return null;

  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }

  if (!["http:", "https:", "file:"].includes(url.protocol)) {
    return null;
  }

  url.hash = dedupeSettings.ignoreHash ? "" : url.hash;
  if (dedupeSettings.ignoreQuery) {
    url.search = "";
  }

  const pathname = url.pathname.replace(/\/+$/, "") || "/";
  return `${url.origin}${pathname}${url.search}${url.hash}`.toLowerCase();
}

function hasFormData(tabId) {
  return Boolean(settingsCache.dedupe.protectForms) && formDirtyTabs.has(tabId);
}

async function loadSettings() {
  const stored = await chrome.storage.sync.get({
    dedupe: DEFAULT_DEDUPE_SETTINGS,
    unblur: DEFAULT_UNBLUR_SETTINGS,
    tabManager: DEFAULT_TAB_MANAGER_SETTINGS,
  });
  settingsCache = {
    dedupe: { ...DEFAULT_DEDUPE_SETTINGS, ...(stored.dedupe || {}) },
    unblur: { ...DEFAULT_UNBLUR_SETTINGS, ...(stored.unblur || {}) },
    tabManager: { ...DEFAULT_TAB_MANAGER_SETTINGS, ...(stored.tabManager || {}) },
  };
  return settingsCache;
}

async function saveSectionSettings(section, patch) {
  await loadSettings();
  const next = { ...settingsCache[section], ...patch };
  await chrome.storage.sync.set({ [section]: next });
  settingsCache[section] = next;
  return next;
}

function pickTabToKeep(tabs, keepTab) {
  if (tabs.length === 0) return null;
  if (keepTab === "active") {
    const active = tabs.find((tab) => tab.active);
    if (active) return active;
  }
  if (keepTab === "last") {
    return tabs.reduce((latest, tab) => (tab.id > latest.id ? tab : latest));
  }
  return tabs.reduce((earliest, tab) => (tab.id < earliest.id ? tab : earliest));
}

async function releaseManagedDuplicateGroups() {
  for (const groupId of [...managedDuplicateGroupIds]) {
    try {
      const tabs = await chrome.tabs.query({ groupId });
      if (tabs.length > 0) {
        await chrome.tabs.ungroup(tabs.map((tab) => tab.id));
      }
    } catch {
      // Group may already be gone.
    }
    managedDuplicateGroupIds.delete(groupId);
  }
}

async function releaseGroupsByTitle(title) {
  if (!title) return;
  const groups = await chrome.tabGroups.query({ title });
  for (const group of groups) {
    const tabs = await chrome.tabs.query({ groupId: group.id });
    if (tabs.length === 0) continue;
    await chrome.tabs.ungroup(tabs.map((tab) => tab.id));
  }
}

async function ungroupSingletons(tabsByKey, groupTitle) {
  for (const tabs of tabsByKey.values()) {
    if (tabs.length !== 1) continue;
    const tab = tabs[0];
    if (tab.groupId === NO_GROUP) continue;

    try {
      if (managedDuplicateGroupIds.has(tab.groupId)) {
        await chrome.tabs.ungroup(tab.id);
        continue;
      }
      if (groupTitle) {
        const group = await chrome.tabGroups.get(tab.groupId);
        if (group?.title === groupTitle) {
          await chrome.tabs.ungroup(tab.id);
        }
      }
    } catch {
      // Group may have been removed already.
    }
  }
}

async function groupTabs(tabs, color, title, options = {}) {
  if (tabs.length < 2) return;

  const byWindow = new Map();
  for (const tab of tabs) {
    if (!byWindow.has(tab.windowId)) byWindow.set(tab.windowId, []);
    byWindow.get(tab.windowId).push(tab);
  }

  for (const windowTabs of byWindow.values()) {
    if (windowTabs.length < 2) continue;
    await groupTabsInWindow(windowTabs, color, title, options);
  }
}

async function groupTabsInWindow(tabs, color, title, options = {}) {
  const { collapsed = false, trackManaged = false } = options;
  const tabIds = tabs.map((tab) => tab.id);
  const wanted = new Set(tabIds);
  const groupIds = new Set(
    tabs.map((tab) => tab.groupId).filter((id) => id !== NO_GROUP)
  );

  let groupId;

  if (groupIds.size === 1) {
    groupId = [...groupIds][0];
    const groupedTabs = await chrome.tabs.query({ groupId });
    const extras = groupedTabs.filter((tab) => !wanted.has(tab.id));
    const missing = tabIds.filter((id) => !groupedTabs.some((tab) => tab.id === id));

    if (extras.length === 0) {
      if (missing.length > 0) {
        await chrome.tabs.group({ tabIds: missing, groupId });
      }
    } else {
      const stillGrouped = tabIds.filter((id) =>
        groupedTabs.some((tab) => tab.id === id)
      );
      if (stillGrouped.length > 0) {
        await chrome.tabs.ungroup(stillGrouped);
      }
      groupId = await chrome.tabs.group({ tabIds });
    }
  } else {
    const stillGrouped = tabs
      .filter((tab) => tab.groupId !== NO_GROUP)
      .map((tab) => tab.id);
    if (stillGrouped.length > 0) {
      await chrome.tabs.ungroup(stillGrouped);
    }
    groupId = await chrome.tabs.group({ tabIds });
  }

  if (trackManaged) {
    managedDuplicateGroupIds.add(groupId);
  }

  await chrome.tabGroups.update(groupId, {
    color,
    title,
    collapsed,
  });
}

async function closeDuplicates(tabs, keepTab) {
  const keeper = pickTabToKeep(tabs, keepTab);
  if (!keeper) return 0;
  const toClose = tabs.filter((tab) => tab.id !== keeper.id && !tab.pinned);
  if (toClose.length === 0) return 0;
  await chrome.tabs.remove(toClose.map((tab) => tab.id));
  return toClose.length;
}

function buildDuplicateMap(allTabs, dedupeSettings) {
  const tabsByKey = new Map();
  let duplicateTabs = 0;
  let duplicateGroups = 0;

  for (const tab of allTabs) {
    if (hasFormData(tab.id)) continue;
    const urlKey = normalizeUrl(tab.url, dedupeSettings);
    if (!urlKey) continue;
    const key = `${tab.windowId}::${urlKey}`;
    if (!tabsByKey.has(key)) tabsByKey.set(key, []);
    tabsByKey.get(key).push(tab);
  }

  for (const tabs of tabsByKey.values()) {
    if (tabs.length > 1) {
      duplicateGroups += 1;
      duplicateTabs += tabs.length - 1;
    }
  }

  return { tabsByKey, duplicateTabs, duplicateGroups };
}

async function updateBadge(duplicateCount, totalTabsCount = null) {
  const mode = settingsCache.tabManager?.badgeMode || "tabs";

  if (mode === "tabs") {
    const count =
      totalTabsCount != null
        ? totalTabsCount
        : (await chrome.tabs.query({ currentWindow: true })).length;
    const colorHex = BADGE_COLOR_HEX[settingsCache.tabManager?.badgeColor] || BADGE_COLOR_HEX.blue;
    await chrome.action.setBadgeText({ text: String(count) });
    await chrome.action.setBadgeBackgroundColor({ color: colorHex });
    return;
  }

  if (mode === "unblur") {
    if (!settingsCache.unblur.enabled || !lastUnblurActive) {
      await chrome.action.setBadgeText({ text: "off" });
      await chrome.action.setBadgeBackgroundColor({ color: "#6b5f7a" });
      return;
    }
    const text = lastUnblurCount > 0 ? (lastUnblurCount > 99 ? "99+" : String(lastUnblurCount)) : "on";
    const colorHex = BADGE_COLOR_HEX[settingsCache.unblur?.badgeColor] || BADGE_COLOR_HEX.purple;
    await chrome.action.setBadgeText({ text });
    await chrome.action.setBadgeBackgroundColor({ color: colorHex });
    return;
  }

  if (duplicateCount > 0 && settingsCache.dedupe.enabled) {
    const colorHex = BADGE_COLOR_HEX[settingsCache.dedupe?.groupColor] || BADGE_COLOR_HEX.red;
    await chrome.action.setBadgeText({ text: String(duplicateCount) });
    await chrome.action.setBadgeBackgroundColor({ color: colorHex });
    return;
  }
  await chrome.action.setBadgeText({ text: "" });
}

async function processFormTabs(allTabs, dedupe) {
  const formTabs = allTabs.filter((tab) => hasFormData(tab.id));
  if (formTabs.length === 0) {
    await releaseGroupsByTitle(dedupe.formGroupTitle);
    return;
  }
  if (formTabs.length === 1) {
    const tab = formTabs[0];
    if (tab.groupId !== NO_GROUP) {
      try {
        const group = await chrome.tabGroups.get(tab.groupId);
        if (group?.title === dedupe.formGroupTitle) {
          await chrome.tabs.ungroup(tab.id);
        }
      } catch {
        // ignore
      }
    }
    return;
  }
  await groupTabs(formTabs, dedupe.formGroupColor, dedupe.formGroupTitle);
}

async function highlightTabIndividually(tab, color, title) {
  if (tab.groupId !== NO_GROUP && managedDuplicateGroupIds.has(tab.groupId)) {
    try {
      const groupedTabs = await chrome.tabs.query({ groupId: tab.groupId });
      if (groupedTabs.length === 1) {
        await chrome.tabGroups.update(tab.groupId, { color, title, collapsed: false });
        return;
      }
      await chrome.tabs.ungroup(tab.id);
    } catch {
      // Group may have been removed; create a fresh one below.
    }
  } else if (tab.groupId !== NO_GROUP) {
    // Respect user's manual non-managed group, or keep it; only wrap ungrouped tabs.
    return;
  }

  const groupId = await chrome.tabs.group({ tabIds: [tab.id] });
  managedDuplicateGroupIds.add(groupId);
  await chrome.tabGroups.update(groupId, { color, title, collapsed: false });
}

async function processTabs() {
  const { dedupe } = await loadSettings();
  if (!dedupe.enabled) {
    await updateBadge(0);
    await releaseManagedDuplicateGroups();
    await releaseGroupsByTitle(dedupe.groupTitle);
    await releaseGroupsByTitle(dedupe.formGroupTitle);
    return;
  }

  const allTabs = await chrome.tabs.query({});
  const { tabsByKey, duplicateTabs } = buildDuplicateMap(allTabs, dedupe);

  await updateBadge(duplicateTabs);
  await processFormTabs(allTabs, dedupe);
  await ungroupSingletons(tabsByKey, dedupe.groupTitle);

  for (const tabs of tabsByKey.values()) {
    if (tabs.length < 2) continue;

    if (dedupe.autoGroup) {
      await groupTabs(tabs, dedupe.groupColor, "", {
        collapsed: Boolean(dedupe.collapseGroups),
        trackManaged: true,
      });
    } else {
      for (const tab of tabs) {
        await highlightTabIndividually(tab, dedupe.groupColor, "");
      }
    }
  }
}

async function removeDuplicates() {
  const { dedupe } = await loadSettings();
  if (!dedupe.enabled) {
    return { ok: false, error: "Dedupe desativado." };
  }

  const allTabs = await chrome.tabs.query({});
  const { tabsByKey } = buildDuplicateMap(allTabs, dedupe);
  let removed = 0;

  for (const tabs of tabsByKey.values()) {
    if (tabs.length < 2) continue;
    removed += await closeDuplicates(tabs, dedupe.keepTab);
  }

  await processTabs();
  return { ok: true, removed };
}

async function sendToActiveTab(message) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return { ok: false, error: "Nenhuma aba ativa." };

  try {
    return await chrome.tabs.sendMessage(tab.id, message);
  } catch {
    try {
      await chrome.scripting.insertCSS({
        target: { tabId: tab.id, allFrames: true },
        files: ["content/unblur.css"],
      });
      await chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        files: ["content/unblur.js"],
      });
      return await chrome.tabs.sendMessage(tab.id, message);
    } catch (error) {
      return { ok: false, error: String(error?.message || error) };
    }
  }
}

async function notifyAllTabsUnblurChanged() {
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (!tab.id) continue;
    chrome.tabs.sendMessage(tab.id, { type: "unblur-settings-changed" }).catch(() => {});
  }
}

function scheduleProcess() {
  clearTimeout(debounceTimer);
  const rawDelay = Number(settingsCache.tabManager?.debounceMs);
  const delay = Number.isFinite(rawDelay) ? Math.min(5000, Math.max(100, rawDelay)) : 350;
  debounceTimer = setTimeout(() => {
    processTabs().catch(console.error);
  }, delay);
}

chrome.runtime.onInstalled.addListener(() => {
  loadSettings().then(() => scheduleProcess());
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "sync") return;
  loadSettings().then(async () => {
    if (changes.dedupe) {
      scheduleProcess();
    }
    if (changes.unblur) {
      await notifyAllTabsUnblurChanged();
    }
  });
});

chrome.tabs.onCreated.addListener(() => scheduleProcess());
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.url) {
    formDirtyTabs.delete(tabId);
  }
  if (changeInfo.url || changeInfo.status === "complete") {
    scheduleProcess();
  }
});
chrome.tabs.onRemoved.addListener((tabId) => {
  formDirtyTabs.delete(tabId);
  scheduleProcess();
});
chrome.tabs.onAttached.addListener(() => scheduleProcess());
chrome.tabs.onDetached.addListener(() => scheduleProcess());
chrome.tabs.onActivated.addListener(() => {
  loadSettings().then(() => updateBadge(0)).catch(() => {});
});
chrome.windows.onFocusChanged.addListener(() => {
  loadSettings().then(() => updateBadge(0)).catch(() => {});
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "form-dirty" && sender.tab?.id != null) {
    if (message.dirty) {
      formDirtyTabs.add(sender.tab.id);
    } else {
      formDirtyTabs.delete(sender.tab.id);
    }
    scheduleProcess();
    sendResponse({ ok: true });
    return true;
  }

  if (message?.type === "unblur-stats") {
    lastUnblurActive = Boolean(message.active);
    lastUnblurCount = Number(message.count) || 0;
    loadSettings().then(() => scheduleProcess());
    sendResponse({ ok: true });
    return true;
  }

  if (message?.type === "remove-duplicates") {
    removeDuplicates()
      .then((result) => sendResponse(result))
      .catch((error) => sendResponse({ ok: false, error: String(error) }));
    return true;
  }

  if (message?.type === "update-settings") {
    const { section, patch } = message;
    if (!["dedupe", "unblur", "tabManager"].includes(section) || !patch || typeof patch !== "object") {
      sendResponse({ ok: false, error: "Seção inválida." });
      return true;
    }
    saveSectionSettings(section, patch)
      .then(async (updated) => {
        if (section === "dedupe" || section === "tabManager") {
          await processTabs();
        } else if (section === "unblur") {
          await notifyAllTabsUnblurChanged();
          await processTabs();
        }
        sendResponse({ ok: true, settings: updated });
      })
      .catch((error) => sendResponse({ ok: false, error: String(error) }));
    return true;
  }

  if (message?.type === "get-dashboard-state") {
    loadSettings()
      .then(async (settings) => {
        const allTabs = await chrome.tabs.query({});
        const currentWindowTabs = await chrome.tabs.query({ currentWindow: true });
        const { duplicateGroups, duplicateTabs } = buildDuplicateMap(allTabs, settings.dedupe);
        const formTabs = allTabs.filter((tab) => hasFormData(tab.id)).length;
        const unblurStatus = await sendToActiveTab({ type: "unblur-get-status" });
        sendResponse({
          ok: true,
          settings,
          dedupeStats: {
            duplicateGroups,
            duplicateTabs,
            formTabs,
            totalTabs: allTabs.length,
            windowTabs: currentWindowTabs.length,
          },
          unblurStatus: unblurStatus?.ok
            ? { ok: true, active: Boolean(unblurStatus.active), count: unblurStatus.count || 0 }
            : { ok: false, active: false, count: 0, error: unblurStatus?.error },
        });
      })
      .catch((error) => sendResponse({ ok: false, error: String(error) }));
    return true;
  }

  if (message?.type === "unblur-run-active") {
    saveSectionSettings("unblur", { enabled: true })
      .then(() => sendToActiveTab({ type: "unblur-run" }))
      .then(async (result) => {
        if (result?.ok) {
          lastUnblurActive = true;
          lastUnblurCount = Number(result.count) || 0;
          await processTabs();
        }
        sendResponse(result);
      })
      .catch((error) => sendResponse({ ok: false, error: String(error) }));
    return true;
  }

  if (message?.type === "unblur-toggle-active") {
    sendToActiveTab({ type: "unblur-toggle" })
      .then(async (result) => {
        if (result?.ok) {
          lastUnblurActive = Boolean(result.active);
          lastUnblurCount = Number(result.count) || 0;
          await processTabs();
        }
        sendResponse(result);
      })
      .catch((error) => sendResponse({ ok: false, error: String(error) }));
    return true;
  }
});

loadSettings().then(() => scheduleProcess());
