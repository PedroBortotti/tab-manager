document.addEventListener('DOMContentLoaded', () => {
    const tabsList = document.getElementById('tabs');
    const tabsCount = document.getElementById('tabsCount');
    const emptyTabs = document.getElementById('emptyTabs');
    const toggleTabsButton = document.getElementById('toggleTabsButton');
    const tabsPanel = document.getElementById('tabsPanel');
    const helpToggle = document.getElementById('helpToggle');
    const helpPanel = document.getElementById('helpPanel');

    toggleTabsButton.addEventListener('click', async () => {
        const willOpen = tabsPanel.hidden;
        closePanels();
        if (willOpen) {
            await renderTabs();
            tabsPanel.hidden = false;
            toggleTabsButton.setAttribute('aria-expanded', 'true');
        }
    });

    helpToggle.addEventListener('click', () => {
        const willOpen = helpPanel.hidden;
        closePanels();
        if (willOpen) {
            helpPanel.hidden = false;
            helpToggle.setAttribute('aria-expanded', 'true');
        }
    });

    document.getElementById('saveTabsButton').addEventListener('click', exportTabs);
    document.getElementById('importTabsButton').addEventListener('click', importTabs);

    updateTabsCount();

    function closePanels() {
        tabsPanel.hidden = true;
        helpPanel.hidden = true;
        toggleTabsButton.setAttribute('aria-expanded', 'false');
        helpToggle.setAttribute('aria-expanded', 'false');
    }

    async function getWindowTabs() {
        return chrome.tabs.query({ currentWindow: true });
    }

    async function updateTabsCount() {
        const tabs = await getWindowTabs();
        tabsCount.textContent = String(tabs.length);
        toggleTabsButton.querySelector('.action-label').textContent =
            tabs.length === 1 ? 'Aba' : 'Abas';
    }

    async function renderTabs() {
        const tabs = await getWindowTabs();
        tabsList.innerHTML = '';
        emptyTabs.hidden = tabs.length > 0;

        tabs.forEach((tab) => {
            const item = document.createElement('li');
            item.className = 'tab-item';

            const favicon = document.createElement('img');
            favicon.className = 'tab-favicon' + (tab.favIconUrl ? '' : ' placeholder');
            favicon.alt = '';
            if (tab.favIconUrl) {
                favicon.src = tab.favIconUrl;
            }

            const link = document.createElement('button');
            link.type = 'button';
            link.className = 'tab-link';
            link.textContent = tab.title || tab.url || 'Aba sem título';
            link.title = tab.url || '';
            link.addEventListener('click', () => focusTab(tab.id));

            const closeButton = document.createElement('button');
            closeButton.type = 'button';
            closeButton.className = 'close-btn';
            closeButton.setAttribute('aria-label', 'Fechar aba');
            closeButton.textContent = '✕';
            closeButton.addEventListener('click', (event) => {
                event.stopPropagation();
                closeTab(tab.id);
            });

            item.append(favicon, link, closeButton);
            tabsList.appendChild(item);
        });
    }

    async function focusTab(tabId) {
        try {
            await chrome.tabs.update(tabId, { active: true });
        } catch (error) {
            console.error('Erro ao focar na aba:', error);
        }
    }

    async function closeTab(tabId) {
        try {
            await chrome.tabs.remove(tabId);
            await renderTabs();
            await updateTabsCount();
        } catch (error) {
            console.error('Erro ao fechar a aba:', error);
        }
    }

    async function exportTabs() {
        try {
            const tabs = await getWindowTabs();
            const payload = tabs.map((tab) => ({
                title: tab.title || '',
                url: tab.url || ''
            }));
            const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            const date = new Date().toISOString().slice(0, 10);

            anchor.href = url;
            anchor.download = `tab-manager-${date}.json`;
            document.body.appendChild(anchor);
            anchor.click();
            document.body.removeChild(anchor);
            URL.revokeObjectURL(url);
        } catch (error) {
            console.error('Erro ao exportar abas:', error);
        }
    }

    function importTabs() {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,application/json';
        input.addEventListener('change', async (event) => {
            const file = event.target.files[0];
            if (!file) {
                return;
            }

            try {
                const text = await file.text();
                const parsed = JSON.parse(text);
                const urls = normalizeImportUrls(parsed);

                for (const url of urls) {
                    await chrome.tabs.create({ url });
                }

                await updateTabsCount();
                if (!tabsPanel.hidden) {
                    await renderTabs();
                }
            } catch (error) {
                console.error('Erro ao importar abas:', error);
            }
        });

        input.click();
    }

    function normalizeImportUrls(data) {
        if (!Array.isArray(data)) {
            throw new Error('Formato inválido');
        }

        return data
            .map((entry) => {
                if (typeof entry === 'string') {
                    return entry;
                }
                if (entry && typeof entry.url === 'string') {
                    return entry.url;
                }
                return null;
            })
            .filter(Boolean);
    }
});
