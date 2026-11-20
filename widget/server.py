#!/usr/bin/env python3
"""
Tab Manager Unified Widget — servidor local leve (stdlib apenas).

Unifica arquivos JSON exportados pela extensão Tab Manager do Chrome
(formato [{"title": "...", "url": "..."}] ou legado ["https://..."]),
deduplica por URL, persiste em unified-tabs.json e remove os originais
somente após confirmar que todas as URLs foram salvas com segurança.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import socket
import sys
import threading
import urllib.parse
import webbrowser
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parent.parent
WIDGET_DIR = Path(__file__).resolve().parent
DATA_FILE = PROJECT_ROOT / "unified-tabs.json"
DEFAULT_PORT = 4789

DATE_IN_NAME_RE = re.compile(r"(\d{4}-\d{2}-\d{2})")
TAB_FILE_RE = re.compile(r"^tab-manager-.*\.json$", re.IGNORECASE)

DATA_LOCK = threading.Lock()


def now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def get_watch_dirs() -> list[dict[str, str]]:
    """Retorna pastas monitoradas existentes (sem duplicatas)."""
    home = Path.home()
    candidates = [
        ("backups", "Backups do projeto", PROJECT_ROOT / "backups"),
        ("desktop_pt", "Área de trabalho", home / "Área de trabalho"),
        ("desktop_en", "Desktop", home / "Desktop"),
        ("downloads", "Downloads", home / "Downloads"),
    ]
    seen: set[Path] = set()
    result: list[dict[str, str]] = []
    for key, label, path in candidates:
        if path.exists() and path.is_dir():
            resolved = path.resolve()
            if resolved not in seen:
                seen.add(resolved)
                result.append({"key": key, "label": label, "path": str(resolved)})
    return result


def normalize_url(url: str) -> str:
    return url.strip()


def make_tab_id(url: str) -> str:
    return hashlib.sha1(url.encode("utf-8")).hexdigest()[:12]


def extract_domain(url: str) -> str:
    try:
        parsed = urllib.parse.urlparse(url)
        if parsed.scheme == "file":
            return "arquivo-local"
        if parsed.scheme == "chrome-extension":
            return "chrome-extension"
        if parsed.scheme in ("chrome", "about", "edge"):
            return parsed.scheme
        host = (parsed.hostname or "").lower()
        if host.startswith("www."):
            host = host[4:]
        return host or parsed.scheme or "outros"
    except Exception:
        return "outros"


def extract_source_date(filename: str, fallback_path: Path | None = None) -> str:
    match = DATE_IN_NAME_RE.search(filename)
    if match:
        return match.group(1)
    if fallback_path and fallback_path.exists():
        mtime = datetime.fromtimestamp(fallback_path.stat().st_mtime, tz=timezone.utc)
        return mtime.strftime("%Y-%m-%d")
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def parse_tab_manager_json(raw: Any) -> list[dict[str, str]]:
    """Valida e normaliza payload no formato Tab Manager (novo ou legado)."""
    if not isinstance(raw, list):
        raise ValueError("O JSON precisa ser uma lista de abas.")

    items: list[dict[str, str]] = []
    for idx, entry in enumerate(raw):
        if isinstance(entry, str):
            url = normalize_url(entry)
            if url:
                items.append({"title": url, "url": url})
        elif isinstance(entry, dict):
            url_val = entry.get("url")
            if not isinstance(url_val, str) or not url_val.strip():
                raise ValueError(f"Item #{idx + 1} não possui campo 'url' válido.")
            url = normalize_url(url_val)
            title_val = entry.get("title")
            title = title_val.strip() if isinstance(title_val, str) and title_val.strip() else url
            items.append({"title": title, "url": url})
        else:
            raise ValueError(f"Item #{idx + 1} tem formato inválido.")

    return items


def load_store(data_file: Path = DATA_FILE) -> dict[str, Any]:
    if not data_file.exists():
        return {"version": 1, "updated_at": now_iso(), "tabs": []}
    with data_file.open("r", encoding="utf-8") as f:
        data = json.load(f)
    if not isinstance(data, dict) or not isinstance(data.get("tabs"), list):
        raise ValueError(f"Arquivo de dados corrompido: {data_file}")
    return data


def save_store_atomic(data: dict[str, Any], data_file: Path = DATA_FILE) -> None:
    data["version"] = 1
    data["updated_at"] = now_iso()
    data_file.parent.mkdir(parents=True, exist_ok=True)
    tmp_file = data_file.with_suffix(".json.tmp")
    payload = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    with tmp_file.open("w", encoding="utf-8") as f:
        f.write(payload)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp_file, data_file)


def merge_items_into_store(
    store: dict[str, Any],
    items: list[dict[str, str]],
    source_file: str,
    source_date: str,
) -> dict[str, int]:
    """Faz merge deduplicado por URL preservando título, data e metadados."""
    timestamp = now_iso()
    by_url: dict[str, dict[str, Any]] = {}
    for tab in store["tabs"]:
        url = normalize_url(str(tab.get("url", "")))
        if url:
            by_url[url] = tab

    added = 0
    duplicates = 0

    for item in items:
        url = normalize_url(item["url"])
        title = item["title"].strip() if item.get("title") else url
        if not url:
            continue

        existing = by_url.get(url)
        if existing is not None:
            duplicates += 1
            existing["seen_count"] = int(existing.get("seen_count", 1)) + 1
            existing["last_seen_at"] = timestamp
            # Atualiza título se o existente for vazio ou igual à URL e o novo for melhor
            cur_title = str(existing.get("title", "")).strip()
            if (not cur_title or cur_title == url) and title and title != url:
                existing["title"] = title
            # Mantém a source_date mais antiga para preservar histórico
            cur_date = str(existing.get("source_date", ""))
            if source_date and (not cur_date or source_date < cur_date):
                existing["source_date"] = source_date
        else:
            new_tab = {
                "id": make_tab_id(url),
                "url": url,
                "title": title,
                "domain": extract_domain(url),
                "source_file": source_file,
                "source_date": source_date,
                "added_at": timestamp,
                "last_seen_at": timestamp,
                "seen_count": 1,
                "checked": False,
                "favorite": False,
            }
            store["tabs"].append(new_tab)
            by_url[url] = new_tab
            added += 1

    return {"added": added, "duplicates": duplicates, "total_in_source": len(items)}


def verify_urls_persisted(expected_urls: set[str], data_file: Path = DATA_FILE) -> bool:
    """Relê o arquivo salvo no disco e confirma que 100% das URLs foram gravadas."""
    persisted = load_store(data_file)
    persisted_urls = {normalize_url(str(t.get("url", ""))) for t in persisted.get("tabs", [])}
    return expected_urls.issubset(persisted_urls)


def scan_pending_files(watch_dirs: list[dict[str, str]] | None = None) -> list[dict[str, Any]]:
    dirs = watch_dirs if watch_dirs is not None else get_watch_dirs()
    found: list[dict[str, Any]] = []
    for d in dirs:
        dir_path = Path(d["path"])
        if not dir_path.exists():
            continue
        for entry in sorted(dir_path.iterdir(), key=lambda p: p.name.lower()):
            if not entry.is_file():
                continue
            if not TAB_FILE_RE.match(entry.name):
                continue
            item_count: int | None = None
            valid = True
            error_msg = ""
            try:
                with entry.open("r", encoding="utf-8") as f:
                    raw = json.load(f)
                parsed = parse_tab_manager_json(raw)
                item_count = len(parsed)
            except Exception as exc:
                valid = False
                error_msg = str(exc)

            stat = entry.stat()
            found.append(
                {
                    "path": str(entry.resolve()),
                    "name": entry.name,
                    "dir_key": d["key"],
                    "dir_label": d["label"],
                    "size_bytes": stat.st_size,
                    "source_date": extract_source_date(entry.name, entry),
                    "item_count": item_count,
                    "valid": valid,
                    "error": error_msg,
                }
            )
    return found


def is_allowed_import_path(file_path: Path, watch_dirs: list[dict[str, str]] | None = None) -> bool:
    dirs = watch_dirs if watch_dirs is not None else get_watch_dirs()
    try:
        resolved = file_path.resolve()
    except Exception:
        return False
    if not resolved.is_file():
        return False
    if not TAB_FILE_RE.match(resolved.name):
        return False
    for d in dirs:
        base = Path(d["path"]).resolve()
        if resolved.parent == base:
            return True
    return False


def import_files_and_remove(
    file_paths: list[Path],
    data_file: Path = DATA_FILE,
    remove_originals: bool = True,
    enforce_watch_dirs: bool = True,
) -> dict[str, Any]:
    """
    Importa uma lista de arquivos JSON para data_file, deduplica,
    salva atomicamente, verifica persistência no disco e remove os originais.
    """
    results: list[dict[str, Any]] = []
    total_added = 0
    total_duplicates = 0
    removed_files: list[str] = []
    errors: list[dict[str, str]] = []

    with DATA_LOCK:
        store = load_store(data_file)
        files_to_verify_and_remove: list[tuple[Path, set[str]]] = []

        for fp in file_paths:
            path = Path(fp)
            if enforce_watch_dirs and not is_allowed_import_path(path):
                errors.append({"path": str(path), "error": "Caminho fora das pastas monitoradas ou nome inválido."})
                continue
            if not path.is_file():
                errors.append({"path": str(path), "error": "Arquivo não encontrado."})
                continue
            try:
                with path.open("r", encoding="utf-8") as f:
                    raw = json.load(f)
                items = parse_tab_manager_json(raw)
                source_date = extract_source_date(path.name, path)
                stats = merge_items_into_store(store, items, path.name, source_date)
                total_added += stats["added"]
                total_duplicates += stats["duplicates"]
                expected_urls = {normalize_url(it["url"]) for it in items if normalize_url(it["url"])}
                files_to_verify_and_remove.append((path, expected_urls))
                results.append(
                    {
                        "path": str(path),
                        "name": path.name,
                        "added": stats["added"],
                        "duplicates": stats["duplicates"],
                        "total_in_source": stats["total_in_source"],
                        "removed": False,
                    }
                )
            except Exception as exc:
                errors.append({"path": str(path), "error": str(exc)})

        if files_to_verify_and_remove:
            save_store_atomic(store, data_file)

            if remove_originals:
                result_by_path = {r["path"]: r for r in results}
                for path, expected_urls in files_to_verify_and_remove:
                    if verify_urls_persisted(expected_urls, data_file):
                        try:
                            os.unlink(path)
                            removed_files.append(str(path))
                            if str(path) in result_by_path:
                                result_by_path[str(path)]["removed"] = True
                        except Exception as exc:
                            errors.append({"path": str(path), "error": f"Salvo, mas falhou ao remover: {exc}"})
                    else:
                        errors.append(
                            {
                                "path": str(path),
                                "error": "Verificação de integridade falhou; arquivo original mantido.",
                            }
                        )

        final_total = len(store["tabs"])

    return {
        "imported_files": results,
        "removed_files": removed_files,
        "errors": errors,
        "total_added": total_added,
        "total_duplicates": total_duplicates,
        "total_tabs": final_total,
    }


def compute_stats(tabs: list[dict[str, Any]]) -> dict[str, Any]:
    domain_counts: dict[str, int] = {}
    checked = 0
    favorites = 0
    for t in tabs:
        dom = t.get("domain") or extract_domain(str(t.get("url", "")))
        domain_counts[dom] = domain_counts.get(dom, 0) + 1
        if t.get("checked"):
            checked += 1
        if t.get("favorite"):
            favorites += 1
    top_domains = sorted(domain_counts.items(), key=lambda kv: (-kv[1], kv[0]))
    return {
        "total": len(tabs),
        "checked": checked,
        "unchecked": len(tabs) - checked,
        "favorites": favorites,
        "domains": [{"domain": d, "count": c} for d, c in top_domains],
    }


class WidgetHandler(BaseHTTPRequestHandler):
    server_version = "TabManagerWidget/1.0"

    def log_message(self, format: str, *args: Any) -> None:
        # Log limpo e discreto
        if os.environ.get("WIDGET_QUIET") == "1":
            return
        super().log_message(format, *args)

    def _send_json(self, payload: Any, status: int = HTTPStatus.OK) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _send_file(self, path: Path, content_type: str) -> None:
        if not path.is_file():
            self.send_error(HTTPStatus.NOT_FOUND, "Arquivo não encontrado")
            return
        body = path.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self) -> Any:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path in ("/", "/index.html"):
            self._send_file(WIDGET_DIR / "index.html", "text/html; charset=utf-8")
            return
        if path == "/styles.css":
            self._send_file(WIDGET_DIR / "styles.css", "text/css; charset=utf-8")
            return
        if path == "/app.js":
            self._send_file(WIDGET_DIR / "app.js", "application/javascript; charset=utf-8")
            return
        if path == "/icon.png":
            self._send_file(PROJECT_ROOT / "images" / "icon-128.png", "image/png")
            return

        if path == "/api/tabs":
            with DATA_LOCK:
                store = load_store(DATA_FILE)
            pending = scan_pending_files()
            self._send_json(
                {
                    "updated_at": store.get("updated_at"),
                    "data_file": str(DATA_FILE),
                    "tabs": store.get("tabs", []),
                    "stats": compute_stats(store.get("tabs", [])),
                    "watch_dirs": get_watch_dirs(),
                    "pending_files": pending,
                }
            )
            return

        if path == "/api/export":
            qs = urllib.parse.parse_qs(parsed.query)
            only_unchecked = qs.get("only_unchecked", ["0"])[0] == "1"
            with DATA_LOCK:
                store = load_store(DATA_FILE)
            tabs = store.get("tabs", [])
            if only_unchecked:
                tabs = [t for t in tabs if not t.get("checked")]
            exported = [{"title": t.get("title", t.get("url", "")), "url": t.get("url", "")} for t in tabs]
            body = (json.dumps(exported, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
            filename = f"tab-manager-unified-{datetime.now().strftime('%Y-%m-%d')}.json"
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return

        self.send_error(HTTPStatus.NOT_FOUND, "Rota não encontrada")

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        try:
            body = self._read_json_body()
        except Exception as exc:
            self._send_json({"error": f"JSON inválido: {exc}"}, HTTPStatus.BAD_REQUEST)
            return

        if path == "/api/scan":
            self._send_json({"watch_dirs": get_watch_dirs(), "pending_files": scan_pending_files()})
            return

        if path == "/api/import/paths":
            remove_originals = bool(body.get("remove_originals", True))
            if body.get("all"):
                pending = scan_pending_files()
                paths = [Path(p["path"]) for p in pending if p.get("valid")]
            else:
                raw_paths = body.get("paths", [])
                if not isinstance(raw_paths, list):
                    self._send_json({"error": "'paths' deve ser uma lista."}, HTTPStatus.BAD_REQUEST)
                    return
                paths = [Path(str(p)) for p in raw_paths]

            summary = import_files_and_remove(
                paths,
                data_file=DATA_FILE,
                remove_originals=remove_originals,
                enforce_watch_dirs=True,
            )
            self._send_json(summary)
            return

        if path == "/api/import/upload":
            filename = str(body.get("filename") or "upload.json")
            raw_content = body.get("content")
            try:
                if isinstance(raw_content, str):
                    raw_data = json.loads(raw_content)
                else:
                    raw_data = raw_content
                items = parse_tab_manager_json(raw_data)
            except Exception as exc:
                self._send_json({"error": f"Arquivo inválido: {exc}"}, HTTPStatus.BAD_REQUEST)
                return

            source_date = extract_source_date(filename)
            with DATA_LOCK:
                store = load_store(DATA_FILE)
                stats = merge_items_into_store(store, items, filename, source_date)
                save_store_atomic(store, DATA_FILE)
                total_tabs = len(store["tabs"])

            # Se existir arquivo com o mesmo nome em alguma pasta monitorada e remove_matching=True
            removed_matches: list[str] = []
            if body.get("remove_matching", False) and TAB_FILE_RE.match(filename):
                expected_urls = {normalize_url(it["url"]) for it in items if normalize_url(it["url"])}
                if verify_urls_persisted(expected_urls, DATA_FILE):
                    for d in get_watch_dirs():
                        candidate = Path(d["path"]) / filename
                        if candidate.is_file():
                            try:
                                os.unlink(candidate)
                                removed_matches.append(str(candidate))
                            except Exception:
                                pass

            self._send_json(
                {
                    "filename": filename,
                    "added": stats["added"],
                    "duplicates": stats["duplicates"],
                    "total_in_source": stats["total_in_source"],
                    "total_tabs": total_tabs,
                    "removed_files": removed_matches,
                }
            )
            return

        if path == "/api/tabs":
            url = normalize_url(str(body.get("url") or ""))
            title = str(body.get("title") or "").strip() or url
            if not url:
                self._send_json({"error": "URL é obrigatória."}, HTTPStatus.BAD_REQUEST)
                return
            with DATA_LOCK:
                store = load_store(DATA_FILE)
                stats = merge_items_into_store(
                    store,
                    [{"title": title, "url": url}],
                    source_file="manual",
                    source_date=datetime.now(timezone.utc).strftime("%Y-%m-%d"),
                )
                save_store_atomic(store, DATA_FILE)
            self._send_json({"ok": True, **stats}, HTTPStatus.CREATED)
            return

        if path == "/api/tabs/bulk":
            action = str(body.get("action") or "")
            ids = set(body.get("ids") or [])
            with DATA_LOCK:
                store = load_store(DATA_FILE)
                tabs = store["tabs"]
                changed = 0
                if action == "delete":
                    before = len(tabs)
                    store["tabs"] = [t for t in tabs if t.get("id") not in ids]
                    changed = before - len(store["tabs"])
                elif action == "delete_checked":
                    before = len(tabs)
                    store["tabs"] = [t for t in tabs if not t.get("checked")]
                    changed = before - len(store["tabs"])
                elif action == "check":
                    for t in tabs:
                        if t.get("id") in ids and not t.get("checked"):
                            t["checked"] = True
                            changed += 1
                elif action == "uncheck":
                    for t in tabs:
                        if t.get("id") in ids and t.get("checked"):
                            t["checked"] = False
                            changed += 1
                else:
                    self._send_json({"error": f"Ação desconhecida: {action}"}, HTTPStatus.BAD_REQUEST)
                    return

                if changed > 0:
                    save_store_atomic(store, DATA_FILE)
            self._send_json({"ok": True, "changed": changed, "total": len(store["tabs"])})
            return

        self.send_error(HTTPStatus.NOT_FOUND, "Rota não encontrada")

    def do_PATCH(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        prefix = "/api/tabs/"
        if not parsed.path.startswith(prefix):
            self.send_error(HTTPStatus.NOT_FOUND, "Rota não encontrada")
            return

        tab_id = parsed.path[len(prefix) :].strip("/")
        try:
            body = self._read_json_body()
        except Exception as exc:
            self._send_json({"error": f"JSON inválido: {exc}"}, HTTPStatus.BAD_REQUEST)
            return

        with DATA_LOCK:
            store = load_store(DATA_FILE)
            target = next((t for t in store["tabs"] if t.get("id") == tab_id), None)
            if target is None:
                self._send_json({"error": "Aba não encontrada."}, HTTPStatus.NOT_FOUND)
                return
            if "checked" in body:
                target["checked"] = bool(body["checked"])
            if "favorite" in body:
                target["favorite"] = bool(body["favorite"])
            if "title" in body and isinstance(body["title"], str) and body["title"].strip():
                target["title"] = body["title"].strip()
            save_store_atomic(store, DATA_FILE)

        self._send_json({"ok": True, "tab": target})

    def do_DELETE(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        prefix = "/api/tabs/"
        if not parsed.path.startswith(prefix):
            self.send_error(HTTPStatus.NOT_FOUND, "Rota não encontrada")
            return

        tab_id = parsed.path[len(prefix) :].strip("/")
        with DATA_LOCK:
            store = load_store(DATA_FILE)
            before = len(store["tabs"])
            store["tabs"] = [t for t in store["tabs"] if t.get("id") != tab_id]
            if len(store["tabs"]) == before:
                self._send_json({"error": "Aba não encontrada."}, HTTPStatus.NOT_FOUND)
                return
            save_store_atomic(store, DATA_FILE)

        self._send_json({"ok": True, "total": len(store["tabs"])})


def is_port_in_use(host: str, port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.4)
        return s.connect_ex((host, port)) == 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Tab Manager Unified Widget")
    parser.add_argument("--host", default="127.0.0.1", help="Endereço de bind (padrão: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help=f"Porta HTTP (padrão: {DEFAULT_PORT})")
    parser.add_argument("--no-open", action="store_true", help="Não abrir o navegador automaticamente")
    parser.add_argument(
        "--import-dir",
        type=str,
        default=None,
        help="Importa todos os tab-manager-*.json de um diretório via CLI, remove os originais e encerra",
    )
    parser.add_argument(
        "--keep-originals",
        action="store_true",
        help="Usado com --import-dir para manter os arquivos originais",
    )
    args = parser.parse_args()

    if args.import_dir:
        target_dir = Path(args.import_dir).expanduser().resolve()
        if not target_dir.is_dir():
            print(f"Erro: diretório não encontrado: {target_dir}", file=sys.stderr)
            return 1
        files = sorted(
            [p for p in target_dir.iterdir() if p.is_file() and TAB_FILE_RE.match(p.name)],
            key=lambda p: p.name.lower(),
        )
        if not files:
            print(f"Nenhum arquivo tab-manager-*.json encontrado em {target_dir}")
            return 0
        summary = import_files_and_remove(
            files,
            data_file=DATA_FILE,
            remove_originals=not args.keep_originals,
            enforce_watch_dirs=False,
        )
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return 0 if not summary["errors"] else 2

    url = f"http://{args.host}:{args.port}"
    if is_port_in_use(args.host, args.port):
        print(f"Widget já está rodando em {url}")
        if not args.no_open:
            webbrowser.open(url)
        return 0

    server = ThreadingHTTPServer((args.host, args.port), WidgetHandler)
    print(f"Tab Manager Widget rodando em {url}")
    print(f"Arquivo unificado: {DATA_FILE}")
    print("Pressione Ctrl+C para encerrar.")

    if not args.no_open:
        threading.Timer(0.4, lambda: webbrowser.open(url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nEncerrando servidor...")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
