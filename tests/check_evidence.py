"""Check the two city evidence flows on a local service using Edge. Timed cues are fictional test inputs."""
import json

from playwright.sync_api import expect, sync_playwright

from browser_target import selected_origin


def exercise(page, url):
    locate = page.locator
    page.goto(url)
    expect(locate("#videocount")).to_have_text("293 条视频")
    locate("#evidence-tab").click()
    locate("#ev-example").click()
    cards = locate("#ev-rows .ev-draft")
    expect(cards).to_have_count(2)
    expect(cards.first.locator("mark")).to_have_text("咸蛋黄狮子头")
    expect(cards.first.locator(".ev-top a")).to_have_attribute(
        "href", "https://www.bilibili.com/video/BV1wCjG6nEUH/"
    )
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    expect(locate("#ev-saved")).to_be_empty()
    cards.first.locator("input").fill("不在原句的菜名")
    cards.first.locator(".ev-confirm").click()
    expect(cards.first.locator(".ev-err")).to_contain_text("实际出现")
    expect(locate("#ev-saved")).to_be_empty()
    cards.first.locator("input").fill("咸蛋黄狮子头")
    cards.first.locator(".ev-confirm").click()
    expect(locate("#ev-saved")).to_contain_text("咸蛋黄狮子头")
    locate("#approved button").first.click()
    expect(locate("#search")).to_have_value("咸蛋黄狮子头")
    expect(locate("#detail h3")).to_have_text("福噜面馆")
    locate("#plan-tab").click()
    expect(locate('#plan-first option[value="咸蛋黄狮子头"]')).to_have_count(1)
    page.reload()
    expect(locate("#videocount")).to_have_text("293 条视频")
    locate("#evidence-tab").click()
    expect(locate("#ev-saved")).to_contain_text("咸蛋黄狮子头")
    locate("#ev-saved .ev-remove").click()
    expect(locate("#ev-saved")).to_be_empty()
    expect(locate('#plan-first option[value="咸蛋黄狮子头"]')).to_have_count(0)

    # Text can arrive before the original BV. It cannot silently move to a second video.
    subtitle = "00:02 福噜面馆的牛肉面很好吃"
    locate("#ev-text").fill(subtitle)
    locate("#ev-bvid").fill("BV1wCjG6nEUH")
    expect(locate("#ev-text")).to_have_value(subtitle)
    locate("#ev-analyze").click()
    expect(cards).to_have_count(1)
    locate("#ev-bvid").fill("BV1VXMp6yEJT")
    expect(locate("#ev-text")).to_have_value("")
    expect(cards).to_have_count(0)
    locate("#ev-text").fill(subtitle)
    locate("#ev-analyze").click()
    expect(cards.locator("select").first).to_have_value("")
    locate("#ev-text").fill("00:01 云角小馆的牛肉面好吃")
    locate("#ev-analyze").click()
    expect(locate("#ev-status")).to_contain_text("虚构")
    expect(locate("#ev-bvid")).to_have_value("")
    expect(cards.locator(".ev-confirm")).to_be_disabled()
    locate("#ev-demo").click()
    expect(cards).to_have_count(3)
    expect(locate("#ev-status")).to_contain_text("虚构")
    expect(locate("#ev-rows .ev-confirm:enabled")).to_have_count(0)
    expect(locate("#ev-rows a")).to_have_count(0)
    if locate("#frame-practice").count():
        locate("#frame-panel summary").click()
        locate("#frame-text").fill("00:03 云角小馆\n00:07 牛肉面好吃")
        locate("#frame-practice").click()
        expect(cards).to_have_count(1)
        expect(locate("#ev-status")).to_contain_text("虚构")
        expect(locate("#ev-bvid")).to_have_value("")
        expect(cards.locator(".ev-top")).to_contain_text("00:07")
        expect(cards.locator(".ev-context")).to_contain_text("00:03")
        locate("#ev-analyze").click()
        expect(cards).to_have_count(1)
        expect(cards.locator(".ev-confirm")).to_be_disabled()
        expect(locate("#ev-saved")).to_be_empty()
        locate("#frame-panel summary").click()
    bvid = "BV1N17e6HEq2"
    locate("#ev-bvid").fill(bvid)
    expect(locate("#ev-text")).to_have_value("")
    text = "00:05 来到 bitter shop\n00:11 蛋糕好吃\n00:25 下一家\n00:26 拿铁不推荐"
    locate("#ev-file").set_input_files(
        {"name": "虚构片段.txt", "mimeType": "text/plain", "buffer": text.encode("utf-8")}
    )
    expect(cards).to_have_count(2)
    expect(cards.first.locator(".ev-top a")).to_have_attribute(
        "href", f"https://www.bilibili.com/video/{bvid}/?t=11"
    )
    expect(cards.first.locator(".ev-context a")).to_have_attribute(
        "href", f"https://www.bilibili.com/video/{bvid}/?t=5"
    )
    cards.last.locator(".ev-confirm").click()
    expect(cards.last.locator(".ev-err")).to_contain_text("分店")
    expect(locate("#ev-saved")).to_be_empty()
    cards.first.locator(".ev-confirm").click()
    expect(locate("#ev-saved")).to_contain_text("bitter shop")
    page.get_by_role("button", name="武汉", exact=True).click()
    expect(locate("#videocount")).to_have_text("359 条视频")
    locate("#evidence-tab").click()
    expect(locate("#ev-saved")).to_be_empty()
    locate("#ev-bvid").fill(bvid)
    locate("#ev-text").fill(text)
    locate("#ev-analyze").click()
    expect(locate("#ev-status")).to_contain_text("BV")
    expect(cards).to_have_count(0)
    page.get_by_role("button", name="福州", exact=True).click()
    expect(locate("#videocount")).to_have_text("293 条视频")
    locate("#evidence-tab").click()
    expect(locate("#ev-saved .ev-context")).to_contain_text("bitter shop")
    locate("#ev-saved .ev-remove").click()
    locate("#ev-bvid").fill(bvid)
    source = [{"place": "三甘室", "dish": "泡芙", "stance": "neutral",
               "quote": "泡芙 <strong>示例</strong>", "url": "https://example.org/"}]
    locate("#ev-text").fill(json.dumps(source, ensure_ascii=False))
    locate("#ev-analyze").click()
    expect(cards).to_have_count(1)
    expect(cards.locator(".ev-quote strong")).to_have_count(0)
    expect(cards.locator(".ev-top a")).to_have_attribute("href", f"https://www.bilibili.com/video/{bvid}/")
    cards.locator(".ev-confirm").click()
    expect(locate("#ev-saved")).to_contain_text("仅提及")
    expect(locate("#approved button")).to_have_count(0)
    locate("#ev-saved .ev-remove").click()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")


def check(origin):
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(channel="msedge", headless=True, args=["--no-proxy-server"])
        try:
            for width in [1366, 390]:
                errors = []
                with browser.new_context(viewport={"width": width, "height": 860}, locale="zh-CN",
                                         is_mobile=width == 390, has_touch=width == 390,
                                         service_workers="block") as context:
                    def isolate(route):
                        if route.request.url.startswith(origin + "/"):
                            route.continue_()
                        else:
                            errors.append("External request blocked")
                            route.abort()
                    context.route("**/*", isolate)
                    page = context.new_page()
                    page.on("pageerror", lambda err: errors.append(err.stack or str(err)))
                    page.set_default_timeout(6000)
                    exercise(page, origin)
                    assert not errors, errors
        finally:
            browser.close()
    print("PASS: local evidence, trusted drafts, timed attribution, verification, undo, city isolation, search and plan")


if __name__ == "__main__":
    check(selected_origin())
