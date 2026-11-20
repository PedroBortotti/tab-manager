#!/usr/bin/env python3
"""Testes automatizados para o Tab Manager Unified Widget."""

from __future__ import annotations

import json
import sys
import tempfile
import threading
import unittest
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import server as widget_server


class WidgetUnitAndApiTests(unittest.TestCase):
    def test_dedup_and_safe_removal(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            data_file = tmp_path / "unified-tabs.json"

            f1 = tmp_path / "tab-manager-2026-11-09.json"
            f2 = tmp_path / "tab-manager-2026-11-15.json"
            f_bad = tmp_path / "tab-manager-2026-11-16.json"

            f1.write_text(
                json.dumps(
                    [
                        {"title": "https://a.com", "url": "https://a.com"},
                        {"title": "B", "url": "https://b.com"},
                        {"title": "B dup", "url": "https://b.com"},
                    ]
                ),
                encoding="utf-8",
            )
            f2.write_text(
                json.dumps(
                    [
                        {"title": "Site A Melhor", "url": "https://a.com"},
                        "https://c.com",
                    ]
                ),
                encoding="utf-8",
            )
            f_bad.write_text("{not valid json", encoding="utf-8")

            summary = widget_server.import_files_and_remove(
                [f1, f2, f_bad],
                data_file=data_file,
                remove_originals=True,
                enforce_watch_dirs=False,
            )

            self.assertEqual(summary["total_added"], 3)
            self.assertEqual(summary["total_duplicates"], 2)
            self.assertEqual(summary["total_tabs"], 3)
            self.assertEqual(len(summary["removed_files"]), 2)
            self.assertEqual(len(summary["errors"]), 1)

            # Arquivos válidos removidos; arquivo corrompido preservado
            self.assertFalse(f1.exists())
            self.assertFalse(f2.exists())
            self.assertTrue(f_bad.exists())

            store = widget_server.load_store(data_file)
            by_url = {t["url"]: t for t in store["tabs"]}
            self.assertEqual(set(by_url.keys()), {"https://a.com", "https://b.com", "https://c.com"})
            self.assertEqual(by_url["https://a.com"]["title"], "Site A Melhor")
            self.assertEqual(by_url["https://a.com"]["source_date"], "2026-11-09")
            self.assertEqual(by_url["https://a.com"]["seen_count"], 2)
            self.assertEqual(by_url["https://b.com"]["seen_count"], 2)

    def test_http_api_lifecycle(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            orig_data_file = widget_server.DATA_FILE
            widget_server.DATA_FILE = Path(tmp) / "unified-tabs.json"
            httpd = widget_server.ThreadingHTTPServer(("127.0.0.1", 0), widget_server.WidgetHandler)
            port = httpd.server_address[1]
            thread = threading.Thread(target=httpd.serve_forever, daemon=True)
            thread.start()
            base = f"http://127.0.0.1:{port}"
            try:
                # HTML
                with urllib.request.urlopen(f"{base}/") as resp:
                    self.assertEqual(resp.status, 200)
                    self.assertIn("Tab Manager", resp.read().decode("utf-8"))

                # Upload JSON
                req = urllib.request.Request(
                    f"{base}/api/import/upload",
                    data=json.dumps(
                        {
                            "filename": "tab-manager-2026-11-20.json",
                            "content": [
                                {"title": "Exemplo", "url": "https://example.com/1"},
                                {"title": "Exemplo Dup", "url": "https://example.com/1"},
                                {"title": "Outro", "url": "https://other.org/2"},
                            ],
                        }
                    ).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                    method="POST",
                )
                with urllib.request.urlopen(req) as resp:
                    res = json.loads(resp.read().decode("utf-8"))
                    self.assertEqual(res["added"], 2)
                    self.assertEqual(res["duplicates"], 1)

                # GET /api/tabs
                with urllib.request.urlopen(f"{base}/api/tabs") as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                    self.assertEqual(len(data["tabs"]), 2)
                    tab_id = data["tabs"][0]["id"]

                # PATCH
                req = urllib.request.Request(
                    f"{base}/api/tabs/{tab_id}",
                    data=json.dumps({"checked": True, "favorite": True}).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                    method="PATCH",
                )
                with urllib.request.urlopen(req) as resp:
                    res = json.loads(resp.read().decode("utf-8"))
                    self.assertTrue(res["tab"]["checked"])
                    self.assertTrue(res["tab"]["favorite"])

                # Export
                with urllib.request.urlopen(f"{base}/api/export") as resp:
                    exported = json.loads(resp.read().decode("utf-8"))
                    self.assertEqual(len(exported), 2)
                    self.assertIn("title", exported[0])
                    self.assertIn("url", exported[0])

                # DELETE
                req = urllib.request.Request(f"{base}/api/tabs/{tab_id}", method="DELETE")
                with urllib.request.urlopen(req) as resp:
                    res = json.loads(resp.read().decode("utf-8"))
                    self.assertEqual(res["total"], 1)
            finally:
                httpd.shutdown()
                httpd.server_close()
                widget_server.DATA_FILE = orig_data_file


if __name__ == "__main__":
    unittest.main()
