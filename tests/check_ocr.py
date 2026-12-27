"""Optional Windows desktop smoke test of a local, explicitly fictional caption sample."""
import argparse
import importlib.util
from pathlib import Path
import sys
import threading
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]

def check(sample):
    spec=importlib.util.spec_from_file_location("local_map",ROOT/"server.py")
    server=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(server)
    server.Handler.log_request=lambda *args: None
    with server.LocalServer(0) as httpd,sync_playwright() as pw:
        task=threading.Thread(target=httpd.serve_forever,args=(0.05,),daemon=True)
        task.start()
        browser=pw.chromium.launch(channel="msedge",args=["--no-proxy-server"])
        errors=[]
        try:
            page=browser.new_page(viewport={"width":1366,"height":920},locale="zh-CN")
            page.route("**/*",lambda r:r.continue_() if r.request.url.startswith((httpd.origin+"/","blob:")) else r.abort())
            page.on("pageerror",lambda e:errors.append(str(e)))
            page.goto(httpd.origin)
            q=page.locator
            q("#evidence-tab").click()
            q("#frame-panel summary").click()
            q("#frame-file").set_input_files(sample)
            q("#frame-step").select_option("2")
            q("#frame-read").click()
            expect(q("#frame-status")).to_contain_text("保留 5 条",timeout=35000)
            cues=q("#frame-text").input_value().splitlines()
            words=["云角小馆","牛肉面","不推荐","初夏甜铺","蛋糕"]
            for i,word in enumerate(words):
                assert cues[i].startswith(f"00:00:{2*i:02d} ") and word in cues[i], cues
            q("#ev-example").click()
            before=q("#ev-text").input_value()
            q("#frame-send").click()
            expect(q("#frame-status")).to_contain_text("虚构样片")
            expect(q("#ev-text")).to_have_value(before)
            q("#frame-practice").click()
            expect(q("#ev-status")).to_contain_text("虚构")
            expect(q("#ev-saved")).to_be_empty()
            expect(q("#ev-rows .ev-confirm").first).to_be_disabled()
            assert not errors,errors
            print("PASS: five timestamped Windows OCR samples, fictional practice isolated",cues)
        finally:
            browser.close()
            httpd.shutdown()
            task.join()

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("sample",type=Path)
    check(p.parse_args().sample.resolve(strict=True))
