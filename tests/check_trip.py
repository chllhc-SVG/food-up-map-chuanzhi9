"""Optional Edge acceptance test. Start server.py, then run:
python tests/check_trip.py [8794]

Uses isolated Playwright contexts, a synthetic position, and the bundled snapshots.
"""
from itertools import permutations
import json
from math import asin, cos, isclose, radians, sin, sqrt
from pathlib import Path
from urllib.parse import urlsplit

from browser_target import selected_origin
from playwright.sync_api import expect, sync_playwright

URL = selected_origin()
DATA = Path(__file__).resolve().parents[1] / "data"
STORAGE = "flavor-atlas-trip-v1-"
DEVICE = {"latitude": 26.0834567, "longitude": 119.2956789}


def places(city):
    return json.loads((DATA / f"{city}.json").read_text(encoding="utf-8-sig"))["places"]


FUZHOU = {p["name"]: p for p in places("fuzhou")}


def key(name):
    return f"fuzhou|{name}|{FUZHOU[name]['address']}"


def distance(a, b):
    y1, y2 = radians(a["lat"]), radians(b["lat"])
    x = radians(a["lon"] - b["lon"])
    return 12742.0176 * asin(sqrt(sin((y2 - y1) / 2)**2 + cos(y1) * cos(y2) * sin(x / 2)**2))


def check_shortest(page, start=None, pinned=False):
    """Independently exhaust the legal orders and compare to the displayed result."""
    names = page.locator(".trip-place strong")
    original = names.all_inner_texts()
    first_leg = {n: distance(start, FUZHOU[n]) if start else 0 for n in original}
    between = {(a, b): distance(FUZHOU[a], FUZHOU[b]) for a in original for b in original}

    def length(order):
        return first_leg[order[0]] + sum(between[pair] for pair in zip(order, order[1:]))

    minimum = min(length(order) for order in permutations(original)
                  if not pinned or order[0] == original[0])
    page.locator("#trip-optimize").click()
    result = names.all_inner_texts()
    assert sorted(result) == sorted(original)
    assert not pinned or result[0] == original[0]
    assert isclose(length(result), minimum, abs_tol=1e-8), (result, length(result), minimum)
    if minimum >= 1:
        assert f"{round(minimum, 2):g} 公里" in page.locator(".trip-summary").inner_text()
    # Equal-distance orders must be stable on repeated optimization.
    page.locator("#trip-optimize").click()
    expect(names).to_have_text(result)
    return result


def select_place(page, name):
    page.locator("#search").fill(name)
    page.locator("#places .place").filter(has=page.get_by_text(name, exact=True)).first.click()
    expect(page.locator("#detail")).to_contain_text(name)


def verify_plan(page):
    page.goto(URL + "/?city=fuzhou")
    expect(page.locator("#trip-toggle")).to_be_visible()
    for name in ("银河隧道", "晨小馆", "狼群斯", "裕莲茶楼"):
        select_place(page, name)
        if name in ("银河隧道", "晨小馆"):
            expect(page.locator("#detail .trip-action")).to_have_count(0)
        page.locator("#detail").get_by_role("button", name="☆ 收藏这家店").click()
    select_place(page, "米丝林")
    page.locator("#detail .trip-action").click()
    expect(page.locator("#detail .trip-action")).to_contain_text("移出行程")
    page.locator(".trip-add button").click()
    names = page.locator(".trip-place strong")
    expect(names).to_have_text(["米丝林", "狼群斯", "裕莲茶楼"])
    expect(page.locator(".trip-address").last).to_contain_text("地址参考")
    expect(page.locator(".trip-add button")).to_be_disabled()
    assert check_shortest(page, pinned=True) == ["米丝林", "裕莲茶楼", "狼群斯"]
    meters = round(distance(FUZHOU["米丝林"], FUZHOU["裕莲茶楼"]) * 1000)
    expect(page.locator(".trip-leg").nth(1)).to_have_text(f"距上站 {meters} 米")
    expect(page.locator(".trip-delta")).to_contain_text("比原顺序少约")
    page.get_by_role("button", name="还原顺序").click()
    page.locator("#trip-first").select_option(label="裕莲茶楼")
    expect(names.first).to_have_text("裕莲茶楼")
    page.locator(".trip-actions button[title^='上移']").nth(1).click()
    expect(names.first).to_have_text("米丝林")
    page.locator(".trip-actions button[title^='下移']").first.click()
    expect(names.first).to_have_text("裕莲茶楼")
    page.locator(".trip-place").last.click()
    expect(page.locator("#detail")).to_contain_text("狼群斯")
    page.locator("#detail .trip-action").click()
    expect(names).to_have_count(2)
    page.locator("#trip-toggle").click()
    expect(page.locator("#trip-body")).to_be_hidden()
    page.locator("#trip-nav").click()
    for name in ("金山夜面馆", "内幸町拉面", "福噜面馆", "狼群斯", "虽不起眼牛肉馆", "La Q tapa"):
        page.locator("#trip-add").select_option(value=key(name))
    expect(names).to_have_count(8)
    expect(page.locator("#trip-add")).to_have_count(0)
    page.locator("#origin").select_option(label="银河隧道 · 片区参考")
    expect(page.locator(".trip-origin")).to_contain_text("改从首站")
    page.locator("#origin").select_option(label="米丝林 · 店铺点位")
    page.locator("#trip-first").select_option(label="内幸町拉面")
    check_shortest(page, FUZHOU["米丝林"], pinned=True)
    page.locator("#trip-first").select_option(label="自动选择")
    check_shortest(page, FUZHOU["米丝林"])
    page.locator("#locate").click()
    expect(page.locator(".trip-origin")).to_contain_text("设备位置")
    result = check_shortest(page, {"lat": DEVICE["latitude"], "lon": DEVICE["longitude"]})
    with page.expect_download() as export:
        page.get_by_role("button", name="下载行程").click()
    content = export.value.path().read_text(encoding="utf-8-sig")
    for i, name in enumerate(result, 1):
        assert f"{i}. {name}" in content and FUZHOU[name]["address"] in content
    stored = page.evaluate("() => JSON.stringify(localStorage)")
    assert all(str(n) not in stored + content for n in DEVICE.values())
    page.reload()
    page.locator("#trip-nav").click()
    expect(names).to_have_text(result)
    expect(page.locator(".trip-origin")).to_contain_text("从首站")

    for width in (320, 390, 550, 790, 1280):
        page.set_viewport_size({"width": width, "height": 844})
        assert page.locator("#trip").evaluate("el => el.scrollWidth <= el.clientWidth"), width
    page.set_viewport_size({"width": 390, "height": 844})
    page.locator(".trip-remove").last.click()
    expect(names).to_have_count(7)
    page.get_by_role("button", name="武汉", exact=True).click()
    page.locator("#trip-nav").click()
    expect(names).to_have_count(0)
    expect(page.locator("#trip-add")).not_to_contain_text("无名炸炸")
    page.locator("#trip-add").select_option(index=1)
    expect(names).to_have_count(1)
    page.locator("#locate").click()
    expect(page.locator(".trip-origin")).to_contain_text("改从首站")
    page.get_by_role("button", name="福州", exact=True).click()
    page.locator("#trip-nav").click()
    expect(names).to_have_text(result[:-1])
    page.get_by_role("button", name="清空行程").click()
    page.locator(".trip-clear").get_by_role("button", name="取消").click()
    expect(names).to_have_count(7)
    page.get_by_role("button", name="清空行程").click()
    page.get_by_role("button", name="确认清空").click()
    expect(names).to_have_count(0)
    assert page.evaluate("k => localStorage.getItem(k)", STORAGE + "fuzhou") is None
    assert page.evaluate("k => localStorage.getItem(k)", STORAGE + "wuhan")


def verify_recovery(page):
    page.goto(URL + "/?city=fuzhou")
    stale = ["invalid", key("米丝林"), key("米丝林"), key("银河隧道"), key("晨小馆")]
    page.evaluate("([k,ids])=>localStorage.setItem(k,JSON.stringify(ids))", [STORAGE + "fuzhou", stale])
    page.reload()
    page.locator("#trip-nav").click()
    expect(page.locator(".trip-place strong")).to_have_text(["米丝林"])
    page.add_init_script("Storage.prototype.setItem = () => {throw new Error('storage disabled')}")
    page.reload()
    page.locator("#trip-nav").click()
    page.locator("#trip-add").select_option(value=key("裕莲茶楼"))
    expect(page.locator(".trip-caption")).to_contain_text("仅本页有效")
    for city in ("武汉", "福州"):
        page.get_by_role("button", name=city, exact=True).click()
        page.locator("#trip-nav").click()
    expect(page.locator(".trip-place strong")).to_have_text(["米丝林", "裕莲茶楼"])


if __name__ == "__main__":
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(channel="msedge", headless=True, args=["--no-proxy-server"])
        errors = []
        try:
            for verify in (verify_plan, verify_recovery):
                with browser.new_context(locale="zh-CN", geolocation=DEVICE, permissions=["geolocation"],
                                         reduced_motion="reduce", service_workers="block") as context:
                    context.route("**/*", lambda route: route.continue_() if
                                  urlsplit(route.request.url).netloc == urlsplit(URL).netloc else route.abort())
                    page = context.new_page()
                    page.set_default_timeout(6000)
                    page.on("pageerror", lambda error: errors.append(str(error)))
                    verify(page)
                    assert not errors, errors
            print("PASS: trips, favorites, eligibility, 8-stop optimum, origin fallback, "
                  "city isolation, export, responsive layout and storage recovery")
        finally:
            browser.close()
