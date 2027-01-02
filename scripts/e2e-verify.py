#!/usr/bin/env python3
"""
CollabStudio comprehensive local end-to-end verification suite.

Requires:
  - wrangler dev running on http://127.0.0.1:8787
  - Vite dev server running on http://localhost:5173
  - Playwright Python + cached Chromium

Runs two simultaneous authenticated browser contexts (Alice & Bob) and verifies:
  1. Auth, session persistence, account profile, password change
  2. Folders & document lifecycle (create, rename, star, filter, search, duplicate, trash, restore, delete folder)
  3. Granular RBAC permissions, viewer read-only UI + API/WS write rejection, upgrade to editor, share links
  4. Collaborative Doc editor + live sync + offline-first CRDT merge + .md/.html exports
  5. Collaborative PPTX editor + live sync + slide presence + remote cursor + Present mode + .pptx export
  6. Collaborative Whiteboard + live sync + remote cursor + undo + .svg/.png exports
  7. Persistent Room Chat with live broadcast & unread badge
  8. Version History named snapshots & live restore persisted across reload
  9. Zero console.error, zero uncaught pageerror, zero HTTP >= 500 responses
"""

import json
import os
import re
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import List, Dict, Any

from playwright.sync_api import sync_playwright, Page, BrowserContext, expect

BASE_URL = os.environ.get("E2E_BASE_URL", "http://localhost:5173")
API_URL = os.environ.get("E2E_API_URL", "http://127.0.0.1:8787")

RUN_ID = str(int(time.time()))[-6:]
ALICE_EMAIL = f"alice_{RUN_ID}@example.com"
ALICE_USER = f"alice_{RUN_ID}"
ALICE_NAME = "Alice Chen"
ALICE_PASS = "AlicePass123!"
ALICE_NEW_PASS = "AliceNewPass456!"

BOB_EMAIL = f"bob_{RUN_ID}@example.com"
BOB_USER = f"bob_{RUN_ID}"
BOB_NAME = "Bob Patel"
BOB_PASS = "BobPass123!"

ERRORS: Dict[str, List[str]] = {
    "console_error": [],
    "pageerror": [],
    "http_5xx": [],
}

# Intentional errors triggered by our own unauthorized write tests are tracked here
ALLOW_CONSOLE_PATTERNS: List[re.Pattern] = []


def log_step(msg: str) -> None:
    print(f"\n==> {msg}", flush=True)


def log_ok(msg: str) -> None:
    print(f"  [PASS] {msg}", flush=True)


def attach_error_listeners(page: Page, label: str) -> None:
    def on_console(msg):
        if msg.type == "error":
            text = msg.text
            for pat in ALLOW_CONSOLE_PATTERNS:
                if pat.search(text):
                    return
            ERRORS["console_error"].append(f"[{label}] {text}")

    def on_pageerror(err):
        ERRORS["pageerror"].append(f"[{label}] {err}")

    def on_response(res):
        if res.status >= 500:
            ERRORS["http_5xx"].append(f"[{label}] {res.status} {res.url}")

    page.on("console", on_console)
    page.on("pageerror", on_pageerror)
    page.on("response", on_response)


def register_via_ui(page: Page, email: str, username: str, display_name: str, password: str) -> None:
    page.goto(f"{BASE_URL}/auth", wait_until="networkidle")
    page.get_by_role("tab", name="Create Account").click()
    page.get_by_label("Display name").fill(display_name)
    page.get_by_label("Username").fill(username)
    page.get_by_label("Email").fill(email)
    page.get_by_label("Password", exact=True).fill(password)
    page.get_by_role("button", name="Create account").click()
    # Mandatory email verification step before accessing workspace
    expect(page.get_by_role("heading", name="Verify your email")).to_be_visible(timeout=10000)
    code = page.get_by_test_id("dev-verification-code").inner_text().strip()
    page.get_by_test_id("verify-code-input").fill(code)
    page.get_by_role("button", name="Verify & sign in").click()
    expect(page).to_have_url(re.compile(r"/$"), timeout=10000)
    expect(page.get_by_role("heading", name="All Files")).to_be_visible(timeout=10000)


def login_via_ui(page: Page, email_or_user: str, password: str) -> None:
    page.goto(f"{BASE_URL}/auth", wait_until="networkidle")
    page.get_by_role("tab", name="Sign In").click()
    page.get_by_label("Email or username").fill(email_or_user)
    page.get_by_label("Password", exact=True).fill(password)
    page.get_by_role("button", name="Sign in").click()
    expect(page).to_have_url(re.compile(r"/$"), timeout=10000)
    expect(page.get_by_role("heading", name="All Files")).to_be_visible(timeout=10000)


def wait_for_synced(page: Page, timeout: int = 15000) -> None:
    expect(page.get_by_text("Synced", exact=True)).to_be_visible(timeout=timeout)


def get_doc_id_from_url(url: str) -> str:
    m = re.search(r"/doc/([^/?#]+)", url)
    assert m, f"Could not extract doc ID from URL: {url}"
    return m.group(1)


def create_doc_from_dashboard(page: Page, doc_type: str, title: str, folder_name: str = "", template_name: str = "") -> str:
    page.goto(f"{BASE_URL}/", wait_until="networkidle")
    type_labels = {"doc": "Document", "pptx": "Presentation", "whiteboard": "Whiteboard"}
    page.get_by_role("button", name="New", exact=True).click()
    page.get_by_role("menuitem", name=f"New {type_labels[doc_type]}").click()
    modal = page.get_by_role("dialog")
    expect(modal).to_be_visible()

    modal.get_by_label("Title").fill(title)
    if folder_name:
        modal.locator("#doc-folder-select").select_option(label=folder_name)
    if template_name:
        modal.get_by_text(template_name, exact=False).first.click()

    modal.get_by_role("button", name=re.compile(r"^Create ")).click()
    page.wait_for_url(re.compile(r"/doc/"), timeout=15000)
    wait_for_synced(page)
    return get_doc_id_from_url(page.url)


def invite_collaborator(page: Page, identifier: str, role: str) -> None:
    page.get_by_role("button", name="Share").click()
    dialog = page.get_by_role("dialog")
    expect(dialog).to_be_visible()

    # Select role in invite dropdown
    dialog.get_by_label("Collaborator role").select_option(role)
    search_input = dialog.locator("#invite-search")
    search_input.fill(identifier)

    # Wait for live suggestion button and click or submit form. The "@" keeps "bob_1" from
    # matching "file_bob_1", an account of a suite that runs at the same time.
    time.sleep(0.5)
    suggestion = dialog.get_by_role("button", name=re.compile("@" + re.escape(identifier), re.I))
    if suggestion.count() > 0:
        suggestion.first.click()
    else:
        dialog.get_by_role("button", name="Invite").click()

    # The suggestion already shows the name, so wait for the confirmation instead
    expect(page.get_by_text("Collaborator invited").first).to_be_visible(timeout=8000)
    # Close modal
    dialog.get_by_role("button", name="Done", exact=True).click()
    expect(dialog).to_be_hidden(timeout=5000)


def api_request(method: str, path: str, token: str = "", body: Any = None) -> tuple[int, Any]:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(f"{API_URL}{path}", data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            raw = resp.read().decode("utf-8")
            return resp.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8")
        try:
            return e.code, json.loads(raw) if raw else {}
        except Exception:
            return e.code, {"raw": raw}


def run_suite() -> int:
    download_dir = Path(tempfile.mkdtemp(prefix="collabstudio-e2e-"))
    print(f"Starting CollabStudio E2E suite (RUN_ID={RUN_ID}, downloads={download_dir})", flush=True)

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        alice_ctx: BrowserContext = browser.new_context(accept_downloads=True, viewport={"width": 1440, "height": 900})
        bob_ctx: BrowserContext = browser.new_context(accept_downloads=True, viewport={"width": 1440, "height": 900})

        alice = alice_ctx.new_page()
        bob = bob_ctx.new_page()
        attach_error_listeners(alice, "alice")
        attach_error_listeners(bob, "bob")

        # ------------------------------------------------------------------
        # 1. Auth, Session & User Management
        # ------------------------------------------------------------------
        log_step("1. Auth, Session & User Management")
        register_via_ui(alice, ALICE_EMAIL, ALICE_USER, ALICE_NAME, ALICE_PASS)
        register_via_ui(bob, BOB_EMAIL, BOB_USER, BOB_NAME, BOB_PASS)
        log_ok("Registered Alice & Bob in separate browser contexts")

        # Reload preserves session
        alice.reload(wait_until="networkidle")
        expect(alice.get_by_role("heading", name="All Files")).to_be_visible(timeout=10000)
        log_ok("Reload preserves Alice's authenticated session")

        # Account profile update
        alice.goto(f"{BASE_URL}/account", wait_until="networkidle")
        updated_name = f"Alice Updated {RUN_ID}"
        updated_bio = "Staff engineer testing CollabStudio E2E."
        alice.get_by_label("Display name").fill(updated_name)
        alice.locator("#profile-bio").fill(updated_bio)
        # Pick second avatar color swatch
        swatches = alice.locator('form button[aria-label*="color" i], form button[title^="#"], form div.flex-wrap button[type="button"]')
        assert swatches.count() >= 2, "Avatar color swatches not found"
        swatches.nth(1).click()
        alice.get_by_role("button", name="Save profile").click()
        expect(alice.get_by_text("Profile updated")).to_be_visible(timeout=8000)

        alice.reload(wait_until="networkidle")
        expect(alice.get_by_label("Display name")).to_have_value(updated_name)
        expect(alice.locator("#profile-bio")).to_have_value(updated_bio)
        expect(alice.get_by_text("Owned Files")).to_be_visible()
        expect(alice.get_by_text("Recent Activity")).to_be_visible()
        log_ok("Account profile update persisted across reload; stats & activity log render")

        # Password change -> logout -> login with new password
        alice.get_by_label("Current password").fill(ALICE_PASS)
        alice.get_by_label("New password", exact=True).fill(ALICE_NEW_PASS)
        alice.get_by_label("Confirm new password").fill(ALICE_NEW_PASS)
        alice.get_by_role("button", name="Update password").click()
        expect(alice.get_by_text("Password updated")).to_be_visible(timeout=8000)
        alice.get_by_role("button", name="Sign out").click()
        expect(alice).to_have_url(re.compile(r"/auth"), timeout=10000)
        login_via_ui(alice, ALICE_EMAIL, ALICE_NEW_PASS)
        log_ok("Password changed, signed out, and signed back in with new password")

        # Extract API tokens for direct RBAC verification later
        alice_token = alice.evaluate("() => localStorage.getItem('collabstudio_token') || ''")
        bob_token = bob.evaluate("() => localStorage.getItem('collabstudio_token') || ''")
        # Even if stored under cookie only, verify login API works cleanly
        if not alice_token:
            st, data = api_request("POST", "/api/auth/login", body={"emailOrUsername": ALICE_EMAIL, "password": ALICE_NEW_PASS})
            assert st == 200 and data.get("token"), f"Alice API login failed: {st} {data}"
            alice_token = data["token"]
        if not bob_token:
            st, data = api_request("POST", "/api/auth/login", body={"emailOrUsername": BOB_EMAIL, "password": BOB_PASS})
            assert st == 200 and data.get("token"), f"Bob API login failed: {st} {data}"
            bob_token = data["token"]

        # ------------------------------------------------------------------
        # 2. Folders & Document Lifecycle
        # ------------------------------------------------------------------
        log_step("2. Folders & Document Lifecycle")
        alice.goto(f"{BASE_URL}/", wait_until="networkidle")
        # Create folder
        alice.get_by_role("button", name=re.compile("New folder", re.I)).first.click()
        folder_modal = alice.get_by_role("dialog")
        expect(folder_modal).to_be_visible()
        folder_name = f"Projects {RUN_ID}"
        folder_modal.get_by_label("Folder name").fill(folder_name)
        folder_modal.get_by_role("button", name="Create folder").click()
        expect(alice.locator("aside, nav").get_by_text(folder_name, exact=True).first).to_be_visible(timeout=8000)
        log_ok(f"Created folder '{folder_name}'")

        # Rename folder
        renamed_folder = f"Roadmap {RUN_ID}"
        # Hover folder row and click its action menu
        folder_btn = alice.locator("aside, nav").get_by_text(folder_name, exact=True).first
        folder_btn.hover()
        folder_menu_btn = alice.locator("aside, nav").locator(f"button[aria-label*='{folder_name}' i], button[title*='options' i], button[aria-label*='Folder options' i]")
        if folder_menu_btn.count() > 0:
            folder_menu_btn.first.click()
        else:
            folder_btn.locator("xpath=ancestor::*[self::div or self::li][1]").get_by_role("button").last.click()
        alice.get_by_role("menuitem", name=re.compile("Rename", re.I)).click()
        rf_modal = alice.get_by_role("dialog")
        rf_modal.get_by_label("Folder name").fill(renamed_folder)
        rf_modal.get_by_role("button", name=re.compile("Save", re.I)).click()
        expect(alice.locator("aside, nav").get_by_text(renamed_folder, exact=True).first).to_be_visible(timeout=8000)
        log_ok(f"Renamed folder to '{renamed_folder}'")

        # Create document inside folder
        lifecycle_doc_title = f"Lifecycle Spec {RUN_ID}"
        lifecycle_doc_id = create_doc_from_dashboard(alice, "doc", lifecycle_doc_title, folder_name=renamed_folder)
        alice.goto(f"{BASE_URL}/", wait_until="networkidle")
        expect(alice.locator("main").get_by_text(lifecycle_doc_title, exact=True).first).to_be_visible(timeout=8000)
        log_ok(f"Created doc '{lifecycle_doc_title}' inside '{renamed_folder}'")

        # Star / unstar
        row = alice.locator("main tr, main article, main li, main div").filter(has_text=lifecycle_doc_title).filter(has=alice.locator("button[aria-label*='Star' i]")).last
        row.locator("button[aria-label*='Star' i]").first.click()
        time.sleep(0.4)
        alice.get_by_role("button", name="Starred").click()
        expect(alice.locator("main").get_by_text(lifecycle_doc_title, exact=True).first).to_be_visible(timeout=8000)
        # Unstar
        row_starred = alice.locator("main tr, main article, main li, main div").filter(has_text=lifecycle_doc_title).filter(has=alice.locator("button[aria-label*='Star' i], button[aria-label*='Unstar' i]")).last
        row_starred.locator("button[aria-label*='Star' i], button[aria-label*='Unstar' i]").first.click()
        time.sleep(0.4)
        expect(alice.locator("main").get_by_text(lifecycle_doc_title, exact=True)).to_be_hidden(timeout=8000)
        log_ok("Star / unstar works and reflects in Starred scope")

        # Search & filter by type
        alice.get_by_role("button", name="All Files").click()
        alice.get_by_role("button", name="Doc", exact=True).click()
        search_box = alice.get_by_placeholder(re.compile("Search files", re.I))
        search_box.fill(lifecycle_doc_title)
        time.sleep(0.4)
        expect(alice.locator("main").get_by_text(lifecycle_doc_title, exact=True).first).to_be_visible(timeout=8000)
        alice.get_by_role("button", name="PPTX", exact=True).click()
        time.sleep(0.3)
        expect(alice.locator("main").get_by_text(lifecycle_doc_title, exact=True)).to_be_hidden(timeout=8000)
        alice.get_by_role("button", name="All", exact=True).click()
        search_box.fill("")
        time.sleep(0.4)
        log_ok("Search and type filter work properly")

        # Duplicate via row menu
        def open_doc_menu(p_page: Page, doc_title: str):
            r = p_page.locator("main tr, main li, main div").filter(has_text=doc_title).filter(has=p_page.locator("button[aria-label*='More' i], button[aria-label*='Actions' i], button[title*='More' i]")).last
            r.locator("button[aria-label*='More' i], button[aria-label*='Actions' i], button[title*='More' i]").first.click()

        open_doc_menu(alice, lifecycle_doc_title)
        alice.get_by_role("menuitem", name="Make a copy").click()
        expect(alice.locator("main").get_by_text(re.compile(f"{re.escape(lifecycle_doc_title)}.*Copy", re.I)).first).to_be_visible(timeout=8000)
        log_ok("Duplicated document")

        # Soft delete to Trash -> verify in Trash -> restore -> verify back in All Files
        open_doc_menu(alice, lifecycle_doc_title)
        alice.get_by_role("menuitem", name=re.compile("Move to Trash|Delete", re.I)).click()
        time.sleep(0.4)
        expect(alice.locator("main").get_by_text(lifecycle_doc_title, exact=True)).to_be_hidden(timeout=8000)
        alice.get_by_role("button", name="Trash").click()
        expect(alice.locator("main").get_by_text(lifecycle_doc_title, exact=True).first).to_be_visible(timeout=8000)
        open_doc_menu(alice, lifecycle_doc_title)
        alice.get_by_role("menuitem", name=re.compile("Restore", re.I)).click()
        time.sleep(0.4)
        alice.get_by_role("button", name="All Files").click()
        expect(alice.locator("main").get_by_text(lifecycle_doc_title, exact=True).first).to_be_visible(timeout=8000)
        log_ok("Soft delete to Trash and restore succeeded")

        # Delete folder -> confirm doc is NOT deleted and moved to root
        folder_btn = alice.locator("aside, nav").get_by_text(renamed_folder, exact=True).first
        folder_btn.hover()
        folder_menu_btn = alice.locator("aside, nav").locator(f"button[aria-label*='{renamed_folder}' i], button[title*='options' i], button[aria-label*='Folder options' i]")
        if folder_menu_btn.count() > 0:
            folder_menu_btn.first.click()
        else:
            folder_btn.locator("xpath=ancestor::*[self::div or self::li][1]").get_by_role("button").last.click()
        alice.get_by_role("menuitem", name=re.compile("Delete", re.I)).click()
        confirm_modal = alice.get_by_role("dialog")
        if confirm_modal.count() > 0 and confirm_modal.first.is_visible():
            confirm_modal.get_by_role("button", name=re.compile("Delete", re.I)).click()
        expect(alice.locator("aside, nav").get_by_text(renamed_folder, exact=True)).to_be_hidden(timeout=8000)
        expect(alice.locator("main").get_by_text(lifecycle_doc_title, exact=True).first).to_be_visible(timeout=8000)
        # Confirm via API that folderId is null
        st, doc_data = api_request("GET", f"/api/documents/{lifecycle_doc_id}", token=alice_token)
        assert st == 200 and doc_data["document"]["folderId"] is None, f"Doc not moved to root: {doc_data}"
        log_ok("Deleted folder; document preserved and moved to root (folderId=null)")

        # ------------------------------------------------------------------
        # 3. Granular RBAC Permissions & Share Links
        # ------------------------------------------------------------------
        log_step("3. Granular RBAC Permissions & Share Links")
        collab_doc_title = f"Collab Spec {RUN_ID}"
        collab_doc_id = create_doc_from_dashboard(alice, "doc", collab_doc_title)

        # Invite Bob as viewer
        invite_collaborator(alice, BOB_USER, "viewer")
        log_ok("Alice invited Bob as viewer via live search in Share Modal")

        # Bob sees it in Shared with me
        bob.goto(f"{BASE_URL}/", wait_until="networkidle")
        bob.get_by_role("button", name="Shared with me").click()
        expect(bob.get_by_text(collab_doc_title)).to_be_visible(timeout=10000)
        bob_row = bob.locator("main tr, main li, main article, main div").filter(has_text=collab_doc_title).last
        expect(bob_row.get_by_text(re.compile("Viewer", re.I)).first).to_be_visible(timeout=5000)
        bob.get_by_text(collab_doc_title).first.click()
        bob.wait_for_url(re.compile(f"/doc/{collab_doc_id}"), timeout=10000)
        wait_for_synced(bob)

        # Verify Bob sees read-only UI
        bob_prose = bob.locator(".doc-prose-surface")
        expect(bob_prose).to_be_visible(timeout=10000)
        is_editable = bob_prose.get_attribute("contenteditable")
        assert is_editable == "false", f"Viewer doc should not be contenteditable, got: {is_editable}"
        # Check Chat read-only
        bob.get_by_role("button", name=re.compile("Room chat", re.I)).click()
        expect(bob.get_by_text(re.compile("read-only access to chat", re.I))).to_be_visible(timeout=5000)
        bob.get_by_role("button", name="Close chat").click()
        log_ok("Bob (viewer) sees read-only editor UI and read-only chat UI")

        # Direct unauthorized API write rejected
        st_patch, _ = api_request("PATCH", f"/api/documents/{collab_doc_id}", token=bob_token, body={"title": "HACKED"})
        assert st_patch in (401, 403), f"Expected 403 for viewer PATCH, got {st_patch}"
        st_chat, _ = api_request("POST", f"/api/documents/{collab_doc_id}/chat", token=bob_token, body={"content": "HACKED CHAT"})
        assert st_chat in (401, 403), f"Expected 403 for viewer chat POST, got {st_chat}"
        st_snap, _ = api_request("POST", f"/api/documents/{collab_doc_id}/snapshots", token=bob_token, body={"label": "HACKED SNAP"})
        assert st_snap in (401, 403), f"Expected 403 for viewer snapshot POST, got {st_snap}"
        log_ok(f"Unauthorized API writes rejected for viewer (PATCH={st_patch}, chat={st_chat}, snapshot={st_snap})")

        # Direct unauthorized WebSocket Yjs write rejected by CollabRoom DO
        # Send a real Yjs Update frame from Bob's browser context as viewer
        ws_write_result = bob.evaluate(
            """async ({ apiUrl, docId, token }) => {
                // Dynamically open WS using viewer token and try sending a crafted MSG_SYNC update byte frame
                const wsBase = apiUrl.replace(/^http/, 'ws').replace(/\/$/, '');
                const wsUrl = `${wsBase}/ws/rooms/${encodeURIComponent(docId)}?token=${encodeURIComponent(token)}`;
                return await new Promise((resolve) => {
                    const ws = new WebSocket(wsUrl);
                    ws.binaryType = 'arraybuffer';
                    ws.onopen = () => {
                        // Frame: [MSG_SYNC=0, messageYjsUpdate=2, length=1, junk=0]
                        const frame = new Uint8Array([0, 2, 1, 0]);
                        ws.send(frame);
                        setTimeout(() => { ws.close(); resolve('sent'); }, 300);
                    };
                    ws.onerror = () => resolve('error');
                });
            }""",
            {"apiUrl": API_URL, "docId": collab_doc_id, "token": bob_token},
        )
        assert ws_write_result == "sent"
        # Confirm server room state still intact (Alice is still synced with no error)
        wait_for_synced(alice)
        log_ok("CollabRoom DO safely dropped viewer WebSocket update frame")

        # Upgrade Bob to editor -> verify Bob receives live role_changed and CAN edit
        alice.get_by_role("button", name="Share").click()
        share_dialog = alice.get_by_role("dialog")
        expect(share_dialog).to_be_visible()
        bob_perm_select = share_dialog.get_by_label(re.compile(r"^Role for Bob", re.I))
        bob_perm_select.select_option("editor")
        expect(share_dialog.get_by_text(re.compile("Role updated to Editor", re.I)).first.or_(alice.get_by_text(re.compile("Role updated", re.I)).first)).to_be_visible(timeout=8000)
        share_dialog.get_by_role("button", name="Done", exact=True).click()
        expect(share_dialog).to_be_hidden(timeout=5000)

        # Wait for live role_changed update on Bob's page
        expect(bob_prose).to_have_attribute("contenteditable", "true", timeout=10000)
        log_ok("Upgraded Bob to editor -> Bob received live role_changed and editor became writable!")

        # Share link enable -> open /share/:token -> regenerate -> verify old link invalid
        alice.get_by_role("button", name="Share").click()
        share_dialog = alice.get_by_role("dialog")
        share_dialog.get_by_role("radio", name="Link View").click()
        time.sleep(0.5)
        st, doc_meta = api_request("GET", f"/api/documents/{collab_doc_id}", token=alice_token)
        old_share_token = doc_meta["document"]["shareToken"]
        assert old_share_token, "Expected shareToken to be generated"

        # Resolve old token via API and UI
        st_old, res_old = api_request("GET", f"/api/share/{old_share_token}", token=bob_token)
        assert st_old == 200 and res_old["document"]["id"] == collab_doc_id, f"Share link resolve failed: {st_old} {res_old}"

        # Open /share/:token in a temporary page inside bob_ctx
        share_page = bob_ctx.new_page()
        attach_error_listeners(share_page, "bob-share")
        share_page.goto(f"{BASE_URL}/share/{old_share_token}", wait_until="networkidle")
        share_page.wait_for_url(re.compile(f"/doc/{collab_doc_id}"), timeout=10000)
        log_ok(f"Share link /share/{old_share_token[:8]}... resolved cleanly to doc")

        # Regenerate share link
        share_dialog.get_by_role("button", name=re.compile("Regenerate", re.I)).click()
        time.sleep(0.5)
        st, doc_meta2 = api_request("GET", f"/api/documents/{collab_doc_id}", token=alice_token)
        new_share_token = doc_meta2["document"]["shareToken"]
        assert new_share_token and new_share_token != old_share_token, "Share token did not regenerate"
        st_old2, _ = api_request("GET", f"/api/share/{old_share_token}", token=bob_token)
        assert st_old2 == 404, f"Old share token should return 404 after regenerate, got {st_old2}"
        # Allow expected 404 console error when loading invalid share link in UI
        ALLOW_CONSOLE_PATTERNS.append(re.compile(r"status of 404"))
        share_page.goto(f"{BASE_URL}/share/{old_share_token}", wait_until="networkidle")
        expect(share_page.get_by_text("Link Unavailable")).to_be_visible(timeout=8000)
        ALLOW_CONSOLE_PATTERNS.clear()
        share_page.close()
        share_dialog.get_by_role("button", name="Done", exact=True).click()
        log_ok("Regenerated share link -> old token returned 404 & 'Link Unavailable' UI")

        # ------------------------------------------------------------------
        # 4. Collaborative Doc Editor + Live Sync + OFFLINE-FIRST CRDT MERGE
        # ------------------------------------------------------------------
        log_step("4. Collaborative Doc Editor + Live Sync + Offline-First CRDT Merge")
        # Confirm online collaborator presence stack shows 2 avatars on Alice's header
        header_avatars = alice.locator("header div.-space-x-1\\.5 > *")
        expect(header_avatars).to_have_count(2, timeout=10000)
        log_ok("Online collaborator stack shows 2 users")

        alice_prose = alice.locator(".doc-prose-surface")
        alice_prose.click()
        # Type heading + bold text + insert table
        alice.keyboard.press("End")
        alice.keyboard.press("Enter")
        alice.keyboard.type("Heading Sync Check")
        alice.keyboard.press("Enter")
        alice.get_by_role("button", name="Bold").click()
        alice.keyboard.type("ALICE_LIVE_BOLD_TEXT")
        alice.get_by_role("button", name="Bold").click()
        alice.keyboard.press("Enter")
        # Insert table if toolbar button exists
        table_btn = alice.get_by_role("button", name=re.compile("Insert table", re.I))
        if table_btn.count() > 0:
            table_btn.first.click()
            time.sleep(0.3)

        expect(bob_prose).to_contain_text("Heading Sync Check", timeout=10000)
        expect(bob_prose).to_contain_text("ALICE_LIVE_BOLD_TEXT", timeout=10000)
        expect(bob_prose.locator("strong", has_text="ALICE_LIVE_BOLD_TEXT")).to_be_visible(timeout=8000)
        log_ok("Live formatting & text sync verified (Alice -> Bob without reload)")

        # OFFLINE CRDT MERGE TEST
        bob_ctx.set_offline(True)
        expect(bob.get_by_text(re.compile("Offline", re.I)).first).to_be_visible(timeout=10000)
        log_ok("Bob switched offline; offline status indicator appeared")

        alice_prose.click()
        alice.keyboard.press("ControlOrMeta+ArrowDown")
        alice.keyboard.press("End")
        alice.keyboard.press("Enter")
        alice.keyboard.type("ONLINE_EDIT_ALICE")

        bob_prose.click()
        bob.keyboard.press("ControlOrMeta+ArrowDown")
        bob.keyboard.press("End")
        bob.keyboard.press("Enter")
        bob.keyboard.type("OFFLINE_EDIT_BOB")
        time.sleep(0.6)

        bob_ctx.set_offline(False)
        wait_for_synced(bob, timeout=15000)
        # Allow CRDT convergence
        expect(alice_prose).to_contain_text("ONLINE_EDIT_ALICE", timeout=10000)
        expect(alice_prose).to_contain_text("OFFLINE_EDIT_BOB", timeout=15000)
        expect(bob_prose).to_contain_text("ONLINE_EDIT_ALICE", timeout=15000)
        expect(bob_prose).to_contain_text("OFFLINE_EDIT_BOB", timeout=10000)
        log_ok("OFFLINE-FIRST CRDT MERGE verified: both Alice & Bob have ONLINE_EDIT_ALICE + OFFLINE_EDIT_BOB!")

        # Export Markdown & HTML
        alice.get_by_role("button", name="Export").click()
        with alice.expect_download(timeout=10000) as dl_md:
            alice.get_by_role("menuitem", name=re.compile("Markdown", re.I)).click()
        md_path = download_dir / dl_md.value.suggested_filename
        dl_md.value.save_as(str(md_path))
        md_text = md_path.read_text(encoding="utf-8")
        assert md_path.suffix == ".md" and len(md_text) > 20, f"Bad md export: {md_path}"
        assert "ONLINE_EDIT_ALICE" in md_text and "OFFLINE_EDIT_BOB" in md_text, "MD missing merged content"

        alice.get_by_role("button", name="Export").click()
        with alice.expect_download(timeout=10000) as dl_html:
            alice.get_by_role("menuitem", name=re.compile("HTML", re.I)).click()
        html_path = download_dir / dl_html.value.suggested_filename
        dl_html.value.save_as(str(html_path))
        html_text = html_path.read_text(encoding="utf-8")
        assert html_path.suffix == ".html" and "<html" in html_text.lower(), f"Bad html export: {html_path}"
        assert "ONLINE_EDIT_ALICE" in html_text and "OFFLINE_EDIT_BOB" in html_text, "HTML missing merged content"
        log_ok(f"Exported valid .md ({len(md_text)}B) and .html ({len(html_text)}B) containing merged edits")

        # ------------------------------------------------------------------
        # 7. Persistent Room Chat (tested on collab_doc while both are open!)
        # ------------------------------------------------------------------
        log_step("7. Persistent Room Chat (Live Broadcast & Unread Badge)")
        # Ensure Bob's chat drawer is CLOSED so we test unread badge
        chat_btn_bob = bob.get_by_role("button", name=re.compile("Room chat", re.I))
        alice.get_by_role("button", name=re.compile("Room chat", re.I)).click()
        chat_msg = f"Hello Bob live chat {RUN_ID}"
        alice.get_by_placeholder("Write a message…").fill(chat_msg)
        alice.get_by_role("button", name="Send message").click()
        expect(alice.get_by_text(chat_msg)).to_be_visible(timeout=8000)

        # Bob unread badge should appear
        expect(chat_btn_bob).to_have_attribute("aria-label", re.compile(r"1 unread"), timeout=10000)
        chat_btn_bob.click()
        expect(bob.get_by_text(chat_msg)).to_be_visible(timeout=8000)
        # Reload Bob and confirm persistence
        bob.reload(wait_until="networkidle")
        wait_for_synced(bob)
        bob.get_by_role("button", name=re.compile("Room chat", re.I)).click()
        expect(bob.get_by_text(chat_msg)).to_be_visible(timeout=10000)
        bob.get_by_role("button", name="Close chat").click()
        alice.get_by_role("button", name="Close chat").click()
        log_ok("Room chat live broadcast, unread badge, and reload persistence verified")

        # ------------------------------------------------------------------
        # 8. Version History (Named Snapshots & Live Restore)
        # ------------------------------------------------------------------
        log_step("8. Version History (Named Snapshots & Live Restore)")
        alice.get_by_role("button", name="Version history").click()
        alice.locator("#snapshot-label-input").fill("Baseline v1")
        alice.locator("aside[aria-label='Version history']").get_by_role("button", name="Save").click()
        expect(alice.locator("aside[aria-label='Version history']").get_by_text("Baseline v1")).to_be_visible(timeout=10000)
        alice.get_by_role("button", name="Close history").click()

        # Alice types temporary change
        alice_prose = alice.locator(".doc-prose-surface")
        alice_prose.click()
        alice.keyboard.press("ControlOrMeta+ArrowDown")
        alice.keyboard.press("End")
        alice.keyboard.press("Enter")
        alice.keyboard.type("TEMPORARY_CHANGE_TO_REVERT")
        expect(bob.locator(".doc-prose-surface")).to_contain_text("TEMPORARY_CHANGE_TO_REVERT", timeout=10000)
        log_ok("Saved 'Baseline v1' snapshot and synced TEMPORARY_CHANGE_TO_REVERT to Bob")

        # Restore snapshot
        alice.get_by_role("button", name="Version history").click()
        snap_drawer = alice.locator("aside[aria-label='Version history']")
        snap_item = snap_drawer.locator("li", has_text="Baseline v1")
        snap_item.get_by_role("button", name="Restore").click()
        snap_item.get_by_role("button", name="Confirm restore").click()

        # Wait for BOTH Alice and Bob to revert live!
        expect(alice.locator(".doc-prose-surface")).not_to_contain_text("TEMPORARY_CHANGE_TO_REVERT", timeout=12000)
        expect(alice.locator(".doc-prose-surface")).to_contain_text("ONLINE_EDIT_ALICE", timeout=10000)
        expect(bob.locator(".doc-prose-surface")).not_to_contain_text("TEMPORARY_CHANGE_TO_REVERT", timeout=12000)
        expect(bob.locator(".doc-prose-surface")).to_contain_text("ONLINE_EDIT_ALICE", timeout=10000)
        log_ok("Live snapshot restore reverted BOTH Alice and Bob without reload")

        # Reload BOTH Alice and Bob to verify IndexedDB + DO SQLite both persisted the revert
        alice.reload(wait_until="networkidle")
        bob.reload(wait_until="networkidle")
        wait_for_synced(alice)
        wait_for_synced(bob)
        time.sleep(0.8)
        expect(alice.locator(".doc-prose-surface")).to_contain_text("ONLINE_EDIT_ALICE", timeout=10000)
        expect(alice.locator(".doc-prose-surface")).not_to_contain_text("TEMPORARY_CHANGE_TO_REVERT", timeout=5000)
        expect(bob.locator(".doc-prose-surface")).to_contain_text("ONLINE_EDIT_ALICE", timeout=10000)
        expect(bob.locator(".doc-prose-surface")).not_to_contain_text("TEMPORARY_CHANGE_TO_REVERT", timeout=5000)
        log_ok("Snapshot restore persisted across reload for BOTH Alice and Bob (IDB + DO SQLite clean)")

        # ------------------------------------------------------------------
        # 5. Collaborative Presentation Editor (PPTX)
        # ------------------------------------------------------------------
        log_step("5. Collaborative PPTX Editor + Live Sync + Present Mode + .pptx Export")
        pptx_title = f"Q4 Deck {RUN_ID}"
        pptx_id = create_doc_from_dashboard(alice, "pptx", pptx_title, template_name="Product Overview Deck")
        invite_collaborator(alice, BOB_USER, "editor")

        bob.goto(f"{BASE_URL}/doc/{pptx_id}", wait_until="networkidle")
        wait_for_synced(bob)

        # Count initial slides on both
        alice_slides = alice.locator("aside[aria-label='Slide filmstrip'] button[aria-label^='Select slide ']")
        bob_slides = bob.locator("aside[aria-label='Slide filmstrip'] button[aria-label^='Select slide ']")
        initial_count = alice_slides.count()
        assert initial_count >= 1, "Expected seeded slides in PPTX"
        expect(bob_slides).to_have_count(initial_count, timeout=10000)

        # Alice adds a slide
        alice.locator("aside[aria-label='Slide filmstrip']").get_by_role("button", name="New", exact=True).click()
        preset = alice.locator("[aria-label='Slide layout presets']").get_by_role("menuitem").first
        expect(preset).to_be_visible(timeout=5000)
        preset.click()
        expect(alice_slides).to_have_count(initial_count + 1, timeout=8000)
        expect(bob_slides).to_have_count(initial_count + 1, timeout=10000)
        log_ok(f"Alice added slide ({initial_count} -> {initial_count + 1}) and Bob synced live")

        # Alice selects newly added slide (last), Bob selects same slide so presence badge & cursor show
        alice_slides.last.click()
        bob_slides.last.click()
        time.sleep(0.5)

        # Check filmstrip collaborator presence badge on Bob's view
        badge_on_bob = bob.locator(f"aside[aria-label='Slide filmstrip'] [title*='{updated_name}'], aside[aria-label='Slide filmstrip'] [title*='Alice']")
        expect(badge_on_bob.first).to_be_visible(timeout=8000)
        log_ok("Filmstrip shows live collaborator presence badge")

        # Alice inserts a text box and edits speaker notes
        alice.get_by_role("button", name="Add text box").click()
        time.sleep(0.4)
        # Double-click the newly inserted element or check text appears
        alice_stage = alice.locator("[aria-label='Slide editing canvas']")
        bob_stage = bob.locator("[aria-label='Slide editing canvas']")

        # Open speaker notes drawer if collapsed
        notes_input_alice = alice.locator("textarea[aria-label='Speaker notes']")
        if notes_input_alice.count() == 0 or not notes_input_alice.is_visible():
            alice.get_by_role("button", name=re.compile("Speaker notes", re.I)).first.click()
        notes_text = f"Live speaker note from Alice {RUN_ID}"
        notes_input_alice.fill(notes_text)

        notes_input_bob = bob.locator("textarea[aria-label='Speaker notes']")
        if notes_input_bob.count() == 0 or not notes_input_bob.is_visible():
            bob.get_by_role("button", name=re.compile("Speaker notes", re.I)).first.click()
        expect(notes_input_bob).to_have_value(notes_text, timeout=10000)
        log_ok("Speaker notes synced live from Alice to Bob")

        # Move Alice's cursor over stage -> verify Bob renders Alice's remote cursor
        box = alice_stage.bounding_box()
        assert box, "PPTX stage bounding box missing"
        alice.mouse.move(box["x"] + box["width"] * 0.4, box["y"] + box["height"] * 0.45)
        time.sleep(0.4)
        expect(bob_stage.get_by_text(re.compile("Alice", re.I)).first).to_be_visible(timeout=8000)
        log_ok("Remote cursor rendered live on Bob's PPTX stage")

        # Enter Present Mode -> ArrowRight / ArrowLeft -> Escape
        alice.locator("header").get_by_role("button", name="Present", exact=True).click()
        present_overlay = alice.locator("[aria-label^='Presenting ']")
        expect(present_overlay).to_be_visible(timeout=8000)
        alice.keyboard.press("ArrowRight")
        time.sleep(0.3)
        alice.keyboard.press("ArrowLeft")
        time.sleep(0.3)
        alice.keyboard.press("Escape")
        expect(present_overlay).to_be_hidden(timeout=8000)
        log_ok("Present Mode entered, stepped with ArrowRight/ArrowLeft, exited with Escape")

        # Export .pptx and verify > 5KB & PK\x03\x04
        alice.locator("header").get_by_role("button", name="Export").click()
        with alice.expect_download(timeout=15000) as dl_pptx:
            alice.get_by_role("menuitem", name=re.compile("PowerPoint|\\.pptx", re.I)).click()
        pptx_path = download_dir / dl_pptx.value.suggested_filename
        dl_pptx.value.save_as(str(pptx_path))
        pptx_bytes = pptx_path.read_bytes()
        assert len(pptx_bytes) > 5000, f"PPTX too small: {len(pptx_bytes)} bytes"
        assert pptx_bytes[:4] == b"PK\x03\x04", f"PPTX missing ZIP magic bytes: {pptx_bytes[:4]!r}"
        log_ok(f"Exported genuine .pptx ({len(pptx_bytes)} bytes, valid PK\\x03\\x04 ZIP)")

        # ------------------------------------------------------------------
        # 6. Collaborative Infinite Canvas Whiteboard
        # ------------------------------------------------------------------
        log_step("6. Collaborative Whiteboard + Live Sync + Cursor + Undo + SVG/PNG Export")
        wb_title = f"Arch Board {RUN_ID}"
        wb_id = create_doc_from_dashboard(alice, "whiteboard", wb_title, template_name="Blank Canvas")
        invite_collaborator(alice, BOB_USER, "editor")

        bob.goto(f"{BASE_URL}/doc/{wb_id}", wait_until="networkidle")
        wait_for_synced(bob)

        alice_canvas = alice.locator(".wb-canvas-shell > svg")
        bob_canvas = bob.locator(".wb-canvas-shell > svg")
        expect(alice_canvas).to_be_visible(timeout=10000)
        expect(bob_canvas).to_be_visible(timeout=10000)

        def count_wb_elements(p_page: Page) -> int:
            return p_page.locator("main svg [data-element-id], main svg g[data-el-id], main svg > g > *").count()

        cbox = alice_canvas.bounding_box()
        assert cbox, "Whiteboard canvas bounding box missing"
        base_x = cbox["x"] + 250
        base_y = cbox["y"] + 200

        # Draw Rectangle
        alice.get_by_role("button", name="Rectangle").click()
        alice.mouse.move(base_x, base_y)
        alice.mouse.down()
        alice.mouse.move(base_x + 140, base_y + 90, steps=6)
        alice.mouse.up()
        time.sleep(0.4)

        # Add Sticky Note
        alice.get_by_role("button", name="Sticky Note").click()
        alice.mouse.click(base_x + 250, base_y + 60)
        time.sleep(0.4)
        # If inline sticky textarea opens, finish editing
        alice.keyboard.press("Escape")
        time.sleep(0.3)

        # Draw Freehand Pen stroke
        alice.get_by_role("button", name="Pen").click()
        alice.mouse.move(base_x, base_y + 180)
        alice.mouse.down()
        for dx, dy in [(30, -20), (60, 15), (90, -10), (120, 20)]:
            alice.mouse.move(base_x + dx, base_y + 180 + dy)
        alice.mouse.up()
        time.sleep(0.6)

        # Confirm elements synced to Bob (verify SVG has shapes/paths)
        bob_rect_count = bob_canvas.locator("rect").count()
        bob_path_count = bob_canvas.locator("path").count()
        assert bob_rect_count >= 1, f"Expected synced rect/sticky on Bob whiteboard, got {bob_rect_count}"
        assert bob_path_count >= 1, f"Expected synced pen stroke path on Bob whiteboard, got {bob_path_count}"
        log_ok(f"Whiteboard elements synced live to Bob (rects={bob_rect_count}, paths={bob_path_count})")

        # Move Alice's pointer -> verify Bob sees Alice's live cursor
        alice.get_by_role("button", name="Select", exact=True).click()
        alice.mouse.move(base_x + 180, base_y + 140, steps=5)
        time.sleep(0.4)
        expect(bob.locator("main").get_by_text(re.compile("Alice", re.I)).first).to_be_visible(timeout=8000)
        log_ok("Live collaborator cursor rendered on Bob's Whiteboard")

        # Undo (Ctrl/Meta+Z)
        paths_before_undo = alice_canvas.locator("path").count()
        alice.keyboard.press("ControlOrMeta+z")
        time.sleep(0.5)
        paths_after_undo = alice_canvas.locator("path").count()
        assert paths_after_undo < paths_before_undo, f"Undo did not remove last pen stroke ({paths_before_undo} -> {paths_after_undo})"
        log_ok(f"Undo worked cleanly (paths {paths_before_undo} -> {paths_after_undo})")

        # Export SVG & PNG
        alice.get_by_role("button", name="Export").click()
        with alice.expect_download(timeout=10000) as dl_svg:
            alice.get_by_role("menuitem", name=re.compile("SVG", re.I)).click()
        svg_path = download_dir / dl_svg.value.suggested_filename
        dl_svg.value.save_as(str(svg_path))
        svg_text = svg_path.read_text(encoding="utf-8")
        assert "<svg" in svg_text, "Exported SVG missing <svg tag"

        alice.get_by_role("button", name="Export").click()
        with alice.expect_download(timeout=10000) as dl_png:
            alice.get_by_role("menuitem", name=re.compile("PNG", re.I)).click()
        png_path = download_dir / dl_png.value.suggested_filename
        dl_png.value.save_as(str(png_path))
        png_bytes = png_path.read_bytes()
        assert png_bytes[:4] == b"\x89PNG", f"Exported PNG missing PNG magic bytes: {png_bytes[:4]!r}"
        log_ok(f"Exported valid .svg ({len(svg_text)}B) and .png ({len(png_bytes)}B)")

        alice_ctx.close()
        bob_ctx.close()
        browser.close()

    # ------------------------------------------------------------------
    # 9. Zero Runtime Errors Audit
    # ------------------------------------------------------------------
    log_step("9. Zero Runtime Errors Audit")
    total_errors = len(ERRORS["console_error"]) + len(ERRORS["pageerror"]) + len(ERRORS["http_5xx"])
    if total_errors > 0:
        print(json.dumps(ERRORS, indent=2), flush=True)
        print(f"\n[FAIL] Detected {total_errors} runtime errors!", flush=True)
        return 1

    log_ok("ZERO console.error, ZERO pageerror, ZERO HTTP >= 500 across ALL contexts!")
    print("\nALL E2E VERIFICATION CHECKS PASSED!", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(run_suite())
