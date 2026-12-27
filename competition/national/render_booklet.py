"""Print the editable national booklet. Add --capture to update its real UI illustrations.

Run from the project tree with Python, Playwright and Microsoft Edge. No public
service, profile, saved coordinates, account or remote model is used. The
optional OCR screenshot uses a synthetic local video, never a creator's footage.

To reproduce the complete booklet from the project root on Windows:
python competition/national/render_booklet.py --capture --ocr-demo docs/字幕识别练习.mp4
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


def capture(browser, ocr_demo):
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
                # Separate session state from the examples with hand-picked shop lists.
                page.evaluate("localStorage.clear()")
                load("fuzhou")
                locate("#plan-tab").click()
                locate("#plan-say").click()
                locate("#plan-words").fill("从 La Mesca 出发，先吃面，再吃甜品，1200 米内")
                locate("#plan-words").press("Enter")
                expect(locate("#plan-words-status")).to_contain_text("已选")
                expect(locate("#plan-origin option:checked")).to_contain_text("La Mesca")
                expect(locate(".p-count")).to_contain_text("1 / 32")
                expect(locate(".p-why")).to_contain_text("605")
                locate("#plan-budget").fill("1000")
                expect(locate("#plan-result")).to_contain_text("163")
                expect(locate("#plan-use")).to_have_count(0)
                locate("#plan-budget").fill("1200")
                locate("#plan-lock").click()
                locate("#plan-skip-2").click()
                expect(locate("#plan-result")).to_contain_text("jili糖水")
                expect(locate("#plan-result")).to_contain_text("403")
                expect(locate("#plan-use")).to_have_count(0)
                page.set_viewport_size({"width": 1120, "height": 1080})
                snap("#plan-result", "substitute")
                locate("#plan-relax").click()
                expect(locate("#plan-budget")).to_have_value("1603")
                expect(locate("#plan-use")).to_be_visible()
                load("fuzhou")
                page.set_viewport_size({"width": 1260, "height": 1080})
                locate("#evidence-tab").click()
                locate("#ev-demo").click()
                expect(locate("#ev-rows .ev-confirm").first).to_be_disabled()
                expect(locate("#ev-rows")).to_contain_text("下一家不知道叫什么")
                snap("#ev-rows", "practice")
                locate("#ev-example-clip").select_option("BV1wCjG6nEUH")
                locate("#ev-example").click()
                expect(locate("#ev-rows .ev-confirm").first).to_be_enabled()
                expect(locate("#ev-rows")).to_contain_text("咸蛋黄狮子头")
                snap("#ev-rows .ev-draft", "dish")
                locate("#ev-rows .ev-confirm").first.click()
                expect(locate("#ev-saved")).to_contain_text("咸蛋黄狮子头")
                locate("#approved button").first.click()
                expect(locate("#detail h3")).to_have_text("福噜面馆")
                locate("#plan-tab").click()
                locate("#plan-first").select_option("咸蛋黄狮子头")
                expect(locate("#plan-result")).to_contain_text("福噜面馆")
                expect(locate("#plan-result")).to_contain_text("咸蛋黄狮子头")
                snap("#plan-result .p-stop", "confirmed")
                locate("#evidence-tab").click()
                locate("#ev-saved .ev-remove").first.click()
                expect(locate("#approved button")).to_have_count(0)
                expect(locate('#plan-first option[value="咸蛋黄狮子头"]')).to_have_count(0)
                if ocr_demo:
                    load("fuzhou")
                    locate("#evidence-tab").click()
                    locate("#frame-panel summary").click()
                    locate("#frame-file").set_input_files(ocr_demo.resolve(strict=True))
                    locate("#frame-step").select_option("2")
                    page.wait_for_function("document.querySelector('#frame-preview').readyState >= 2")
                    locate("#frame-read").click()
                    expect(locate("#frame-status")).to_contain_text("本次读取", timeout=45000)
                    result = locate("#frame-text").input_value().splitlines()
                    if len(result) != 5:
                        raise ValueError(f"The five-cue illustration cannot use this sample: {result!r}")
                    print("OCR demo:", *result, sep="\n")
                    # The browser returns to the first frame asynchronously after the last sample.
                    page.wait_for_function("""() => {
                        const video = document.querySelector('#frame-preview');
                        return !video.seeking && video.readyState >= 2 && video.currentTime < 0.05;
                    }""")
                    page.wait_for_timeout(750)  # Let the native loading indicator fade away.
                    snap("#frame-panel", "ocr")
                    locate("#frame-practice").click()
                    expect(locate("#ev-rows .ev-confirm").first).to_be_disabled()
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
    cli.add_argument("--ocr-demo", type=Path, help="With --capture, also refresh the Windows OCR illustration")
    cli.add_argument("--no-print", action="store_true", help="Check UI examples without printing a new PDF")
    args = cli.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True, args=["--no-proxy-server"])
        try:
            if args.capture:
                capture(browser, args.ocr_demo)
            if not args.no_print:
                render(browser)
        finally:
            browser.close()
