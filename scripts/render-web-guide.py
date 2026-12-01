#!/usr/bin/env python3
"""Render the 13-page mobile note set to 1440x1920 PNG (3:4).

Source: build/web-guide-src/mobile.html (served from the repo root on :8931)
Output: docs/web-guide/01-cover.png … 13-start.png

Rendering at 2x and downsampling to 1440×1920 keeps text crisp after
Xiaohongshu downscales the upload to 1080×1440.

Usage:
    python3 -m http.server 8931
    python3 scripts/render-web-guide.py
"""

from __future__ import annotations

import argparse
import time
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
NAMES = [
    "01-cover", "02-map", "03-overview", "04-skills", "05-prices", "06-stones",
    "07-analysis", "08-breakthrough", "09-trends", "10-server-trends",
    "11-detail-settings", "12-mobile", "13-start",
]
CSS_W, CSS_H = 1080, 1440
OUT_W, OUT_H = 1440, 1920


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:8931/build/web-guide-src/mobile.html")
    parser.add_argument("--out", default=str(ROOT / "docs" / "web-guide"))
    args = parser.parse_args()

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(viewport={"width": CSS_W, "height": CSS_H},
                                  device_scale_factor=2, locale="zh-CN")
        page = ctx.new_page()
        page.goto(args.url, wait_until="networkidle")
        page.evaluate("document.fonts.ready")
        time.sleep(0.8)

        sections = page.locator(".page")
        if sections.count() != len(NAMES):
            raise SystemExit(f"expected {len(NAMES)} pages, found {sections.count()}")

        for i, name in enumerate(NAMES):
            png = out / f"{name}.png"
            sections.nth(i).screenshot(path=str(png))
            im = Image.open(png)
            im.resize((OUT_W, OUT_H), Image.LANCZOS).save(png, optimize=True)
            print("page", png.relative_to(ROOT), im.size, "->", (OUT_W, OUT_H))

        browser.close()


if __name__ == "__main__":
    main()
