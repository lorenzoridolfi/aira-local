"""Walk every /docs/components/<id> page, capture console + page errors."""
import json
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright, Error as PlaywrightError

HERE = Path(__file__).resolve().parent
COMP_IDS_FILE = HERE / "comp_ids.txt"
import os
BASE_URL = os.environ.get("DS_PREVIEW_URL", "http://localhost:5811")
OUTPUT_FILE = HERE / "preview_errors.json"
SCREENSHOT_DIR = HERE / "preview_shots"


def main(only: list[str] | None = None, screenshots: bool = False) -> int:
    if screenshots:
        SCREENSHOT_DIR.mkdir(exist_ok=True)
    ids = COMP_IDS_FILE.read_text().splitlines()
    if only:
        ids = [i for i in ids if i in only]

    results: dict[str, dict] = {}

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context()
        page = context.new_page()

        for comp in ids:
            url = f"{BASE_URL}/docs/components/{comp}"
            console_errs: list[str] = []
            page_errs: list[str] = []

            def on_console(msg, errs=console_errs):
                if msg.type in ("error", "warning"):
                    errs.append(f"[{msg.type}] {msg.text}")

            def on_pageerror(err, errs=page_errs):
                try:
                    errs.append(f"{err.name}: {err.message}\nstack:\n{err.stack}")
                except Exception:
                    errs.append(str(err))

            page.on("console", on_console)
            page.on("pageerror", on_pageerror)

            try:
                page.goto(url, wait_until="load", timeout=30000)
                # Wait extra for hydration of client:load islands
                page.wait_for_timeout(1500)
                if screenshots:
                    try:
                        page.screenshot(path=str(SCREENSHOT_DIR / f"{comp}.png"), full_page=True)
                    except Exception as e:
                        page_errs.append(f"screenshot failed: {e}")
            except PlaywrightError as e:
                page_errs.append(f"nav failed: {e}")

            page.remove_listener("console", on_console)
            page.remove_listener("pageerror", on_pageerror)

            # filter out non-actionable noise
            filtered_console = [
                e for e in console_errs
                if not any(skip in e for skip in [
                    "Failed to load resource",
                    "DevTools",
                    "react-devtools",
                    "[HMR]",
                    # recharts ResponsiveContainer occasionally measures 0 on the
                    # first render. Subsequent renders are correct — visual noise.
                    "should be greater than 0",
                ])
            ]
            results[comp] = {
                "console_errors": filtered_console,
                "page_errors": page_errs,
                "ok": not filtered_console and not page_errs,
            }
            status = "OK" if results[comp]["ok"] else f"BROKEN ({len(filtered_console)}c {len(page_errs)}p)"
            print(f"{comp.ljust(28)} {status}", flush=True)

        browser.close()

    OUTPUT_FILE.write_text(json.dumps(results, indent=2, ensure_ascii=False))
    broken = {k: v for k, v in results.items() if not v["ok"]}
    print(f"\n=== {len(broken)}/{len(results)} broken ===")
    for k in sorted(broken):
        print(f"\n--- {k} ---")
        for e in broken[k]["page_errors"]:
            print(f"  PAGE: {e[:1500]}")
        for e in broken[k]["console_errors"][:5]:
            print(f"  CON:  {e[:800]}")
    return 0 if not broken else 1


if __name__ == "__main__":
    args = sys.argv[1:]
    only = None
    screenshots = False
    if "--shots" in args:
        screenshots = True
        args.remove("--shots")
    if args:
        only = args
    sys.exit(main(only=only, screenshots=screenshots))
