(() => {
  const state = {
    tabs: [],
    stats: null,
    pendingFiles: [],
    selectedIds: new Set(),
    search: "",
    domain: "",
    status: "all",
    sort: "date_desc",
  };

  const els = {
    subtitle: document.getElementById("subtitle"),
    statTotal: document.getElementById("statTotal"),
    statUnchecked: document.getElementById("statUnchecked"),
    statChecked: document.getElementById("statChecked"),
    statFavorites: document.getElementById("statFavorites"),
    statDomains: document.getElementById("statDomains"),
    pendingCard: document.getElementById("pendingCard"),
    pendingTitle: document.getElementById("pendingTitle"),
    pendingList: document.getElementById("pendingList"),
    btnImportAll: document.getElementById("btnImportAll"),
    btnScan: document.getElementById("btnScan"),
    btnToggleAdd: document.getElementById("btnToggleAdd"),
    addBar: document.getElementById("addBar"),
    manualTitle: document.getElementById("manualTitle"),
    manualUrl: document.getElementById("manualUrl"),
    btnAddManual: document.getElementById("btnAddManual"),
    dropzone: document.getElementById("dropzone"),
    fileInput: document.getElementById("fileInput"),
    btnPickFiles: document.getElementById("btnPickFiles"),
    chkRemoveMatching: document.getElementById("chkRemoveMatching"),
    searchInput: document.getElementById("searchInput"),
    domainFilter: document.getElementById("domainFilter"),
    statusFilter: document.getElementById("statusFilter"),
    sortOrder: document.getElementById("sortOrder"),
    domainChips: document.getElementById("domainChips"),
    selectAllVisible: document.getElementById("selectAllVisible"),
    visibleCount: document.getElementById("visibleCount"),
    btnOpenSelected: document.getElementById("btnOpenSelected"),
    btnCopySelected: document.getElementById("btnCopySelected"),
    btnMarkSelected: document.getElementById("btnMarkSelected"),
    btnDeleteSelected: document.getElementById("btnDeleteSelected"),
    btnDeleteChecked: document.getElementById("btnDeleteChecked"),
    tabsList: document.getElementById("tabsList"),
    toast: document.getElementById("toast"),
  };

  let toastTimer = null;
  function showToast(message, type = "info") {
    els.toast.textContent = message;
    els.toast.className = `toast show ${type === "error" ? "error" : type === "success" ? "success" : ""}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.remove("show");
    }, 3600);
  }

  async function api(path, options = {}) {
    const res = await fetch(path, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Erro HTTP ${res.status}`);
    }
    return data;
  }

  async function loadData() {
    const data = await api("/api/tabs");
    state.tabs = data.tabs || [];
    state.stats = data.stats || { total: 0, checked: 0, unchecked: 0, favorites: 0, domains: [] };
    state.pendingFiles = data.pending_files || [];
    // Remove seleções de IDs que não existem mais
    const validIds = new Set(state.tabs.map((t) => t.id));
    for (const id of [...state.selectedIds]) {
      if (!validIds.has(id)) state.selectedIds.delete(id);
    }
    els.subtitle.textContent = `Salvo em unified-tabs.json • ${state.stats.total} URLs únicas`;
    renderAll();
  }

  function getFilteredTabs() {
    const q = state.search.trim().toLowerCase();
    let list = state.tabs.filter((t) => {
      if (state.domain && t.domain !== state.domain) return false;
      if (state.status === "unchecked" && t.checked) return false;
      if (state.status === "checked" && !t.checked) return false;
      if (state.status === "favorites" && !t.favorite) return false;
      if (q) {
        const hay = `${t.title || ""} ${t.url || ""} ${t.domain || ""} ${t.source_file || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list = [...list].sort((a, b) => {
      if (state.sort === "date_desc") {
        return (b.source_date || "").localeCompare(a.source_date || "") || (b.added_at || "").localeCompare(a.added_at || "");
      }
      if (state.sort === "date_asc") {
        return (a.source_date || "").localeCompare(b.source_date || "") || (a.added_at || "").localeCompare(b.added_at || "");
      }
      if (state.sort === "title_asc") {
        return (a.title || "").localeCompare(b.title || "", "pt-BR", { sensitivity: "base" });
      }
      if (state.sort === "domain_asc") {
        return (a.domain || "").localeCompare(b.domain || "") || (a.title || "").localeCompare(b.title || "");
      }
      return 0;
    });

    return list;
  }

  function renderStats() {
    const s = state.stats;
    els.statTotal.textContent = s.total;
    els.statUnchecked.textContent = s.unchecked;
    els.statChecked.textContent = s.checked;
    els.statFavorites.textContent = s.favorites;
    els.statDomains.textContent = s.domains.length;
  }

  function renderPending() {
    const files = state.pendingFiles;
    if (!files.length) {
      els.pendingCard.classList.add("hidden");
      return;
    }
    els.pendingCard.classList.remove("hidden");
    els.pendingTitle.textContent = `${files.length} arquivo(s) JSON aguardando importação`;
    els.pendingList.innerHTML = "";

    for (const f of files) {
      const row = document.createElement("div");
      row.className = "pending-item";

      const meta = document.createElement("div");
      meta.className = "pending-meta";

      const nameEl = document.createElement("div");
      nameEl.className = "pending-name";
      nameEl.textContent = f.name;

      const subEl = document.createElement("div");
      subEl.className = "pending-sub";
      subEl.textContent = f.valid
        ? `${f.dir_label} • ${f.item_count} aba(s) • data ${f.source_date}`
        : `${f.dir_label} • Inválido: ${f.error}`;

      meta.appendChild(nameEl);
      meta.appendChild(subEl);
      row.appendChild(meta);

      if (f.valid) {
        const btn = document.createElement("button");
        btn.className = "btn btn-sm btn-purple";
        btn.textContent = "Importar e remover";
        btn.addEventListener("click", () => importPaths([f.path]));
        row.appendChild(btn);
      }

      els.pendingList.appendChild(row);
    }
  }

  function renderDomains() {
    const domains = state.stats.domains || [];
    const current = state.domain;

    els.domainFilter.innerHTML = '<option value="">Todos os domínios</option>';
    for (const d of domains) {
      const opt = document.createElement("option");
      opt.value = d.domain;
      opt.textContent = `${d.domain} (${d.count})`;
      if (d.domain === current) opt.selected = true;
      els.domainFilter.appendChild(opt);
    }

    els.domainChips.innerHTML = "";
    const allChip = document.createElement("button");
    allChip.className = `chip ${current === "" ? "active" : ""}`;
    allChip.textContent = `Todos (${state.stats.total})`;
    allChip.addEventListener("click", () => {
      state.domain = "";
      renderAll();
    });
    els.domainChips.appendChild(allChip);

    for (const d of domains.slice(0, 10)) {
      const chip = document.createElement("button");
      chip.className = `chip ${current === d.domain ? "active" : ""}`;
      chip.textContent = `${d.domain} (${d.count})`;
      chip.addEventListener("click", () => {
        state.domain = state.domain === d.domain ? "" : d.domain;
        renderAll();
      });
      els.domainChips.appendChild(chip);
    }
  }

  function renderTabs() {
    const visible = getFilteredTabs();
    const selectedVisibleCount = visible.filter((t) => state.selectedIds.has(t.id)).length;
    els.visibleCount.textContent =
      state.selectedIds.size > 0
        ? `${visible.length} exibidas • ${state.selectedIds.size} selecionada(s)`
        : `${visible.length} exibidas`;
    els.selectAllVisible.checked = visible.length > 0 && selectedVisibleCount === visible.length;

    els.tabsList.innerHTML = "";
    if (!visible.length) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "Nenhuma URL encontrada com os filtros atuais.";
      els.tabsList.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const tab of visible) {
      const row = document.createElement("div");
      row.className = `tab-row ${tab.checked ? "is-checked" : ""}`;

      const chk = document.createElement("input");
      chk.type = "checkbox";
      chk.className = "tab-check";
      chk.checked = state.selectedIds.has(tab.id);
      chk.title = "Selecionar para ação em lote";
      chk.addEventListener("change", () => {
        if (chk.checked) state.selectedIds.add(tab.id);
        else state.selectedIds.delete(tab.id);
        renderTabs();
      });

      const favBtn = document.createElement("button");
      favBtn.className = `tab-fav ${tab.favorite ? "active" : ""}`;
      favBtn.textContent = tab.favorite ? "★" : "☆";
      favBtn.title = tab.favorite ? "Remover dos favoritos" : "Favoritar";
      favBtn.addEventListener("click", () => patchTab(tab.id, { favorite: !tab.favorite }));

      const main = document.createElement("div");
      main.className = "tab-main";

      const titleLink = document.createElement("a");
      titleLink.className = "tab-title";
      titleLink.href = tab.url;
      titleLink.target = "_blank";
      titleLink.rel = "noopener noreferrer";
      titleLink.textContent = tab.title || tab.url;
      titleLink.title = tab.title || tab.url;

      const meta = document.createElement("div");
      meta.className = "tab-meta";

      const domBadge = document.createElement("span");
      domBadge.className = "badge";
      domBadge.textContent = tab.domain || "outros";
      meta.appendChild(domBadge);

      if (tab.source_date) {
        const dateSpan = document.createElement("span");
        dateSpan.textContent = tab.source_date;
        meta.appendChild(dateSpan);
      }

      if ((tab.seen_count || 1) > 1) {
        const dupBadge = document.createElement("span");
        dupBadge.className = "badge badge-dup";
        dupBadge.textContent = `${tab.seen_count}× importada`;
        meta.appendChild(dupBadge);
      }

      const urlSpan = document.createElement("span");
      urlSpan.className = "tab-url";
      urlSpan.textContent = tab.url;
      urlSpan.title = tab.url;
      meta.appendChild(urlSpan);

      main.appendChild(titleLink);
      main.appendChild(meta);

      const actions = document.createElement("div");
      actions.className = "tab-actions";

      const btnDone = document.createElement("button");
      btnDone.className = "icon-btn";
      btnDone.textContent = tab.checked ? "Reabrir" : "✓ Feita";
      btnDone.title = tab.checked ? "Marcar como pendente" : "Marcar como concluída";
      btnDone.addEventListener("click", () => patchTab(tab.id, { checked: !tab.checked }));

      const btnCopy = document.createElement("button");
      btnCopy.className = "icon-btn";
      btnCopy.textContent = "Copiar";
      btnCopy.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(tab.url);
          showToast("URL copiada!", "success");
        } catch {
          showToast("Não foi possível copiar para a área de transferência.", "error");
        }
      });

      const btnDel = document.createElement("button");
      btnDel.className = "icon-btn danger";
      btnDel.textContent = "✕";
      btnDel.title = "Excluir URL";
      btnDel.addEventListener("click", () => deleteTab(tab.id));

      actions.appendChild(btnDone);
      actions.appendChild(btnCopy);
      actions.appendChild(btnDel);

      row.appendChild(chk);
      row.appendChild(favBtn);
      row.appendChild(main);
      row.appendChild(actions);
      frag.appendChild(row);
    }

    els.tabsList.appendChild(frag);
  }

  function renderAll() {
    renderStats();
    renderPending();
    renderDomains();
    renderTabs();
  }

  async function importPaths(paths, all = false) {
    try {
      const res = await api("/api/import/paths", {
        method: "POST",
        body: JSON.stringify(all ? { all: true, remove_originals: true } : { paths, remove_originals: true }),
      });
      const removedCount = (res.removed_files || []).length;
      const msg = `Importado: +${res.total_added} nova(s), ${res.total_duplicates} duplicata(s) ignorada(s), ${removedCount} arquivo(s) removido(s).`;
      showToast(msg, res.errors?.length ? "error" : "success");
      await loadData();
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  async function uploadFiles(fileList) {
    let totalAdded = 0;
    let totalDup = 0;
    let totalRemoved = 0;
    const removeMatching = els.chkRemoveMatching.checked;

    for (const file of fileList) {
      try {
        const text = await file.text();
        const res = await api("/api/import/upload", {
          method: "POST",
          body: JSON.stringify({
            filename: file.name,
            content: text,
            remove_matching: removeMatching,
          }),
        });
        totalAdded += res.added || 0;
        totalDup += res.duplicates || 0;
        totalRemoved += (res.removed_files || []).length;
      } catch (err) {
        showToast(`Erro em ${file.name}: ${err.message}`, "error");
      }
    }

    showToast(
      `Importação concluída: +${totalAdded} nova(s), ${totalDup} duplicata(s)` +
        (totalRemoved ? `, ${totalRemoved} original(is) removido(s).` : "."),
      "success"
    );
    await loadData();
  }

  async function patchTab(id, changes) {
    try {
      await api(`/api/tabs/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(changes),
      });
      await loadData();
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  async function deleteTab(id) {
    try {
      await api(`/api/tabs/${encodeURIComponent(id)}`, { method: "DELETE" });
      state.selectedIds.delete(id);
      showToast("URL excluída.", "success");
      await loadData();
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  async function bulkAction(action, ids = []) {
    try {
      const res = await api("/api/tabs/bulk", {
        method: "POST",
        body: JSON.stringify({ action, ids }),
      });
      state.selectedIds.clear();
      showToast(`${res.changed} item(ns) atualizado(s).`, "success");
      await loadData();
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  // Event listeners
  els.btnScan.addEventListener("click", async () => {
    await loadData();
    showToast(
      state.pendingFiles.length
        ? `${state.pendingFiles.length} arquivo(s) encontrado(s).`
        : "Nenhum novo arquivo tab-manager-*.json encontrado.",
      "info"
    );
  });

  els.btnImportAll.addEventListener("click", () => importPaths([], true));

  els.btnToggleAdd.addEventListener("click", () => {
    els.addBar.classList.toggle("hidden");
    if (!els.addBar.classList.contains("hidden")) {
      els.manualUrl.focus();
    }
  });

  els.btnAddManual.addEventListener("click", async () => {
    const url = els.manualUrl.value.trim();
    const title = els.manualTitle.value.trim();
    if (!url) {
      showToast("Informe uma URL válida.", "error");
      return;
    }
    try {
      const res = await api("/api/tabs", {
        method: "POST",
        body: JSON.stringify({ title, url }),
      });
      els.manualTitle.value = "";
      els.manualUrl.value = "";
      els.addBar.classList.add("hidden");
      showToast(res.added ? "URL adicionada!" : "URL já existia na lista.", "success");
      await loadData();
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  els.btnPickFiles.addEventListener("click", () => els.fileInput.click());
  els.fileInput.addEventListener("change", () => {
    if (els.fileInput.files.length) {
      uploadFiles(els.fileInput.files);
      els.fileInput.value = "";
    }
  });

  ["dragenter", "dragover"].forEach((ev) => {
    els.dropzone.addEventListener(ev, (e) => {
      e.preventDefault();
      els.dropzone.classList.add("dragover");
    });
  });
  ["dragleave", "drop"].forEach((ev) => {
    els.dropzone.addEventListener(ev, (e) => {
      e.preventDefault();
      els.dropzone.classList.remove("dragover");
    });
  });
  els.dropzone.addEventListener("drop", (e) => {
    const files = e.dataTransfer?.files;
    if (files && files.length) {
      uploadFiles(files);
    }
  });

  els.searchInput.addEventListener("input", () => {
    state.search = els.searchInput.value;
    renderTabs();
  });

  els.domainFilter.addEventListener("change", () => {
    state.domain = els.domainFilter.value;
    renderAll();
  });

  els.statusFilter.addEventListener("change", () => {
    state.status = els.statusFilter.value;
    renderTabs();
  });

  els.sortOrder.addEventListener("change", () => {
    state.sort = els.sortOrder.value;
    renderTabs();
  });

  els.selectAllVisible.addEventListener("change", () => {
    const visible = getFilteredTabs();
    if (els.selectAllVisible.checked) {
      visible.forEach((t) => state.selectedIds.add(t.id));
    } else {
      visible.forEach((t) => state.selectedIds.delete(t.id));
    }
    renderTabs();
  });

  els.btnOpenSelected.addEventListener("click", () => {
    const selected = state.tabs.filter((t) => state.selectedIds.has(t.id));
    if (!selected.length) {
      showToast("Selecione ao menos uma URL.", "error");
      return;
    }
    if (selected.length > 10 && !confirm(`Abrir ${selected.length} abas de uma vez?`)) return;
    selected.forEach((t) => window.open(t.url, "_blank", "noopener,noreferrer"));
  });

  els.btnCopySelected.addEventListener("click", async () => {
    const selected = state.tabs.filter((t) => state.selectedIds.has(t.id));
    const list = selected.length ? selected : getFilteredTabs();
    if (!list.length) return;
    try {
      await navigator.clipboard.writeText(list.map((t) => t.url).join("\n"));
      showToast(`${list.length} URL(s) copiada(s)!`, "success");
    } catch {
      showToast("Falha ao copiar URLs.", "error");
    }
  });

  els.btnMarkSelected.addEventListener("click", () => {
    if (!state.selectedIds.size) {
      showToast("Selecione ao menos uma URL.", "error");
      return;
    }
    bulkAction("check", [...state.selectedIds]);
  });

  els.btnDeleteSelected.addEventListener("click", () => {
    if (!state.selectedIds.size) {
      showToast("Selecione ao menos uma URL.", "error");
      return;
    }
    if (!confirm(`Excluir ${state.selectedIds.size} URL(s) selecionada(s)?`)) return;
    bulkAction("delete", [...state.selectedIds]);
  });

  els.btnDeleteChecked.addEventListener("click", () => {
    if (!state.stats?.checked) {
      showToast("Não há URLs concluídas para limpar.", "info");
      return;
    }
    if (!confirm(`Remover todas as ${state.stats.checked} URL(s) marcadas como concluídas?`)) return;
    bulkAction("delete_checked");
  });

  loadData().catch((err) => showToast(`Falha ao carregar: ${err.message}`, "error"));
})();
