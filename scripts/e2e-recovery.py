#!/usr/bin/env python3
"""
Browser checks for losing the connection, restoring versions and deleting data.

Needs the same local servers as e2e-verify.py, whose helpers it reuses:
  1. A device that was away during a restore must not bring the discarded text back
  2. Offline edits still merge after reconnecting, without a restore in between
  3. "Synced" turns into "Saving" when the server does not confirm an edit
  4. Editing content moves the document's updated time
  5. Permanent deletion disconnects open editors and erases the room content
  6. Deleting an account erases owned files but keeps messages in shared files
"""

import importlib.util
import re
import sys
import time
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("e2e", Path(__file__).with_name("e2e-verify.py"))
e2e = importlib.util.module_from_spec(spec)
spec.loader.exec_module(e2e)

# Own accounts, so this can run at the same time as e2e-verify.py
e2e.ALICE_USER, e2e.BOB_USER = f"rec_alice_{e2e.RUN_ID}", f"rec_bob_{e2e.RUN_ID}"
e2e.ALICE_EMAIL, e2e.BOB_EMAIL = f"{e2e.ALICE_USER}@example.com", f"{e2e.BOB_USER}@example.com"

PROSE = ".doc-prose-surface"
MSG_ACK = 3


def type_line(page, text):
    page.locator(PROSE).click()
    page.keyboard.press("ControlOrMeta+ArrowDown")
    page.keyboard.press("End")
    page.keyboard.press("Enter")
    page.keyboard.type(text)


def token_of(email, password):
    status, body = e2e.api_request("POST", "/api/auth/login", body={"emailOrUsername": email, "password": password})
    assert status == 200, f"login failed: {status} {body}"
    return body["token"]


def main() -> int:
    with sync_playwright() as p:
        browser = p.chromium.launch()
        alice_ctx, bob_ctx = browser.new_context(), browser.new_context()
        alice, bob = alice_ctx.new_page(), bob_ctx.new_page()

        # Lets the test hide the server's confirmations from Alice, like a connection that died silently
        hide_acks = {"on": False}

        def relay(ws):
            server = ws.connect_to_server()
            ws.on_message(lambda m: server.send(m))
            server.on_message(
                lambda m: None
                if hide_acks["on"] and isinstance(m, bytes) and m[:1] == bytes([MSG_ACK])
                else ws.send(m)
            )

        alice.route_web_socket(re.compile(r"/ws/rooms/"), relay)

        e2e.register_via_ui(alice, e2e.ALICE_EMAIL, e2e.ALICE_USER, e2e.ALICE_NAME, e2e.ALICE_PASS)
        e2e.register_via_ui(bob, e2e.BOB_EMAIL, e2e.BOB_USER, e2e.BOB_NAME, e2e.BOB_PASS)
        alice_token = token_of(e2e.ALICE_EMAIL, e2e.ALICE_PASS)
        bob_token = token_of(e2e.BOB_EMAIL, e2e.BOB_PASS)

        doc_id = e2e.create_doc_from_dashboard(alice, "doc", "Recovery")
        e2e.invite_collaborator(alice, e2e.BOB_USER, "editor")
        bob.goto(f"{e2e.BASE_URL}/doc/{doc_id}", wait_until="networkidle")
        e2e.wait_for_synced(bob)

        e2e.log_step("1. Restore while one device is away")
        type_line(alice, "KEEP_ME")
        expect(bob.locator(PROSE)).to_contain_text("KEEP_ME")
        status, snap = e2e.api_request("POST", f"/api/documents/{doc_id}/snapshots", alice_token, {"label": "Good version"})
        assert status == 201, snap
        type_line(alice, "DISCARD_ME")
        expect(bob.locator(PROSE)).to_contain_text("DISCARD_ME")
        bob_ctx.set_offline(True)
        expect(bob.get_by_text("Offline — saved locally")).to_be_visible()
        status, body = e2e.api_request(
            "POST", f"/api/documents/{doc_id}/snapshots/{snap['snapshot']['id']}/restore", alice_token
        )
        assert status == 200, body
        expect(alice.locator(PROSE)).not_to_contain_text("DISCARD_ME")
        bob_ctx.set_offline(False)
        expect(bob.locator(PROSE)).not_to_contain_text("DISCARD_ME", timeout=15000)
        expect(bob.get_by_text("while you were away", exact=False).first).to_be_visible()
        e2e.wait_for_synced(bob)
        type_line(bob, "AFTER_RESTORE")
        expect(alice.locator(PROSE)).to_contain_text("AFTER_RESTORE")
        for page in (alice, bob):
            page.reload(wait_until="networkidle")
            e2e.wait_for_synced(page)
            expect(page.locator(PROSE)).to_contain_text("KEEP_ME")
            expect(page.locator(PROSE)).to_contain_text("AFTER_RESTORE")
            expect(page.locator(PROSE)).not_to_contain_text("DISCARD_ME")
        e2e.log_ok("Discarded text stayed discarded on both devices, also after reload")

        e2e.log_step("2. Offline edits still merge")
        bob_ctx.set_offline(True)
        expect(bob.get_by_text("Offline — saved locally")).to_be_visible()
        type_line(bob, "BOB_OFFLINE")
        type_line(alice, "ALICE_ONLINE")
        bob_ctx.set_offline(False)
        for page in (alice, bob):
            expect(page.locator(PROSE)).to_contain_text("BOB_OFFLINE", timeout=15000)
            expect(page.locator(PROSE)).to_contain_text("ALICE_ONLINE", timeout=15000)
        e2e.wait_for_synced(bob)
        e2e.log_ok("Both sides kept both edits")

        e2e.log_step("3. Unconfirmed edits show Saving")
        e2e.wait_for_synced(alice)
        hide_acks["on"] = True
        type_line(alice, "UNCONFIRMED")
        expect(alice.get_by_text("Saving", exact=True)).to_be_visible(timeout=3000)
        hide_acks["on"] = False
        alice.reload(wait_until="networkidle")
        e2e.wait_for_synced(alice)
        expect(alice.locator(PROSE)).to_contain_text("UNCONFIRMED")
        e2e.log_ok("Label left Synced until the server confirmed again")

        e2e.log_step("4. Editing moves the updated time")
        def updated_at():
            return e2e.api_request("GET", f"/api/documents/{doc_id}", alice_token)[1]["document"]["updatedAt"]
        before = updated_at()
        type_line(alice, "TOUCH")
        e2e.wait_for_synced(alice)
        alice.goto(f"{e2e.BASE_URL}/", wait_until="networkidle")
        time.sleep(1)
        assert updated_at() > before, "updatedAt did not change after typing"
        e2e.log_ok("updatedAt changed after typing")

        e2e.log_step("5. Permanent deletion")
        gone_id = e2e.create_doc_from_dashboard(alice, "doc", "To delete")
        type_line(alice, "SECRET")
        e2e.wait_for_synced(alice)
        status, body = e2e.api_request("DELETE", f"/api/documents/{gone_id}?permanent=true", alice_token)
        assert status == 200, body
        expect(alice.get_by_text("File deleted", exact=True).first).to_be_visible()
        expect(alice).to_have_url(re.compile(r"/$"))
        names = alice.evaluate("async () => (await indexedDB.databases()).map(d => d.name)")
        assert f"collabstudio-room-{gone_id}" not in names, names
        e2e.log_ok("Open editor was disconnected and its local copy removed")

        e2e.log_step("6. Delete account")
        status, body = e2e.api_request("POST", f"/api/documents/{doc_id}/chat", bob_token, {"content": "Hello from Bob"})
        assert status in (200, 201), body
        bob_doc = e2e.create_doc_from_dashboard(bob, "doc", "Owned by Bob")
        status, _ = e2e.api_request("DELETE", "/api/auth/me", bob_token, {"username": e2e.BOB_USER, "password": "wrong-one"})
        assert status == 400, status
        bob.goto(f"{e2e.BASE_URL}/account", wait_until="networkidle")
        bob.get_by_role("button", name="Delete my account").click()
        dialog = bob.get_by_role("dialog")
        confirm = dialog.get_by_role("button", name="Delete my account")
        expect(confirm).to_be_disabled()
        dialog.get_by_label("Type your username to confirm").fill(e2e.BOB_USER)
        dialog.get_by_label("Password").fill(e2e.BOB_PASS)
        if len(sys.argv) > 1:
            bob.screenshot(path=sys.argv[1])
        confirm.click()
        expect(bob).to_have_url(re.compile(r"/auth"), timeout=10000)
        status, _ = e2e.api_request("GET", "/api/auth/me", bob_token)
        assert status == 401, status
        status, _ = e2e.api_request("POST", "/api/auth/login", body={"emailOrUsername": e2e.BOB_EMAIL, "password": e2e.BOB_PASS})
        assert status in (400, 401), status
        _, chat = e2e.api_request("GET", f"/api/documents/{doc_id}/chat", alice_token)
        text = str(chat)
        assert "Hello from Bob" in text and "Deleted user" in text and e2e.BOB_EMAIL not in text, text
        _, found = e2e.api_request("GET", f"/api/users/search?q={e2e.BOB_USER}", alice_token)
        assert found["users"] == [], found
        _, docs = e2e.api_request("GET", f"/api/documents/{bob_doc}", alice_token)
        assert "error" in docs, docs
        e2e.log_ok("Account erased, shared conversation kept as 'Deleted user'")
        browser.close()
    print("\nAll recovery checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
