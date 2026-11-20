# Tab Manager

Extensão **Google Chrome** (Manifest V3) para gerenciar abas da janela atual: listar, focar, fechar, exportar e importar sessões em JSON.

- **Site:** [utilsbr.com/projects/tabmanager](https://www.utilsbr.com/projects/tabmanager)
- **Versão:** 1.1.0

## Funcionalidades

- Ver todas as abas da janela atual com contador
- Clicar no título para **focar** a aba
- Botão **✕** para fechar aba
- **Exportar abas** — JSON com `title` e `url`
- **Importar abas** — reabre URLs na janela atual (formato novo ou legado só com URLs)

## Privacidade

- Usa apenas a permissão `tabs`
- Nenhum dado enviado a servidores; exportação é download local
- Sem rastreamento ou analytics

## Instalação (desenvolvedor)

1. Baixe o [ZIP](https://www.utilsbr.com/public/files/tab-manager.zip) ou clone este repositório
2. Se usar ZIP, extraia em uma pasta (ex.: `tab-manager`)
3. Abra `chrome://extensions/`
4. Ative **Modo do desenvolvedor**
5. **Carregar sem compactação** → selecione a pasta da extensão
6. Fixe o ícone na barra de ferramentas

## Formato JSON (exportação)

```json
[
  { "title": "Exemplo", "url": "https://example.com" },
  { "title": "UtilsBR", "url": "https://www.utilsbr.com/" }
]
```

Importação também aceita array legado:

```json
["https://example.com", "https://www.utilsbr.com/"]
```

## Desenvolvimento

Código-fonte em `popup.html`, `popup.css`, `popup.js` e `manifest.json`.

Empacotar ZIP (repositório utilsbr.com):

```powershell
# a partir da raiz do site UtilsBR
.\scripts\pack-tab-manager.ps1
```

## Licença

A definir (sugerido MIT) — confirmar antes do release público.
