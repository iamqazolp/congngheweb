#!/usr/bin/env python3
"""
Browser checks for large content and slow connections. Needs the same local servers as e2e-verify.py.
The local server accepts WebSocket messages of any size, so Cloudflare's 1 MiB limit is imitated here.
"""

import importlib.util
import re
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("e2e", Path(__file__).with_name("e2e-verify.py"))
e2e = importlib.util.module_from_spec(spec)
spec.loader.exec_module(e2e)

USER = f"large_{e2e.RUN_ID}"
MIB = 1024 * 1024
PROSE = ".doc-prose-surface"
SLOW_SOCKET = """
const original = Object.getOwnPropertyDescriptor(WebSocket.prototype, 'onmessage');
Object.defineProperty(WebSocket.prototype, 'onmessage', {
  get() { return original.get.call(this); },
  set(handler) { original.set.call(this, (event) => setTimeout(() => handler(event), 1200)); },
});
"""


def limit_messages(page, sizes):
    def relay(ws):
        server = ws.connect_to_server()

        def forward(send):
            def handle(message):
                sizes.append(len(message))
                if len(message) <= MIB:  # Cloudflare refuses larger ones
                    send(message)

            return handle

        ws.on_message(forward(server.send))
        server.on_message(forward(ws.send))

    page.route_web_socket(re.compile(r"/ws/rooms/"), relay)


def main() -> int:
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context()
        page = context.new_page()
        sizes = []
        limit_messages(page, sizes)
        e2e.register_via_ui(page, f"{USER}@example.com", USER, "Large Tester", e2e.ALICE_PASS)
        token = next(c["value"] for c in context.cookies() if "session" in c["name"].lower())

        def create(**fields):
            status, body = e2e.api_request("POST", "/api/documents", token, {"title": "Large", **fields})
            assert status == 201, body
            return body["document"]["id"]

        e2e.log_step("1. Open a document above 1 MiB")
        line = "ế" * 900
        doc_id = create(type="doc", initialMarkdown="\n\n".join([line] * 450 + ["CUỐI CÙNG"]))
        page.goto(f"{e2e.BASE_URL}/doc/{doc_id}")
        expect(page.locator(PROSE).get_by_text("CUỐI CÙNG")).to_be_attached(timeout=20000)
        e2e.wait_for_synced(page)
        assert sum(sizes) > MIB and max(sizes) < MIB, (sum(sizes), max(sizes))
        e2e.log_ok(f"{sum(sizes)} bytes arrived in messages of at most {max(sizes)}")

        e2e.log_step("2. Send an edit above 1 MiB")
        doc_id = create(type="doc")
        page.goto(f"{e2e.BASE_URL}/doc/{doc_id}")
        e2e.wait_for_synced(page)
        sizes.clear()
        page.locator(PROSE).click()
        page.evaluate(
            """(line) => {
              const data = new DataTransfer();
              data.setData('text/plain', Array(450).fill(line).join('\\n') + '\\nDÁN XONG');
              document.querySelector('.doc-prose-surface').dispatchEvent(
                new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
            }""",
            line,
        )
        expect(page.locator(PROSE).get_by_text("DÁN XONG")).to_be_attached(timeout=20000)
        page.wait_for_timeout(1500)
        e2e.wait_for_synced(page)
        assert sum(sizes) > MIB and max(sizes) < MIB, (sum(sizes), max(sizes))
        fresh = browser.new_context(storage_state=context.storage_state()).new_page()
        fresh.goto(f"{e2e.BASE_URL}/doc/{doc_id}")
        expect(fresh.locator(PROSE).get_by_text("DÁN XONG")).to_be_attached(timeout=20000)
        e2e.log_ok("Stored by the server and opened in a browser without a local copy")

        e2e.log_step("3. A slow connection does not add a slide")
        deck_id = create(type="pptx")
        slow_context = browser.new_context(storage_state=context.storage_state())
        slow_context.add_init_script(SLOW_SOCKET)
        slow = slow_context.new_page()
        slow.goto(f"{e2e.BASE_URL}/doc/{deck_id}")
        slides = slow.get_by_role("button", name=re.compile("^Select slide"))
        expect(slides.first).to_be_visible(timeout=15000)
        e2e.wait_for_synced(slow)
        slow.wait_for_timeout(1500)
        expect(slides).to_have_count(1)
        e2e.log_ok("Still one slide")
        browser.close()
    print("\nAll large content checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
