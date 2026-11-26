(function (root) {
  function isSupportedTabUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return false;
    try {
      const parsed = new URL(rawUrl.trim());
      return ['http:', 'https:', 'file:'].includes(parsed.protocol);
    } catch {
      return false;
    }
  }

  function extractEntries(data) {
    if (Array.isArray(data)) return data;
    if (data && typeof data === 'object') {
      if (Array.isArray(data.tabs)) return data.tabs;
      if (Array.isArray(data.urls)) return data.urls;
      if (Array.isArray(data.items)) return data.items;
    }
    throw new Error('Formato JSON inválido. Esperado uma lista ou objeto com "tabs".');
  }

  function normalizeImportUrls(data, options = {}) {
    const { deduplicate = false, existingUrls = [] } = options;
    const entries = extractEntries(data);
    const seen = new Set(existingUrls.map((u) => String(u).trim()));
    const urls = [];
    let skippedInvalid = 0;
    let skippedDuplicate = 0;

    for (const entry of entries) {
      const raw =
        typeof entry === 'string'
          ? entry
          : entry && typeof entry.url === 'string'
            ? entry.url
            : null;

      if (!isSupportedTabUrl(raw)) {
        skippedInvalid += 1;
        continue;
      }

      const normalized = raw.trim();
      if (deduplicate && seen.has(normalized)) {
        skippedDuplicate += 1;
        continue;
      }

      seen.add(normalized);
      urls.push(normalized);
    }

    return { urls, skippedInvalid, skippedDuplicate };
  }

  const api = { isSupportedTabUrl, extractEntries, normalizeImportUrls };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.TabImportUtils = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
