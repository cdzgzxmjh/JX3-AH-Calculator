#!/usr/bin/env python3
"""Capture light-theme screenshots of the Web app for the mobile note set.

Usage:
    cd JX3-AH-Calculator
    python3 -m http.server 8932 --directory _site
    python3 scripts/capture-web-guide.py

Requires Playwright + Chromium and Pillow (both used by the render scripts).
Captures are cropped to the content column (sidebar removed) at 2x.
"""

from __future__ import annotations

import argparse
import time
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "build" / "web-guide-src" / "assets"

# content column at 1600px viewport: x 252..1592, header excluded
CROP = (252, 64, 1592, 1220)
VIEW = {"width": 1600, "height": 1220}

PAGES = [
    ("overview", "/overview", "总览"),
    ("skills", "/skills/shennong", "生活技艺"),
    ("prices", "/prices", "行情"),
    ("stones", "/stones", "五行石合成"),
    ("analysis", "/analysis", "精力收益分析"),
    ("breakthrough", "/breakthrough?skill=pengren", "突破升级"),
    ("trends", "/trends", "物价走势"),
    ("server-trends", "/server-trends", "区服趋势"),
]


def crop(path: Path, box=CROP) -> None:
    im = Image.open(path)
    im.crop(tuple(v * 2 for v in box)).save(path, optimize=True)


def settle(page, timeout=2.5) -> None:
    page.wait_for_load_state("networkidle")
    page.evaluate("document.fonts.ready")
    time.sleep(timeout)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", default="http://127.0.0.1:8932")
    args = parser.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)

    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(
            viewport=VIEW, device_scale_factor=2, locale="zh-CN"
        )
        page = ctx.new_page()
        page.goto(args.base + "/#/overview", wait_until="networkidle")
        settle(page, 4)
        if not page.evaluate("() => document.documentElement.classList.contains('light')"):
            page.click('[data-action="toggle-theme"]')
            time.sleep(1)
            page.reload(wait_until="networkidle")
            settle(page, 4)

        for name, path, title in PAGES:
            page.goto(args.base + "/#" + path, wait_until="networkidle")
            page.wait_for_function(
                "t => { const h = document.querySelector('h1'); return h && h.innerText.includes(t); }",
                arg=title, timeout=25000,
            )
            settle(page, 2.5)
            shot = OUT / f"{name}.png"
            page.screenshot(path=str(shot))
            crop(shot)
            print("saved", shot.relative_to(ROOT), "·", title)

        # recipe detail drawer
        page.goto(args.base + "/#/skills/shennong", wait_until="networkidle")
        settle(page, 2.5)
        page.locator("tr[data-recipe-id]").first.click()
        time.sleep(1.5)
        drawer = page.locator("#drawer")
        shot = OUT / "drawer.png"
        drawer.screenshot(path=str(shot))
        box = drawer.bounding_box()
        print("drawer box", box, "->", Image.open(shot).size)

        # settings modal
        page.keyboard.press("Escape")
        time.sleep(0.8)
        page.click('[data-action="open-settings"]')
        time.sleep(1.5)
        modal = page.locator(".modal-card")
        shot = OUT / "settings.png"
        modal.screenshot(path=str(shot))
        im = Image.open(shot)
        im.crop((0, 0, im.width, 1800)).save(shot, optimize=True)
        print("settings", Image.open(shot).size)

        # mobile
        mctx = browser.new_context(
            viewport={"width": 390, "height": 800},
            device_scale_factor=3,
            is_mobile=True,
            has_touch=True,
            locale="zh-CN",
        )
        mp = mctx.new_page()
        mp.goto(args.base + "/#/overview", wait_until="load")
        time.sleep(5)
        if not mp.evaluate("() => document.documentElement.classList.contains('light')"):
            mp.evaluate("() => document.querySelectorAll('[data-action=toggle-theme]').forEach(b => b.click())")
            time.sleep(2)
        for path, name in [("/overview", "mobile"), ("/prices", "mobile-prices")]:
            mp.goto(args.base + "/#" + path, wait_until="load")
            time.sleep(4)
            shot = OUT / f"{name}.png"
            mp.screenshot(path=str(shot))
            print(name, Image.open(shot).size)

        browser.close()


if __name__ == "__main__":
    main()
