"""Check a standalone map in Edge. Optionally pass the HTML to verify; otherwise build it first."""
import argparse
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from urllib.parse import unquote, urlsplit

from playwright.sync_api import expect, sync_playwright


def exercise(page, url):
    page.goto(url)
    expect(page.locator("#videocount")).to_have_text("293 条视频")
    page.locator("#plan-tab").click()
    expect(page.locator(".p-count")).to_contain_text("1 / 32")
    page.locator("#plan-budget").fill("1000")
    expect(page.locator("#plan-relax")).to_contain_text("1163")
    page.locator("#evidence-tab").click()
    page.locator("#ev-example").click()
    expect(page.locator("#ev-rows mark").first).to_have_text("咸蛋黄狮子头")
    page.locator("#ev-rows .ev-confirm").first.click()
    page.locator("#approved button").first.click()
    expect(page.locator("#detail h3")).to_have_text("福噜面馆")
    page.locator("#evidence-tab").click()
    page.locator("#ev-saved .ev-remove").click()
    page.locator("#find-tab").click()
    page.locator("#reset").click()
    expect(page.locator("#plot .road-layer path").first).to_be_visible()
    expect(page.locator('script[type="application/json"][id^="map-data-"]')).to_have_count(4)
    expect(page.locator('script[src],link[rel="stylesheet"]')).to_have_count(0)
    assert page.evaluate("window.L?.version === '1.9.4'")
    assert page.locator(".city-art").evaluate("el => el.complete && el.naturalWidth > 0")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")

    page.locator("#origin").select_option(label="米丝林 · 店铺点位")
    page.locator("#search").fill("鼓楼区 2公里内 想吃面 不要牛肉")
    expect(page.locator("#places .place-name")).to_have_text(["福噜面馆", "THE GOOOD PASTA"])
    film = page.locator("#detail .watch").first
    expect(film).to_be_visible()
    expect(film).to_have_attribute("href", "https://www.bilibili.com/video/BV1wCjG6nEUH/")
    page.locator("#clear-origin").click()
    page.locator("#reset").click()

    panel = page.locator(".note-panel")
    panel.locator("summary").click()
    panel.get_by_label("视频链接").fill("BV1v4VpzgE5h")
    panel.get_by_role("button", name="核对来源与店址").click()
    expect(panel).to_contain_text("以下店铺已有同一原视频的关联记录")
    panel.locator("summary").click()

    page.locator("#trip-nav").click()
    picker = page.locator("#trip-add")
    for name in ("米丝林", "狼群斯", "裕莲茶楼"):
        picker.select_option(value=picker.locator("option").filter(has_text=name).get_attribute("value"))
    page.locator("#trip-optimize").click()
    expect(page.locator(".trip-place strong")).to_have_text(["米丝林", "裕莲茶楼", "狼群斯"])
    expect(page.locator("#plot .route-stop")).to_have_count(3)
    expect(page.locator("#trip-toggle")).to_contain_text("4.59 公里")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")

    page.get_by_role("button", name="武汉", exact=True).click()
    expect(page.locator("#videocount")).to_have_text("359 条视频")
    page.reload()
    expect(page.locator("#videocount")).to_have_text("359 条视频")
    expect(page.locator("#plot .road-layer path").first).to_be_visible()
    page.locator("#search").fill("三怪牛肉炒饭")
    expect(page.locator("#detail h3")).to_have_text("三怪牛肉炒饭")
    expect(page.locator('#detail .watch[href^="https://www.bilibili.com/video/BV"]').first).to_be_visible()
    page.get_by_role("button", name="福州", exact=True).click()
    expect(page.locator("#videocount")).to_have_text("293 条视频")


def check(path):
    html = path.read_text(encoding="utf-8")
    assert "BSD 2-Clause License" in html and "Volodymyr Agafonkin" in html
    assert "sourceMappingURL" not in html
    url = path.as_uri()
    with sync_playwright() as toolkit:
        browser = toolkit.chromium.launch(channel="msedge", headless=True, args=["--no-proxy-server"])
        try:
            for width in (1366, 390):
                errors, extra_requests = [], []
                with browser.new_context(viewport={"width": width, "height": 860}, locale="zh-CN",
                                         is_mobile=width == 390, has_touch=width == 390,
                                         offline=True, service_workers="block") as context:
                    page = context.new_page()
                    page.set_default_timeout(6000)
                    page.on("pageerror", lambda err: errors.append(err.stack or str(err)))

                    def audit(request):
                        ref = urlsplit(request.url)
                        if ref.scheme == "file" and unquote(ref.path) == unquote(urlsplit(url).path):
                            return
                        if ref.scheme not in {"data", "blob"}:
                            extra_requests.append(request.url)

                    page.on("request", audit)
                    exercise(page, url)
                    assert not extra_requests and not errors, (extra_requests, errors)
                    print(f"PASS: offline file, {width}px, search, sources, notes, 3-stop trip, paired planning, evidence, both cities. "
                          "No other files or network requests.")
        finally:
            browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("html", type=Path, nargs="?", help="Optional trusted standalone file")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as folder:
        standalone = Path(folder).resolve() / "双城美食地图 离线.html"
        if args.html:
            shutil.copyfile(args.html, standalone)
        else:
            builder = Path(__file__).resolve().parents[1] / "scripts" / "build_portable.py"
            subprocess.run([sys.executable, "-B", str(builder), "--output", str(standalone)],
                           check=True, cwd=folder, stdout=subprocess.DEVNULL)
        print(f"Standalone HTML: {standalone.stat().st_size:,} bytes")
        check(standalone)
