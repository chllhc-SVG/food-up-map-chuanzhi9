"""Offline checks of the public files, one-time importer and launcher on ephemeral ports."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager, redirect_stdout, redirect_stderr
from http.client import HTTPConnection
import importlib.util
import io
import json
from pathlib import Path
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("map_server", ROOT / "server.py")
server = importlib.util.module_from_spec(spec)
spec.loader.exec_module(server)
ROW = {"bvid": "BV1v4VpzgE5h", "title": "一条示例", "published": "2026-11-17"}


@contextmanager
def running(import_enabled=False):
    with server.LocalServer(0, import_enabled) as httpd, patch.object(server.Handler, "log_request"):
        thread = threading.Thread(target=httpd.serve_forever, args=(0.02,), daemon=True)
        thread.start()
        try:
            yield httpd
        finally:
            httpd.shutdown()
            thread.join()


def request(httpd, path, method="GET", body=None, **headers):
    client = HTTPConnection("127.0.0.1", httpd.server_port, timeout=5)
    try:
        client.request(method, path, body, headers)
        result = client.getresponse()
        return result.status, result.headers, result.read()
    finally:
        client.close()


class ServiceTests(unittest.TestCase):
    def test_ocr_requires_local_request_and_small_canvas_frames(self):
        with running() as service:
            url = "/frame-text"
            post = {"Origin": service.origin, "Content-Type": "application/octet-stream"}
            self.assertEqual(request(service, url, "POST", b"x")[0], 403)
            self.assertEqual(request(service, url, "POST", b"x", Origin=service.origin)[0], 415)
            self.assertEqual(request(service, url, "POST", b"invalid", **post)[0], 400)
            self.assertEqual(request(service, "/scripts/frame_text.ps1")[0], 404)
            with patch.object(server, "screen_text", return_value=["试识别"]):
                code, _, data = request(service, url, "POST", b"frame", **post)
                self.assertEqual((code, json.loads(data)), (200, {"frames": ["试识别"]}))
    def test_only_loopback_read_only_and_allowlisted(self):
        with running() as service:
            self.assertEqual(service.server_address[0], "127.0.0.1")
            self.assertTrue(server.our_server_is_running(service.server_port))
            self.assertEqual(request(service, "/", Host="example.invalid")[0], 403)
            for path in ("/server.py", "/.local/fuzhou-catalog.json", "/docs/fuzhou-reviewed.json",
                         "/capture", "/assets/../vendor/leaflet/images/layers.png",
                         "/assets/%2e%2e%5cprivate.png", "/assets/.private.jpg"):
                with self.subTest(path=path):
                    self.assertEqual(request(service, path)[0], 404)
            self.assertEqual(request(service, "/capture", "POST")[0], 404)
            status, headers, content = request(service, "/?city=wuhan")
            self.assertEqual((status, content), (200, (ROOT / "index.html").read_bytes()))
            self.assertEqual(headers["X-Content-Type-Options"], "nosniff")
            status, headers, body = request(service, "/app.js", "HEAD")
            self.assertEqual((status, headers.get_content_type(), body), (200, "text/javascript", b""))
            self.assertEqual(int(headers["Content-Length"]), (ROOT / "app.js").stat().st_size)

    def test_asset_paths_and_content_types(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(server, "ROOT", Path(folder).resolve()):
            assets = server.ROOT / "assets" / "图集"
            assets.mkdir(parents=True)
            with running() as service:
                for ext, kind in (("jpg", "image/jpeg"), ("png", "image/png"), ("webp", "image/webp")):
                    name = f"双城 1.{ext}"
                    (assets / name).write_bytes(b"fixture")
                    status, headers, body = request(service, quote("/assets/图集/" + name))
                    self.assertEqual((status, headers.get_content_type(), body), (200, kind, b"fixture"))
                (assets / "private.json").write_text("{}")
                self.assertEqual(request(service, quote("/assets/图集/private.json"))[0], 404)
                (server.ROOT / "private.jpg").write_bytes(b"private")
                self.assertEqual(request(service, "/assets/%2e%2e/private.jpg")[0], 404)

    def test_offline_roads_are_served_as_bounded_wgs84_lines(self):
        samples = {"fuzhou": ((119.15, 25.86, 119.46, 26.20), {"八一七北路", "福马路"}),
                   "wuhan": ((114.07, 30.31, 114.54, 30.76), {"解放大道", "武汉长江大桥"})}
        with running() as service:
            for city, ((west, south, east, north), names) in samples.items():
                with self.subTest(city=city):
                    status, headers, body = request(service, f"/data/roads-{city}.json")
                    self.assertEqual((status, headers.get_content_type()), (200, "application/json"))
                    groups = json.loads(body)
                    self.assertEqual({row["level"] for row in groups}, {1, 2})
                    self.assertTrue(names <= {row["name"] for row in groups})
                    for row in groups:
                        self.assertTrue(row["lines"])
                        for line in row["lines"]:
                            self.assertGreaterEqual(len(line), 2)
                            self.assertTrue(all(west <= x <= east and south <= y <= north for x, y in line))
                            self.assertTrue(all(a != b for a, b in zip(line, line[1:])))

    def test_capture_validates_before_writing_and_never_overwrites(self):
        with tempfile.TemporaryDirectory() as folder, running(import_enabled=True) as service:
            dest = Path(folder).resolve() / ".local" / "fuzhou-catalog.json"
            with patch.object(server, "DEST", dest):
                self.assertFalse(server.our_server_is_running(service.server_port))
                self.assertEqual(request(service, "/capture")[0], 200)

                def submit(rows, **overrides):
                    headers = {"Origin": service.origin, "Content-Type": "application/json", **overrides}
                    return request(service, "/capture", "POST", json.dumps(rows).encode(), **headers)[0]

                self.assertEqual(submit([ROW], Origin="http://example.invalid"), 403)
                self.assertEqual(submit([ROW], **{"Content-Type": "text/plain"}), 415)
                self.assertEqual(submit([ROW], **{"Content-Length": str(server.MAX_BYTES + 1)}), 413)
                for rows in ([], [ROW, ROW], [dict(ROW, bvid="BV0000000000")],
                             [dict(ROW, published="2026-02-30")], [dict(ROW, extra="unexpected")]):
                    self.assertEqual(submit(rows), 400)
                self.assertFalse(dest.exists())
                with ThreadPoolExecutor(max_workers=2) as pool:
                    self.assertEqual(sorted(pool.map(submit, [[ROW], [ROW]])), [201, 409])
                self.assertEqual(submit([dict(ROW, title="新标题")]), 409)
                self.assertEqual(json.loads(dest.read_text(encoding="utf-8")), [ROW])
                self.assertEqual(list(dest.parent.iterdir()), [dest])

    def test_launcher_only_reuses_matching_read_only_instance(self):
        with running() as service, patch.object(server, "open_page") as browser, redirect_stdout(io.StringIO()):
            with patch.object(sys, "argv", ["server.py", "--port", str(service.server_port), "--open"]):
                server.main()
                browser.assert_called_once_with(service.origin + "/")
        with running(import_enabled=True) as importer, patch.object(server, "PORT", importer.server_port), \
                patch.object(server, "FALLBACK_PORT", 0), patch.object(sys, "argv", ["server.py", "--open"]), \
                patch.object(server.LocalServer, "serve_forever"), redirect_stdout(io.StringIO()) as out, \
                redirect_stderr(io.StringIO()):
            opened = threading.Event()
            with patch.object(server, "open_page", side_effect=lambda url: opened.set()) as browser:
                server.main()
                self.assertTrue(opened.wait(2))
                self.assertNotEqual(out.getvalue().strip(), importer.origin + "/")
                browser.assert_called_once_with(out.getvalue().strip())

    def test_command_line_does_not_open_browser_by_default(self):
        with patch.object(sys, "argv", ["server.py", "--port", "0"]), \
                patch.object(server.LocalServer, "serve_forever"), patch.object(server, "open_page") as browser, \
                redirect_stdout(io.StringIO()) as out:
            server.main()
            self.assertRegex(out.getvalue().strip(), r"^http://127\.0\.0\.1:[1-9]\d*/$")
            browser.assert_not_called()


if __name__ == "__main__":
    unittest.main()
