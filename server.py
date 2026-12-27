"""Serve the offline map. Optional --catalog-import enables a single local import."""

import argparse
import base64
import binascii
import subprocess
from datetime import date, datetime
import hashlib
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import socket
import sys
import tempfile
import threading
from urllib.parse import unquote
import webbrowser


ROOT = Path(__file__).resolve().parent
HOST, PORT = "127.0.0.1", 8794
FALLBACK_PORT = 18794
APP_ID = "food-up-map"
# Keep a double-click from opening a different copy or a stale process after an update.
INSTANCE = hashlib.sha256(os.fsencode(ROOT) + Path(__file__).read_bytes()).hexdigest()
DEST = ROOT / ".local" / "fuzhou-catalog.json"
MAX_BYTES = 4 * 1024 * 1024
STATIC = {
    "/": "index.html", "/index.html": "index.html", "/app.js": "app.js",
    "/styles.css": "styles.css", "/note.js": "note.js", "/geography.js": "geography.js",
    "/discovery.js": "discovery.js", "/trip.js": "trip.js", "/trip.css": "trip.css",
    "/national.css": "national.css", "/atlas.js": "atlas.js",
    "/planner.js":"planner.js", "/opinion.js":"opinion.js", "/review-seeds.js":"review-seeds.js",
    "/pair-intent.js":"pair-intent.js",
    "/frames.js":"frames.js", "/evidence.js":"evidence.js", "/evidence.css":"evidence.css",
    "/studio.css":"studio.css", "/studio.js":"studio.js",
    "/data/wuhan.json": "data/wuhan.json",
    "/data/fuzhou.json": "data/fuzhou.json",
    "/data/roads-wuhan.json": "data/roads-wuhan.json",
    "/data/roads-fuzhou.json": "data/roads-fuzhou.json",
}
for name in ("leaflet.js", "leaflet.css", "leaflet.js.map", "LICENSE", "SOURCE.txt",
             "images/marker-icon.png", "images/marker-icon-2x.png", "images/marker-shadow.png",
             "images/layers.png", "images/layers-2x.png"):
    STATIC["/vendor/leaflet/" + name] = "vendor/leaflet/" + name

# Windows file associations sometimes label JavaScript as plain text.
IMAGE_TYPES = {".webp": "image/webp", ".jpg": "image/jpeg", ".png": "image/png"}
CONTENT_TYPES = {
    **IMAGE_TYPES, ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8", ".json": "application/json; charset=utf-8",
    ".map": "application/json; charset=utf-8",
}


def public_file(path):
    if path in STATIC:
        target = ROOT / STATIC[path]
    elif path.startswith("/assets/"):
        parts = unquote(path[len("/assets/"):]).split("/")
        if not all(re.fullmatch(r"[\w-][\w. -]*", p) and not p.endswith((".", " ")) for p in parts):
            return None
        target = ROOT.joinpath("assets", *parts)
        if target.suffix.lower() not in IMAGE_TYPES:
            return None
    else:
        return None
    # Do not follow links or junctions to private files, even within the project.
    try:
        if target.is_file() and target.resolve(strict=True) == target:
            return target
    except (OSError, RuntimeError):
        pass
    return None


def origin(port):
    return f"http://{HOST}" + (f":{port}" if port != 80 else "")


CAPTURE = """<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>福州公开视频目录导入</title>
<style>body{font:16px/1.65 system-ui;max-width:48rem;margin:3rem auto;padding:0 1rem}
textarea{box-sizing:border-box;width:100%;min-height:17rem;padding:1rem}button{padding:.55rem 1.2rem}</style>
<h1>福州公开视频目录导入</h1><p>粘贴由 bvid、title、published 三个字段组成的 JSON 数组。
published 可用 ISO 日期、带时间的 ISO 日期或 Unix 秒数。请一次粘贴完整目录。</p>
<label for="rows">视频目录 JSON</label><textarea id="rows" spellcheck="false"></textarea>
<p><button id="save">保存目录</button></p><output id="result" aria-live="polite"></output>
<script>const save=document.querySelector('#save'),result=document.querySelector('#result');
save.onclick=async()=>{save.disabled=true;
try {const response=await fetch('/capture',{method:'POST',headers:{'Content-Type':'application/json'},
body:document.querySelector('#rows').value});const data=await response.json();result.textContent=data.message;
save.disabled=response.ok||response.status===409;} catch(e){result.textContent='未保存，请检查本机服务。';save.disabled=false;}};</script></html>"""


def parse_catalog(payload):
    rows = json.loads(payload.decode("utf-8-sig"))
    if not isinstance(rows, list) or not 1 <= len(rows) <= 10000:
        raise ValueError("目录必须为含 1 至 10000 项的 JSON 数组。")
    seen = set()
    for i, row in enumerate(rows, 1):
        if not isinstance(row, dict) or row.keys() != {"bvid", "title", "published"}:
            raise ValueError(f"第 {i} 行必须且只能包含 bvid、title、published。")
        code, title, published = row["bvid"], row["title"], row["published"]
        if not isinstance(code, str) or not re.fullmatch(r"BV[1-9A-HJ-NP-Za-km-z]{10}", code) or code in seen:
            raise ValueError(f"第 {i} 行 BV 号无效或重复。")
        if not isinstance(title, str) or not 1 <= len(title.strip()) <= 500 or any(ord(c) < 32 for c in title):
            raise ValueError(f"第 {i} 行标题无效。")
        row["title"] = title.strip()
        if type(published) is int:
            valid_date = 946684800 <= published <= 4102444800
        elif isinstance(published, str) and 10 <= len(published) <= 40:
            try:
                date.fromisoformat(published[:10])
                if len(published) > 10:
                    datetime.fromisoformat(published.replace("Z", "+00:00"))
                valid_date = True
            except ValueError:
                valid_date = False
        else:
            valid_date = False
        if not valid_date:
            raise ValueError(f"第 {i} 行发布时间无效。")
        seen.add(code)
    return rows


def screen_text(body):
    """Decode only small, user-selected canvas crops via the local Windows recognizer."""
    rows = body.splitlines()
    if not 1 <= len(rows) <= 10:
        raise ValueError("每次请选择 1 到 10 张画面。")
    pixels = 0
    for line in rows:
        raw = base64.b64decode(line, validate=True)
        if len(raw) < 48 or raw[:16] != b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR":
            raise ValueError("只能识别 PNG 画面。")
        w, h = int.from_bytes(raw[16:20], "big"), int.from_bytes(raw[20:24], "big")
        pixels += w*h
        if not (12 <= w <= 2000 and 12 <= h <= 2000 and pixels <= 12000000):
            raise ValueError("画面过大，请缩小选取范围。")
    if os.name != "nt":
        raise OSError("Windows required")
    shell = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    script = ROOT / "scripts/frame_text.ps1"
    result = subprocess.run([str(shell), "-NoProfile", "-NonInteractive", "-File", str(script)],
                            input=b"\n".join(rows), capture_output=True, timeout=30, check=True,
                            creationflags=subprocess.CREATE_NO_WINDOW)
    values = json.loads(result.stdout)
    if not isinstance(values, list) or len(values) != len(rows) or not all(isinstance(v, str) for v in values):
        raise OSError("OCR return shape")
    # The zh-Hans engine inserts word spaces even between two Chinese characters.
    return [re.sub(r"(?<=[\u3400-\u9fff])\s+(?=[\u3400-\u9fff])", "", v).strip() for v in values]


class Handler(BaseHTTPRequestHandler):
    timeout = 10

    def respond(self, status, content, kind):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            try:
                self.wfile.write(content)
            except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
                # A reload or city switch may cancel an unfinished response.
                self.close_connection = True

    def message(self, status, text):
        self.respond(status, json.dumps({"message": text}, ensure_ascii=False).encode(),
                     "application/json; charset=utf-8")

    def local_host(self):
        return self.headers.get_all("Host", []) == [self.server.origin.removeprefix("http://")]

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        if not self.local_host():
            return self.message(403, "仅限本机地址。")
        path = self.path.partition("?")[0]
        if path == "/health":
            health = {"appId": APP_ID, "message": "ok", "instance": INSTANCE,
                      "importEnabled": self.server.import_enabled}
            return self.respond(200, json.dumps(health).encode(), CONTENT_TYPES[".json"])
        if path == "/capture" and self.server.import_enabled:
            return self.respond(200, CAPTURE.encode(), "text/html; charset=utf-8")
        target = public_file(path)
        if target is None:
            return self.message(404, "未找到。")
        try:
            content = target.read_bytes()
        except OSError:
            return self.message(404, "未找到。")
        kind = CONTENT_TYPES.get(target.suffix.lower(), "text/plain; charset=utf-8")
        self.respond(200, content, kind)

    def handle_frames(self):
        if not self.local_host() or self.headers.get_all("Origin", []) != [self.server.origin]:
            return self.message(403, "仅限从当前地图发起识别。")
        if self.headers.get_content_type() != "application/octet-stream" or self.headers.get("Transfer-Encoding"):
            return self.message(415, "需要画面数据。")
        lengths = self.headers.get_all("Content-Length", [])
        if len(lengths) != 1 or not re.fullmatch(r"[0-9]{1,8}", lengths[0]):
            return self.message(411, "需要画面长度。")
        size = int(lengths[0])
        if not 1 <= size <= 12 * 1024 * 1024:
            return self.message(413, "画面过大，请缩短取样。")
        if not self.server.frame_lock.acquire(blocking=False):
            return self.message(429, "正在分析另一组画面，请稍后重试。")
        try:
            payload = self.rfile.read(size)
            if len(payload) != size:
                return self.message(400, "画面不完整。")
            values = screen_text(payload)
            return self.respond(200, json.dumps({"frames":values}).encode(), CONTENT_TYPES[".json"])
        except (ValueError, binascii.Error):
            return self.message(400, "画面格式或尺寸不支持，请换一帧。")
        except (OSError, subprocess.SubprocessError):
            return self.message(503, "需要支持简体中文识别的 Windows 及可用的本地脚本。可直接导入 SRT 或粘贴字幕。")
        finally:
            self.server.frame_lock.release()

    def do_POST(self):
        if self.path == "/frame-text":
            return self.handle_frames()
        if self.path != "/capture" or not self.server.import_enabled:
            return self.message(404, "未启用此入口。")
        if not self.local_host() or self.headers.get_all("Origin", []) != [self.server.origin]:
            return self.message(403, "来源不符。")
        if self.headers.get_content_type() != "application/json" or self.headers.get("Transfer-Encoding"):
            return self.message(415, "请使用 application/json。")
        lengths = self.headers.get_all("Content-Length", [])
        if len(lengths) != 1 or not re.fullmatch(r"[0-9]{1,8}", lengths[0]):
            return self.message(411, "需要有效的 Content-Length。")
        size = int(lengths[0])
        if not 1 <= size <= MAX_BYTES:
            return self.message(413, "目录为空或超过 4 MiB。")
        try:
            payload = self.rfile.read(size)
            if len(payload) != size:
                raise ValueError("目录未完整接收。")
            rows = parse_catalog(payload)
            content = (json.dumps(rows, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
        except (UnicodeError, json.JSONDecodeError, RecursionError, TimeoutError):
            return self.message(400, "目录不是有效的 UTF-8 JSON 数组。")
        except ValueError as exc:
            return self.message(400, str(exc))
        try:
            with self.server.import_lock:
                if DEST.exists():
                    return self.message(409, "目录已保存。一次性导入不会覆盖已有文件。")
                DEST.parent.mkdir(exist_ok=True)
                if DEST.parent.resolve() != DEST.parent:
                    return self.message(409, "导入目录位置无效。")
                # Publish atomically without replacing a file created by another process.
                # Windows rename is no-clobber, including on volumes without hard links.
                handle = tempfile.NamedTemporaryFile(dir=DEST.parent, delete=False)
                tmp = Path(handle.name)
                try:
                    with handle:
                        handle.write(content)
                    if os.name == "nt":
                        tmp.rename(DEST)
                    else:
                        os.link(tmp, DEST)
                finally:
                    tmp.unlink(missing_ok=True)
        except FileExistsError:
            return self.message(409, "目录已存在。")
        except OSError:
            return self.message(500, "无法保存本地目录。")
        self.message(201, f"已保存 {len(rows)} 条公开视频元数据。")


class LocalServer(ThreadingHTTPServer):
    # On Windows SO_REUSEADDR can allow two listeners with the same address.
    allow_reuse_address = os.name != "nt"

    def server_bind(self):
        if os.name == "nt":
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

    def __init__(self, port=0, import_enabled=False):
        self.import_enabled = import_enabled
        self.import_lock = threading.Lock()
        self.frame_lock = threading.Lock()
        super().__init__((HOST, port), Handler)
        self.origin = origin(self.server_port)


def our_server_is_running(port):
    http = HTTPConnection(HOST, port, timeout=1)
    try:
        http.request("GET", "/health")
        response = http.getresponse()
        if response.status != 200:
            return False
        health = json.loads(response.read(512))
        return (isinstance(health, dict) and health.get("appId") == APP_ID
                and health.get("instance") == INSTANCE and health.get("importEnabled") is False)
    except (OSError, HTTPException, ValueError, RecursionError):
        return False
    finally:
        http.close()


def open_page(url):
    try:
        if webbrowser.open(url):
            return
    except (OSError, webbrowser.Error):
        pass
    print(f"请在浏览器中打开 {url}", file=sys.stderr, flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--catalog-import", action="store_true", help="enable one-time localhost catalog import")
    parser.add_argument("--open", action="store_true", help="open the map in your default browser")
    parser.add_argument("--port", type=int, help=f"localhost port (default {PORT}, use 0 for a free port)")
    options = parser.parse_args()
    if options.port is not None and not 0 <= options.port <= 65535:
        parser.error("--port 必须在 0 至 65535 之间。")
    # A consistent fallback keeps per-origin favorites available on the next double-click.
    ports = [options.port if options.port is not None else PORT]
    if options.open and options.port is None and not options.catalog_import:
        ports.extend([FALLBACK_PORT, 0])
    for port in ports:
        try:
            server = LocalServer(port, options.catalog_import)
            break
        except OSError as exc:
            if options.open and not options.catalog_import and port and our_server_is_running(port):
                print(origin(port) + "/", flush=True)
                open_page(origin(port) + "/")
                return
            if port == ports[-1]:
                raise SystemExit(f"无法在 {HOST}:{port} 启动地图，请尝试 python server.py --port 0。{exc}") from exc
            print(f"端口 {port} 不可用，正在切换端口。收藏和复核记录按浏览器地址分别保存。", file=sys.stderr)
    with server:
        url = server.origin + ("/capture" if options.catalog_import else "/")
        print(url, flush=True)
        if options.open:
            threading.Thread(target=open_page, args=(url,), daemon=True).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
