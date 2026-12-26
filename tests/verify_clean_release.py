"""Verify a clean local copy, a trusted release ZIP or a Git revision. See docs/国赛复现.md."""
import argparse
from functools import partial
from html.parser import HTMLParser
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
import importlib.util
import json
from pathlib import Path
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import threading
from time import perf_counter
from urllib.parse import quote, urljoin, urlsplit
import zipfile

ROOT = Path(__file__).resolve().parents[1]


class PageResources(HTMLParser):
    def __init__(self):
        super().__init__()
        self.urls = set()

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag in ("script", "img", "source") and attrs.get("src"):
            self.urls.add(attrs["src"])
        if tag == "link" and attrs.get("rel") in ("stylesheet", "preload", "icon") and attrs.get("href"):
            self.urls.add(attrs["href"])


def check_http(httpd):
    def request(path):
        connection = HTTPConnection("127.0.0.1", httpd.server_port, timeout=10)
        try:
            connection.request("GET", quote(path, safe="/?=&%"))
            response = connection.getresponse()
            body = response.read()
            if response.status != 200 or not body:
                raise AssertionError(f"HTTP {response.status}，请检查资源 {path}")
            return body
        finally:
            connection.close()

    health = json.loads(request("/health"))
    if health.get("appId") != "food-up-map" or health.get("importEnabled"):
        raise AssertionError("Unexpected service")
    counts = {key: len(json.loads(request(f"/data/{key}.json"))["catalog"]) for key in ("fuzhou", "wuhan")}
    page = PageResources()
    page.feed(request("/").decode("utf-8-sig"))
    # Leaflet is only loaded on demand. Verify its local files without fetching tiles.
    page.urls.update(("/vendor/leaflet/leaflet.js", "/vendor/leaflet/leaflet.css"))
    checked = set()
    while page.urls:
        path = page.urls.pop()
        if path.startswith("data:"):
            continue
        if urlsplit(path).scheme or urlsplit(path).netloc:
            raise AssertionError(f"首页加载依赖外部资源 {path}")
        path = urljoin("/", path)
        if path in checked:
            continue
        content = request(path)
        checked.add(path)
        if urlsplit(path).path.endswith(".css"):
            for item in re.findall(r"""url\(\s*['"]?([^)'"]+)['"]?\s*\)""", content.decode("utf-8")):
                if not item.startswith("#"):
                    page.urls.add(urljoin(path, item.strip()))
    return counts, len(checked)


def check_edge(origin, city_counts):
    from playwright.sync_api import expect, sync_playwright

    with sync_playwright() as toolkit:
        browser = toolkit.chromium.launch(channel="msedge", headless=True, args=["--no-proxy-server"])
        try:
            context = browser.new_context(locale="zh-CN", service_workers="block")
            external = []
            errors = []

            def restrict_to_test_server(route):
                url = route.request.url
                if url.startswith(origin + "/"):
                    route.continue_()
                else:
                    external.append(urlsplit(url).netloc)
                    route.abort()

            context.route("**/*", restrict_to_test_server)
            page = context.new_page()
            page.on("pageerror", lambda err: errors.append(err.stack or str(err)))
            page.on("response", lambda res: errors.append(f"{res.status} {res.url}") if res.status >= 400 else None)
            page.goto(origin, wait_until="domcontentloaded")
            expect(page.locator(".city-buttons strong")).to_have_text(["福州", "武汉"])
            for city, key, shop in (("福州", "fuzhou", "裕莲茶楼"), ("武汉", "wuhan", "三怪牛肉炒饭")):
                button = page.get_by_role("button", name=city, exact=True)
                if key == "wuhan":
                    button.click()
                    page.reload()
                expect(button).to_have_attribute("aria-pressed", "true")
                expect(page.locator("#videocount")).to_have_text(f"{city_counts[key]} 条视频")
                if key == "fuzhou":
                    page.locator("#origin").select_option(label="米丝林 · 店铺点位")
                    expect(page.locator("#location")).to_contain_text("已切换为「距出发点最近」")
                    expect(page.locator("#sort")).to_have_value("near")
                    page.locator("#sort").select_option("personal")
                    expect(page.locator("#location")).not_to_contain_text("已切换")
                page.locator("#search").fill(shop)
                page.locator("#places .place").filter(has=page.get_by_text(shop, exact=True)).first.click()
                expect(page.locator("#detail")).to_contain_text(shop)
                source = page.locator('#detail a[href*="www.bilibili.com/video/BV"]').first
                expect(source).to_be_visible()
            if external or errors:
                raise AssertionError({"external_requests": external, "page_errors": errors})
            return {"version": browser.version, "external_requests": external, "page_errors": errors}
        finally:
            browser.close()


def check_workflows(fresh, port):
    results = {}
    for name in ("check_locations.py", "check_notes.py", "check_trip.py", "check_national.py"):
        if not (fresh / "tests" / name).is_file():
            raise ValueError(f"源码缺少 tests/{name}，如只验收双城基础交互可使用 --edge。")
        target = f"http://127.0.0.1:{port}" if name == "check_national.py" else str(port)
        run = subprocess.run([sys.executable, "-B", "-X", "utf8", f"tests/{name}", target], cwd=fresh,
                             text=True, encoding="utf-8", errors="replace", capture_output=True, timeout=120)
        if run.returncode:
            raise AssertionError(f"{name} 验收失败\n" + run.stdout + run.stderr)
        results[name] = run.stdout.strip()
    return results


def prepare(fresh, args):
    fresh.mkdir()
    if args.local:
        patterns = ("server.py", "index.html", "*.js", "*.css", "*.cmd", "data/*.json", "docs/*.json",
                    "vendor/leaflet/**/*", "assets/**/*", "scripts/*.py", "tests/*.py", "tests/*.js")
        for pattern in patterns:
            for path in ROOT.glob(pattern):
                if path.is_file() and path.resolve() == path:
                    dest = fresh / path.relative_to(ROOT)
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(path, dest)
        return "local"
    if args.zip:
        source_zip = args.zip.resolve(strict=True)
        source = source_zip.name
    else:
        source_zip = fresh.parent / "source.zip"
        source = subprocess.check_output(
            ["git", "rev-parse", "--verify", "--end-of-options", f"{args.ref}^{{commit}}"], cwd=ROOT, text=True
        ).strip()
        subprocess.run(["git", "archive", "--format=zip", "-o", str(source_zip), source], cwd=ROOT, check=True)
    with zipfile.ZipFile(source_zip) as archive:
        for name in archive.namelist():
            if "\\" in name or ".." in Path(name).parts or not (fresh / name).resolve().is_relative_to(fresh):
                raise ValueError(f"Unsafe archive member: {name}")
        archive.extractall(fresh)
    return source


def isolated_service(server):
    if hasattr(server, "LocalServer"):
        return server.LocalServer(port=0)
    # Retain --ref support for archived provincial releases.
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), partial(server.Handler, import_enabled=False))
    server.PORT = httpd.server_port
    server.ORIGIN = f"http://127.0.0.1:{server.PORT}"
    return httpd


def verify(work, args):
    started = perf_counter()
    fresh = work / "extracted"
    source = prepare(fresh, args)
    if any((fresh / name).exists() for name in (".git", ".local", ".env", ".venv")):
        raise ValueError("The release must run without local development state.")
    for name in ("server.py", "index.html", "tests/test_data.py"):
        if not (fresh / name).is_file():
            raise ValueError(f"源码缺少 {name}，请检查目录结构和解压位置。")
    extracted = perf_counter()
    spec = importlib.util.spec_from_file_location("isolated_map_server", fresh / "server.py")
    server = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(server)
    if server.ROOT != fresh:
        raise ValueError("The test service is not using the extracted project.")

    server.Handler.log_request = lambda *args: None
    with isolated_service(server) as httpd:
        if httpd.server_address[0] != "127.0.0.1":
            raise AssertionError("验收服务必须仅监听本机回环地址。")
        origin = f"http://127.0.0.1:{httpd.server_port}"
        runner = threading.Thread(target=httpd.serve_forever, args=(0.05,), daemon=True)
        runner.start()
        try:
            counts, resource_count = check_http(httpd)
            http_done = perf_counter()
            ui = check_edge(origin, counts) if args.edge or args.edge_all else None
            if args.edge_all:
                ui["workflows"] = check_workflows(fresh, httpd.server_port)
            ui_done = perf_counter()
        finally:
            httpd.shutdown()
            runner.join()
    tests = subprocess.run([sys.executable, "-I", "-X", "utf8", "-B", "-m", "unittest", "discover",
                            "-s", "tests", "-p", "test_*.py"],
                           text=True, encoding="utf-8", errors="replace", capture_output=True, cwd=fresh)
    total = re.search(r"Ran (\d+) tests?", tests.stderr)
    skipped = re.search(r"skipped=(\d+)", tests.stderr)
    skipped_count = int(skipped[1]) if skipped else 0
    if tests.returncode or not total or int(total[1]) <= skipped_count:
        raise AssertionError("离线测试失败\n" + tests.stdout + tests.stderr)
    done = perf_counter()
    return {"source": source, "system": platform.platform(), "python": platform.python_version(),
            "city_counts": counts, "static_resources": resource_count, "edge": ui,
            "unit_tests": int(total[1]), "skipped": skipped_count, "data_tests": tests.stderr.strip(),
            "seconds": {"archive_and_extract": round(extracted-started, 3),
                        "http_checks": round(http_done-extracted, 3),
                        "browser_checks": round(ui_done-http_done, 3),
                        "total_through_data_tests": round(done-started, 3)}}


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    selection = cli.add_mutually_exclusive_group()
    selection.add_argument("--ref", default="HEAD", help="Git commit for the clean build (default: HEAD)")
    selection.add_argument("--zip", type=Path, help="Trusted source ZIP with server.py at its root")
    selection.add_argument("--local", action="store_true", help="Copy the working files without Git or local state")
    cli.add_argument("--edge", action="store_true", help="Add the real Edge checks; requires Python Playwright")
    cli.add_argument("--edge-all", action="store_true", help="Include Edge checks of location, video notes and trips")
    cli.add_argument("--summary", action="store_true", help="Show a short Chinese summary instead of JSON")
    args = cli.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        report = verify(Path(tmp).resolve(), args)
    if args.summary:
        print(f"离线验收通过，Python {report['python']}，用时 {report['seconds']['total_through_data_tests']} 秒。")
        print(f"首页和 {report['static_resources']} 项静态资源可用，"
              f"自动测试通过 {report['unit_tests'] - report['skipped']} 项，跳过 {report['skipped']} 项。")
        counts = report["city_counts"]
        print(f"视频目录含福州 {counts['fuzhou']} 条、武汉 {counts['wuhan']} 条。")
        if args.edge_all:
            print("Edge 双城基础交互、定位、视频复核、行程与国赛专项验收通过。")
        elif args.edge:
            print("Edge 双城基础交互验收通过。")
        else:
            print("本次未启动浏览器。可双击「启动.cmd」体验地图。")
    else:
        print(json.dumps(report, ensure_ascii=True, indent=2))
