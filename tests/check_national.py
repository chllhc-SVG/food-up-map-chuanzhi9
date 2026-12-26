"""Browser checks for the combined national release. Accepts a loopback origin or port."""

from playwright.sync_api import expect, sync_playwright
from browser_target import selected_origin


def check_search(page):
    query = page.locator("#search")
    query.fill("鼓楼区 2公里内 想吃面 不要牛肉")
    expect(page.locator("#intent")).to_contain_text("出发点")
    expect(page.locator("#places .place")).to_have_count(0)
    query.press("Enter")
    expect(page.locator("#origin")).to_be_focused()
    page.locator("#origin").select_option(label="米丝林 · 店铺点位")
    expect(page.locator("#places .place-name")).to_have_text(["福噜面馆", "THE GOOOD PASTA"])
    expect(page.locator("#detail .watch").first).to_have_attribute(
        "href", "https://www.bilibili.com/video/BV1wCjG6nEUH/"
    )
    expect(page.locator("#detail")).to_contain_text("790 米")
    query.focus()
    query.dispatch_event("keydown", {"key": "Enter", "isComposing": True})
    expect(query).to_be_focused()
    query.press("Enter")
    expect(page.locator("#detail")).to_be_focused()
    page.locator(".score-info summary").click()
    expect(page.locator(".score-info")).to_contain_text("匹配分 14")
    expect(page.locator(".score-info")).to_contain_text("口味 +4")
    page.locator("#radius").select_option("1")
    expect(page.locator("#places .place")).to_have_count(1)
    page.locator("#clear-origin").click()
    expect(page.locator("#sort")).to_have_value("personal")
    page.locator("#reset").click()
    page.locator("#taste-toggle").click()
    page.locator("#prefer-咖啡").click()
    page.locator("#avoid-面").click()
    expect(page.locator("#places .place").first).to_contain_text("咖啡")
    page.reload()
    expect(page.locator("#intent")).to_contain_text("排除 面")
    page.locator("#filter-面").click()
    expect(page.locator("#places .place")).to_have_count(0)
    page.locator("#taste-toggle").click()
    page.locator("#clear-taste").click()
    expect(page.locator("#places .place")).to_have_count(10)
    page.locator("#taste-toggle").click()
    page.locator("#reset").click()
    query.fill("关中往事")
    expect(page.locator("#detail .warning").first).to_contain_text("迁址")
    expect(page.locator("#detail .trip-action")).to_have_count(0)
    page.locator("#eligible").click()
    expect(page.locator("#places .place")).to_have_count(0)
    page.locator("#reset").click()


def check_map(page):
    expect(page.locator("#plot .road-layer path").first).to_be_visible()
    page.locator("#trip-nav").click()
    picker = page.locator("#trip-add")
    for name in ["米丝林", "狼群斯", "裕莲茶楼"]:
        option = picker.locator("option").filter(has_text=name)
        picker.select_option(value=option.get_attribute("value"))
    expect(page.locator("#plot .route-stop")).to_have_count(3)
    page.locator("#trip-optimize").click()
    expect(page.locator("#trip-toggle")).to_contain_text("4.59 公里")
    expect(page.locator(".trip-delta")).to_contain_text("4.08 公里")
    page.locator("#plot .route-stop").nth(1).press("Enter")
    expect(page.locator("#detail h3")).to_have_text("裕莲茶楼")
    page.locator("#trip-toggle").click()
    expect(page.locator("#plot .route-stop")).to_have_count(0)
    page.get_by_role("button", name="武汉", exact=True).click()
    expect(page.locator("#videocount")).to_have_text("359 条视频")
    page.locator("#search").fill("热干面 或 咖啡")
    expect(page.locator("#places .place-name").first).to_have_text("李面咖屋")
    expect(page.locator("#detail h3")).to_have_text("李面咖屋")
    expect(page.locator("#trip-nav")).to_have_text("我的行程")
    page.locator("#search").fill("BV1sxsG63EqW")
    page.locator("#search").press("Enter")
    expect(page.locator("#catalog")).to_be_focused()
    expect(page.locator("#videocount")).to_have_text("1 条视频")


def check_tile_outage(browser, origin):
    """Block every non-loopback request before it goes out, including the optional street layer."""
    with browser.new_context(locale="zh-CN", service_workers="block") as context:
        blocked, errors = [], []

        def isolate(route):
            if route.request.url.startswith(origin + "/"):
                return route.continue_()
            blocked.append(route.request.url)
            route.abort()

        context.route("**/*", isolate)
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(origin + "/")
        page.locator("#search").fill("福噜面馆")
        expect(page.locator("#detail h3")).to_have_text("福噜面馆")
        expect(page.locator("#plot .road-layer path").first).to_be_visible()
        assert not blocked, blocked
        page.locator("#online").click()
        expect(page.locator("#location")).to_contain_text("已恢复离线坐标图")
        expect(page.locator("#online")).to_have_attribute("aria-pressed", "false")
        expect(page.locator("#plot .road-layer path").first).to_be_visible()
        expect(page.locator("#detail h3")).to_have_text("福噜面馆")
        assert blocked and all(url.startswith("https://tile.openstreetmap.org/") for url in blocked), blocked
        assert not errors, errors


def main():
    origin = selected_origin()
    errors, external = [], []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", args=["--no-proxy-server"])
        try:
            for width in (1366, 390):
                page = browser.new_page(viewport={"width": width, "height": 860}, locale="zh-CN")
                page.on("pageerror", lambda error: errors.append(str(error)))
                page.on("request", lambda req: external.append(req.url) if not req.url.startswith(origin + "/") else None)
                page.goto(origin + "/")
                expect(page.locator("#videocount")).to_have_text("293 条视频")
                check_search(page)
                check_map(page)
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
                page.close()
            assert not errors, errors
            assert not external, external
            check_tile_outage(browser, origin)
        finally:
            browser.close()
    print("PASS: desktop and phone search, preferences, radius, review, itinerary, risk, city isolation and tile outage")


if __name__ == "__main__":
    main()
