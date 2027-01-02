#!/usr/bin/env python3
"""
Browser checks for files attached to a document. Needs the same local servers as e2e-verify.py.
"""

import hashlib
import http.client
import importlib.util
import os
import re
import sys
import tempfile
import urllib.parse
import zipfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("e2e", Path(__file__).with_name("e2e-verify.py"))
e2e = importlib.util.module_from_spec(spec)
spec.loader.exec_module(e2e)

e2e.ALICE_USER, e2e.BOB_USER = f"file_alice_{e2e.RUN_ID}", f"file_bob_{e2e.RUN_ID}"
e2e.ALICE_EMAIL, e2e.BOB_EMAIL = f"{e2e.ALICE_USER}@example.com", f"{e2e.BOB_USER}@example.com"
MB = 1024 * 1024
BIG_NAME = "Bài tập lớn (bản 2).pdf"


def raw(method, path, token="", body=None, chunked=False):
    """Plain HTTP request. Returns status, headers and body bytes."""
    url = urllib.parse.urlparse(e2e.API_URL)
    conn = http.client.HTTPConnection(url.hostname, url.port, timeout=60)
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    if chunked:  # no Content-Length, so only the real byte count can stop it
        body = iter([body[i : i + MB] for i in range(0, len(body), MB)])
    try:
        conn.request(method, path, body=body, headers=headers, encode_chunked=chunked)
    except (BrokenPipeError, ConnectionResetError):
        pass  # the server may answer before reading everything
    res = conn.getresponse()
    return res.status, dict(res.getheaders()), res.read()


def token_of(email, password):
    return e2e.api_request("POST", "/api/auth/login", body={"emailOrUsername": email, "password": password})[1]["token"]


def write_docx(path):
    """Smallest Word file with a heading, bold text and a table."""
    w = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
    def para(text, ppr="", rpr=""):
        return f"<w:p>{ppr}<w:r>{rpr}<w:t>{text}</w:t></w:r></w:p>"
    body = (
        para("Kế hoạch nhóm", '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>')
        + para("Chữ đậm", rpr="<w:rPr><w:b/></w:rPr>")
        + f"<w:tbl><w:tr><w:tc>{para('Ô một')}</w:tc><w:tc>{para('Ô hai')}</w:tc></w:tr></w:tbl>"
    )
    rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    pkg = "http://schemas.openxmlformats.org/package/2006"
    types = "application/vnd.openxmlformats-officedocument.wordprocessingml"
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("[Content_Types].xml", f'<Types xmlns="{pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="{types}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="{types}.styles+xml"/></Types>')
        z.writestr("_rels/.rels", f'<Relationships xmlns="{pkg}/relationships"><Relationship Id="r1" Type="{rel}/officeDocument" Target="word/document.xml"/></Relationships>')
        z.writestr("word/_rels/document.xml.rels", f'<Relationships xmlns="{pkg}/relationships"><Relationship Id="r1" Type="{rel}/styles" Target="styles.xml"/></Relationships>')
        z.writestr("word/styles.xml", f'<w:styles {w}><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>')
        z.writestr("word/document.xml", f"<w:document {w}><w:body>{body}</w:body></w:document>")


def check_import(browser, tmp, page):
    """Import button on the dashboard."""
    e2e.log_step("6. Import from the dashboard")
    docx, pdf, md = tmp / "Kế hoạch.docx", tmp / "Đề bài.pdf", tmp / "Ghi chú.md"
    write_docx(docx)
    pdf.write_bytes(b"%PDF-1.4 test")
    md.write_text("# Ghi chú\n\n- Việc một", encoding="utf-8")
    chooser = page.get_by_label("Choose files to import")

    page.goto(f"{e2e.BASE_URL}/", wait_until="networkidle")
    chooser.set_input_files(str(docx))
    expect(page).to_have_url(re.compile(r"/doc/"), timeout=15000)
    e2e.wait_for_synced(page)
    prose = page.locator(".doc-prose-surface")
    expect(prose.locator("h1")).to_have_text("Kế hoạch nhóm")
    expect(prose.locator("strong")).to_have_text("Chữ đậm")
    expect(prose.locator("table td, table th")).to_have_text(["Ô một", "Ô hai"])
    page.get_by_role("button", name="Files", exact=True).click()
    expect(page.get_by_role("link", name=f"Download {docx.name}")).to_be_visible()
    page.reload(wait_until="networkidle")
    expect(prose.locator("h1")).to_have_text("Kế hoạch nhóm")
    e2e.log_ok("Word file became editable text and the original is attached")

    page.goto(f"{e2e.BASE_URL}/", wait_until="networkidle")
    chooser.set_input_files(str(pdf))
    expect(page.get_by_role("link", name=f"Download {pdf.name}")).to_be_visible(timeout=15000)
    page.goto(f"{e2e.BASE_URL}/", wait_until="networkidle")
    chooser.set_input_files([str(md), str(pdf)])
    expect(page.get_by_text("Imported 2 of 2 files")).to_be_visible(timeout=15000)
    expect(page.get_by_text("Ghi chú").first).to_be_visible()
    e2e.log_ok("Other formats are attached, and several files import at once")

    guest = browser.new_context().new_page()
    guest.goto(f"{e2e.BASE_URL}/auth", wait_until="networkidle")
    guest.get_by_role("button", name="Continue as guest").click()
    expect(guest).to_have_url(re.compile(r"/$"), timeout=10000)
    guest.get_by_label("Choose files to import").set_input_files(str(pdf))
    expect(guest.get_by_text("Guests can import", exact=False)).to_be_visible()
    guest.get_by_label("Choose files to import").set_input_files(str(docx))
    expect(guest.locator(".doc-prose-surface h1")).to_have_text("Kế hoạch nhóm", timeout=15000)
    e2e.log_ok("Guests can import text formats only")


def main() -> int:
    tmp = Path(tempfile.mkdtemp(prefix="collabstudio-files-"))
    big = tmp / BIG_NAME
    big.write_bytes(os.urandom(25 * MB))  # exactly the limit
    too_big = tmp / "too-big.zip"
    too_big.write_bytes(bytes(25 * MB + 1))
    digest = hashlib.sha256(big.read_bytes()).hexdigest()

    with sync_playwright() as p:
        browser = p.chromium.launch()
        alice = browser.new_context().new_page()
        bob = browser.new_context().new_page()
        e2e.register_via_ui(alice, e2e.ALICE_EMAIL, e2e.ALICE_USER, e2e.ALICE_NAME, e2e.ALICE_PASS)
        e2e.register_via_ui(bob, e2e.BOB_EMAIL, e2e.BOB_USER, e2e.BOB_NAME, e2e.BOB_PASS)
        alice_token = token_of(e2e.ALICE_EMAIL, e2e.ALICE_PASS)
        bob_token = token_of(e2e.BOB_EMAIL, e2e.BOB_PASS)

        doc_id = e2e.create_doc_from_dashboard(alice, "doc", "Files")
        files_path = f"/api/documents/{doc_id}/files"
        status, _, _ = raw("GET", files_path, bob_token)
        assert status == 404, status
        e2e.invite_collaborator(alice, e2e.BOB_USER, "viewer")
        bob.goto(f"{e2e.BASE_URL}/doc/{doc_id}", wait_until="networkidle")
        for page in (alice, bob):
            page.get_by_role("button", name="Files", exact=True).click()
            expect(page.get_by_text("No files yet")).to_be_visible()
        expect(bob.get_by_role("button", name="Upload files")).to_have_count(0)

        e2e.log_step("1. Upload 25 MB and download it on the other account")
        alice.get_by_label("Choose files to upload").set_input_files(str(big))
        expect(alice.get_by_role("link", name=f"Download {BIG_NAME}")).to_be_visible(timeout=60000)
        link = bob.get_by_role("link", name=f"Download {BIG_NAME}")
        expect(link).to_be_visible(timeout=10000)
        with bob.expect_download(timeout=60000) as info:
            link.click()
        saved = tmp / "downloaded"
        info.value.save_as(saved)
        assert info.value.suggested_filename == BIG_NAME, info.value.suggested_filename
        assert hashlib.sha256(saved.read_bytes()).hexdigest() == digest, "content changed"
        if len(sys.argv) > 1:
            alice.screenshot(path=sys.argv[1])
        e2e.log_ok("Same bytes and same Vietnamese file name on the viewer's side")

        e2e.log_step("2. Larger files are rejected")
        alice.get_by_label("Choose files to upload").set_input_files(str(too_big))
        expect(alice.get_by_text("is too large", exact=False).first).to_be_visible()
        status, _, _ = raw("POST", f"{files_path}?name=x.bin", alice_token, bytes(25 * MB + 1), chunked=True)
        assert status == 413, status
        status, _, _ = raw("POST", f"{files_path}?name=x.bin", alice_token, b"")
        assert status == 400, status
        e2e.log_ok("Rejected in the browser and by the server, also without Content-Length")

        e2e.log_step("3. Permissions")
        assert raw("POST", f"{files_path}?name=x.txt", bob_token, b"hi")[0] == 403
        file_id = e2e.api_request("GET", files_path, alice_token)[1]["files"][0]["id"]
        assert raw("DELETE", f"{files_path}/{file_id}", bob_token)[0] == 403
        assert raw("GET", f"{files_path}/{file_id}")[0] == 404
        _, guest = e2e.api_request("POST", "/api/auth/guest", body={})
        _, guest_doc = e2e.api_request("POST", "/api/documents", guest["token"], {"title": "G", "type": "doc"})
        guest_path = f"/api/documents/{guest_doc['document']['id']}/files"
        assert raw("POST", f"{guest_path}?name=x.txt", guest["token"], b"hi")[0] == 403
        assert raw("GET", f"{guest_path}/{file_id}", guest["token"])[0] == 404, "file readable through another document"
        _, shared = e2e.api_request(
            "PATCH", f"/api/documents/{doc_id}/share-link", alice_token, {"shareMode": "viewer", "password": "open-sesame"}
        )
        share = shared["document"]["shareToken"]
        assert raw("GET", f"{files_path}?shareToken={share}")[0] == 404, "locked link listed files"
        assert raw("GET", f"{files_path}/{file_id}?shareToken={share}")[0] == 404, "locked link served a file"
        e2e.log_ok("Viewers, guests, strangers and locked links are all refused")

        e2e.log_step("4. Uploaded pages cannot run on this site")
        name = urllib.parse.quote('../a"b\r\n.html')
        status, _, body = raw("POST", f"{files_path}?name={name}", alice_token, b"<script>alert(1)</script>")
        assert status == 201, body
        html_id = e2e.api_request("GET", files_path, alice_token)[1]["files"][0]["id"]
        status, headers, _ = raw("GET", f"{files_path}/{html_id}", alice_token)
        headers = {k.lower(): v for k, v in headers.items()}
        assert headers["content-disposition"].startswith("attachment;"), headers
        assert headers["content-type"] == "application/octet-stream", headers
        assert headers["x-content-type-options"] == "nosniff", headers
        e2e.log_ok("Served only as a download")

        e2e.log_step("5. Delete")
        alice.get_by_role("button", name=f"Delete {BIG_NAME}").click()
        alice.get_by_role("button", name="Delete for everyone").click()
        expect(bob.get_by_role("link", name=f"Download {BIG_NAME}")).to_have_count(0, timeout=10000)
        assert raw("GET", f"{files_path}/{file_id}", alice_token)[0] == 404
        status, _ = e2e.api_request("DELETE", f"/api/documents/{doc_id}?permanent=true", alice_token)
        assert status == 200, status
        assert raw("GET", f"{files_path}/{html_id}", alice_token)[0] == 404
        e2e.log_ok("Removed for everyone, also together with the document")
        check_import(browser, tmp, bob)
        browser.close()
    print("\nAll file checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
