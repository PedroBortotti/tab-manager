document.addEventListener("DOMContentLoaded", () => {
  const dropzone = document.getElementById("dropzone");
  const fileInput = document.getElementById("fileInput");
  const jsonText = document.getElementById("jsonText");
  const dedupeImport = document.getElementById("dedupeImport");
  const importBtn = document.getElementById("importBtn");
  const statusBox = document.getElementById("statusBox");

  function showStatus(text, isError = false) {
    statusBox.textContent = text;
    statusBox.classList.toggle("error", isError);
    statusBox.hidden = false;
  }

  chrome.storage.sync.get({ tabManager: { dedupeImport: true, activateImported: false } }, (res) => {
    const tm = res.tabManager || {};
    dedupeImport.checked = tm.dedupeImport !== false;
    importBtn.dataset.activateImported = tm.activateImported ? "1" : "0";
  });

  async function runImportFromText(rawText) {
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      showStatus("JSON inválido. Verifique a sintaxe do arquivo ou texto.", true);
      return;
    }

    let existingUrls = [];
    if (dedupeImport.checked) {
      const currentTabs = await chrome.tabs.query({ currentWindow: true });
      existingUrls = currentTabs.map((t) => t.url).filter(Boolean);
    }

    let result;
    try {
      result = window.TabImportUtils.normalizeImportUrls(parsed, {
        deduplicate: dedupeImport.checked,
        existingUrls,
      });
    } catch (error) {
      showStatus(error.message || "Formato inválido.", true);
      return;
    }

    if (result.urls.length === 0) {
      showStatus(
        `Nenhuma aba nova para abrir (${result.skippedDuplicate} já aberta(s), ${result.skippedInvalid} inválida(s)).`,
        true
      );
      return;
    }

    importBtn.disabled = true;
    importBtn.textContent = "Abrindo abas...";

    let opened = 0;
    const activateFirst = importBtn.dataset.activateImported === "1";
    for (let i = 0; i < result.urls.length; i += 1) {
      try {
        await chrome.tabs.create({ url: result.urls[i], active: activateFirst && i === 0 });
        opened += 1;
      } catch {
        // Ignore individual URL failures.
      }
    }

    importBtn.disabled = false;
    importBtn.textContent = "Importar abas";

    const notes = [];
    if (result.skippedDuplicate > 0) notes.push(`${result.skippedDuplicate} duplicada(s) ignorada(s)`);
    if (result.skippedInvalid > 0) notes.push(`${result.skippedInvalid} inválida(s) ignorada(s)`);

    showStatus(
      `${opened} aba(s) aberta(s) nesta janela.${notes.length ? ` (${notes.join(", ")})` : ""}`
    );
  }

  async function handleFile(file) {
    if (!file) return;
    const text = await file.text();
    jsonText.value = text;
    await runImportFromText(text);
  }

  dropzone.addEventListener("click", () => fileInput.click());
  dropzone.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      fileInput.click();
    }
  });

  fileInput.addEventListener("change", (event) => {
    const file = event.target.files[0];
    handleFile(file).catch((err) => showStatus(String(err), true));
  });

  dropzone.addEventListener("dragover", (event) => {
    event.preventDefault();
    dropzone.classList.add("dragover");
  });

  dropzone.addEventListener("dragleave", () => {
    dropzone.classList.remove("dragover");
  });

  dropzone.addEventListener("drop", (event) => {
    event.preventDefault();
    dropzone.classList.remove("dragover");
    const file = event.dataTransfer.files[0];
    handleFile(file).catch((err) => showStatus(String(err), true));
  });

  importBtn.addEventListener("click", () => {
    const raw = jsonText.value.trim();
    if (!raw) {
      showStatus("Escolha um arquivo .json ou cole o conteúdo primeiro.", true);
      return;
    }
    runImportFromText(raw).catch((err) => showStatus(String(err), true));
  });
});
