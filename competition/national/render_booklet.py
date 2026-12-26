"""Print the editable national booklet. Add --capture to update its real UI illustrations.

Run from the project tree with Python, Playwright and Microsoft Edge. No public
service, profile, saved coordinates, account or remote model is used.
"""
from argparse import ArgumentParser
from pathlib import Path
import sys
import threading

from playwright.sync_api import expect, sync_playwright

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUTPUT = HERE.parent / "国赛作品说明.pdf"
FIGURES = HERE / "figures"


def capture(browser):
    sys.path.insert(0, str(ROOT))
    import server

    FIGURES.mkdir(exist_ok=True)
    server.Handler.log_request = lambda *args: None
    with server.LocalServer() as service:
        task = threading.Thread(target=service.serve_forever, args=(0.05,), daemon=True)
        task.start()
        try:
            with browser.new_context(locale="zh-CN", device_scale_factor=1.7, reduced_motion="reduce",
                                     viewport={"width": 1350, "height": 1050}, service_workers="block") as context:
                context.route("**/*", lambda r: r.continue_() if r.request.url.startswith(service.origin + "/") else r.abort())
                page = context.new_page()
                page.set_default_timeout(6000)
                errors = []
                page.on("pageerror", lambda err: errors.append(str(err)))
                locate = page.locator

                def load(city):
                    page.goto(service.origin + "/?city=" + city)
                    expect(locate("#places .place").first).to_be_visible()
                    expect(locate("#trip-toggle")).to_be_visible()
                    expect(locate("#plot .road-layer")).to_have_count(1)

                def snap(selector, title):
                    el = locate(selector).first
                    expect(el).to_be_visible()
                    el.screenshot(path=FIGURES / (title + ".png"), animations="disabled", caret="hide")

                load("wuhan")
                snap(".map-panel", "wuhan")
                locate("#search").fill("三怪牛肉炒饭")
                expect(locate("#detail .watch")).to_have_count(2)
                snap("#detail", "two-films")
                locate("#search").fill("热干面 或 咖啡")
                expect(locate("#places .place")).to_have_count(5)
                expect(locate("#detail h3")).to_have_text("李面咖屋")
                locate("#detail .score-info summary").click()
                expect(locate("#detail .score-info")).to_contain_text("13")
                snap(".score-info", "score")
                page.set_viewport_size({"width": 390, "height": 900})
                snap("#detail", "mobile")
                page.set_viewport_size({"width": 1350, "height": 1050})
                load("fuzhou")
                snap(".map-panel", "fuzhou")
                locate("#search").fill("厚千禧汉堡")
                snap("#videos .film:has(a[href*='BV1ThGHzREk5'])", "closure")
                locate("#origin").select_option(label="米丝林 · 店铺点位")
                locate("#search").fill("鼓楼区 2公里内 想吃面 不要牛肉")
                expect(locate("#places .place-name")).to_have_text(["福噜面馆", "THE GOOOD PASTA"])
                snap(".map-panel", "noodles")
                snap("#intent", "intent")
                locate("#search").fill("")
                locate("#clear-origin").click()
                locate("#trip-nav").click()
                for name in ("米丝林", "狼群斯", "裕莲茶楼"):
                    value = locate("#trip-add option").filter(has_text=name).first.get_attribute("value")
                    locate("#trip-add").select_option(value=value)
                expect(locate(".trip-summary")).to_contain_text("8.67")
                locate("#trip-optimize").click()
                expect(locate(".trip-place strong")).to_have_text(["米丝林", "裕莲茶楼", "狼群斯"])
                expect(locate(".trip-summary")).to_contain_text("4.59")
                expect(locate(".trip-delta")).to_contain_text("4.08")
                page.set_viewport_size({"width": 930, "height": 1050})
                snap("#trip", "plan")
                page.set_viewport_size({"width": 1350, "height": 1050})
                if locate("#route-view").is_visible():
                    locate("#route-view").click()
                snap(".map-panel", "route")
                if errors:
                    raise RuntimeError(errors)
        finally:
            service.shutdown()
            task.join()


def render(browser):
    page = browser.new_page(viewport={"width": 1220, "height": 840}, locale="zh-CN")
    page.emulate_media(media="print")
    page.goto((HERE / "booklet.html").as_uri(), wait_until="load")
    page.evaluate("document.fonts.ready")
    metrics = page.evaluate("""() => [...document.querySelectorAll('section')].map((p,i) => {
        const footer = p.querySelector('footer').getBoundingClientRect().top;
        const content = [...p.children].filter(c=>c.tagName !== 'FOOTER');
        const bottom = Math.max(...content.map(el=>el.getBoundingClientRect().bottom));
        const missing = [...p.querySelectorAll('img')].filter(el=>!el.complete||!el.naturalWidth).map(el=>el.src);
        const clipped = [...p.querySelectorAll('p,table,figcaption,h1,h2,h3,pre')].filter(el=>el.scrollWidth>el.clientWidth+2)
            .map(el=>el.textContent.slice(0,20));
        return {page:i+1, gap:Math.round(footer-bottom), missing, clipped};
    })""")
    print("Content to footer (px):", [p["gap"] for p in metrics])
    errors = [p for p in metrics if p["gap"] < 8 or p["missing"] or p["clipped"]]
    if errors:
        raise ValueError(errors)
    page.pdf(path=str(OUTPUT), prefer_css_page_size=True, print_background=True, outline=True, tagged=True)
    print(OUTPUT)


if __name__ == "__main__":
    cli = ArgumentParser(description=__doc__)
    cli.add_argument("--capture", action="store_true", help="Regenerate all UI images before printing")
    args = cli.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True, args=["--no-proxy-server"])
        try:
            if args.capture:
                capture(browser)
            render(browser)
        finally:
            browser.close()
