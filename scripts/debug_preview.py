"""Visit one page, dump console + page errors with full detail."""
import sys
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:5811/docs/components/resizable/"

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page()

    console = []
    page.on("console", lambda m: console.append((m.type, m.text)))
    page.on("pageerror", lambda e: console.append(("PAGE", f"{e.name}: {e.message}\n{e.stack}")))

    page.goto(URL, wait_until="load", timeout=30000)
    page.wait_for_timeout(2000)

    print("=== console / errors ===")
    for t, txt in console:
        print(f"[{t}] {txt[:1500]}")

    # Take screenshot
    page.screenshot(path="/tmp/debug.png", full_page=True)
    print("\n=== preview container HTML ===")
    try:
        el = page.locator(".relative.rounded-\\[var\\(--radius-lg\\)\\]").first
        print(el.inner_html()[:2000])
    except Exception as e:
        print(f"locator failed: {e}")

    browser.close()
