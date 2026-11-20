# Tab Manager — auditoria pré-publicação (GitHub)

**Versão:** 1.1.0 · **Manifest:** V3 · **Data da varredura:** 2026-06-12

## Status geral

| Item | Status | Notas |
|------|--------|-------|
| Repositório GitHub | 🟡 Criado (stub) | [github.com/PedroBortotti/tab-manager](https://github.com/PedroBortotti/tab-manager) — README inicial; **código ainda não publicado** |
| Ícones `images/icon-*.png` | ✅ Restaurados localmente | Copiados de produção (`public/img/icon-*.png`) |
| ZIP de instalação | ⚠️ Verificar | Gerar com `scripts/pack-tab-manager.ps1` e testar no Chrome |
| Página utilsbr.com | ✅ Online | `/projects/tabmanager` + link GitHub |
| Teste manual Chrome | ☐ Pendente | Aguardando validação antes do push do source |

## Estrutura do pacote

```
extensions/tab-manager/
├── manifest.json      # MV3, permissão tabs
├── popup.html         # UI do popup
├── popup.css          # Estilos (paleta UtilsBR)
├── popup.js           # Lógica: listar, focar, fechar, export/import JSON
├── images/
│   ├── icon-16.png
│   ├── icon-32.png
│   ├── icon-48.png
│   └── icon-128.png
├── README.md          # Documentação completa (publicar no push)
└── PRE-RELEASE-AUDIT.md
```

## Permissões e privacidade

- **`tabs`:** necessária para listar, focar, fechar e abrir abas **da janela atual**.
- **Sem** `host_permissions`, `storage` sync, analytics ou rede — export/import é arquivo local JSON.
- Dados **não** saem do navegador, exceto quando o usuário exporta o JSON manualmente.

## Funcionalidades verificadas (código)

| Função | Implementação | Observação |
|--------|---------------|------------|
| Contador de abas | `chrome.tabs.query({ currentWindow: true })` | OK |
| Listar / focar / fechar | `renderTabs`, `focusTab`, `closeTab` | OK |
| Exportar JSON | `{ title, url }[]` + download | Nome `tab-manager-YYYY-MM-DD.json` |
| Importar JSON | Aceita array de strings (legado) ou `{ url }` | Abre abas na janela atual |
| UI acessível | `aria-expanded`, labels em botões | OK |

## Pontos de atenção (antes do push definitivo)

1. **Testar instalação** — Chrome → Modo desenvolvedor → Carregar pasta `extensions/tab-manager` (ou ZIP empacotado).
2. **Importar URLs inválidas** — hoje não há validação de esquema (`http`/`https`); abas inválidas podem falhar silenciosamente.
3. **Muitas abas na importação** — importação sequencial sem limite; janelas com centenas de URLs podem travar momentaneamente.
4. **Favicon quebrado** — placeholder cinza quando `favIconUrl` ausente (comportamento esperado).
5. **Ícones no repo** — confirmar que `images/` está versionado no primeiro commit (estavam ausentes no workspace local antes desta varredura).

## Checklist de teste manual (Chrome)

- [ ] Instalar extensão (pasta descompactada ou ZIP)
- [ ] Popup abre sem erro no console
- [ ] Contador de abas correto
- [ ] Expandir lista → focar aba → fechar aba
- [ ] Exportar JSON → arquivo baixado com título e URL
- [ ] Importar JSON exportado → abas reabertas
- [ ] Importar JSON legado (só array de URLs strings)
- [ ] Link do rodapé abre utilsbr.com/projects/tabmanager
- [ ] Ícones aparecem na barra e em `chrome://extensions`

## Comandos úteis

```powershell
# Empacotar ZIP para o site
cd d:\Sites\utilsbr
.\scripts\pack-tab-manager.ps1

# Deploy do site (quando houver alterações)
.\scripts\deploy-winscp.ps1
```

## Próximo passo (após seu OK nos testes)

1. Push do source completo para `PedroBortotti/tab-manager` (substituir README stub).
2. Tag `v1.1.0` + optional GitHub Release com `tab-manager.zip`.
3. Atualizar accordion “Código-fonte” na página se houver release URL.
