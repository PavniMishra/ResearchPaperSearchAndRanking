"""Optional real-browser smoke test against a running full-stack workspace.
Install playwright and its Chromium browser first. Set WORKSPACE_URL if needed.
"""
import os
from playwright.sync_api import sync_playwright, expect

def main():
    with sync_playwright() as playwright:
        options = {"executable_path": os.environ["CHROMIUM_PATH"]} if os.getenv("CHROMIUM_PATH") else {}
        browser = playwright.chromium.launch(**options)
        page = browser.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(os.getenv("WORKSPACE_URL", "http://127.0.0.1:8000"))
        expect(page.get_by_text("Reading list connected")).to_be_visible(timeout=20000)
        expect(page.get_by_role("heading", name="Search results", exact=False)).to_be_visible()
        page.get_by_role("button", name="Save paper").first.click()
        expect(page.get_by_role("button", name="Reading list (1)")).to_be_visible()
        page.reload()
        expect(page.get_by_role("button", name="Reading list (1)")).to_be_visible(timeout=20000)
        page.get_by_role("button", name="Reading list (1)").click()
        expect(page.get_by_role("heading", name="Saved publications (1)")).to_be_visible()
        with page.expect_download() as info:
            page.get_by_role("button", name="Export all BibTeX").click()
        assert info.value.suggested_filename == "reading-list.bib"
        page.get_by_role("button", name="Remove from list").click()
        expect(page.get_by_role("button", name="Reading list (0)")).to_be_visible()
        page.get_by_role("textbox", name="Search publications").fill("computer vision")
        page.get_by_role("button", name="Search", exact=True).click()
        expect(page.get_by_text("Offline snapshot · 838 indexed publications")).to_be_visible()
        assert page.locator("article.paper").count() > 0
        assert not errors, errors
        browser.close()
        print("Browser smoke passed: search, save, reload, export, delete.")

if __name__ == "__main__":
    main()
