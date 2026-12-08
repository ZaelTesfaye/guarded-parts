"""Builds the requirement mapping (Markdown and Word) from the course requirements and the latest test results.

Status is derived from evidence: a requirement is "Tested" only when automated checks tagged with it passed.
Usage (project root):  python scripts/make-mapping.py
"""
import csv
import json
from pathlib import Path

from docx import Document
from docx.enum.section import WD_ORIENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor

ROOT = Path(__file__).resolve().parent.parent
RESULTS = ROOT / "docs" / "test-results"

# id -> (where it is implemented, limitation that keeps it from being complete, or "")
M = {
    "1.1-1": ("Five job roles in backend/src/policy.ts; hierarchy in docs/access-control.md", ""),
    "1.1-2": ("PERMISSIONS table (policy.ts); deny-by-default Guard (http.ts)", ""),
    "1.1-3": ("Role requests and access review (admin.ts); Users and Role changes screens", ""),
    "1.1-4": ("POST /api/role-requests and decision; workflow in docs/access-control.md", ""),
    "1.1-5": ("roleDecisionError (policy.ts): never own request; privileged needs Auditor", ""),
    "1.1-6": ("RoleRequest table and role.* / access.* audit entries", ""),
    "1.1-7": ("90-day review-due and stale flags, confirm or revoke (admin.ts, Users screen)", ""),
    "1.2-1": ("Registration takes name, username, email, password only; strict schema (auth.ts)", ""),
    "1.2-2": ("Single-use 30-minute email token before sign-in (auth.ts)", "Email goes to a local test mailbox; phone verification is not included"),
    "1.2-3": ("reCAPTCHA v3 verification, fails closed without keys (auth.ts)", "Needs your Google keys; CAPTCHA=off until then. Only rejection of a forged token was tested"),
    "1.2-4": ("Profile, password, devices and sessions on the Account screen", ""),
    "1.2-5": ("WebAuthn fingerprint or face as second factor; authenticator app is the fallback", "Tested with a virtual authenticator, not physical biometric hardware"),
    "1.2-6": ("Emailed link plus authenticator or backup code (password/reset)", ""),
    "1.3-1": ("12+ characters, complexity, common list, Have I Been Pwned, live guidance (policy.ts, ui.tsx)", "If the breach service is unreachable only the local rules apply (a warning is logged)"),
    "1.3-2": ("Argon2id with per-password salt (auth.ts)", ""),
    "1.3-3": ("5 failures lock for 15 minutes; administrator unlock or password reset", ""),
    "1.3-4": ("TLS 1.2/1.3 at the proxy, HTTP redirect, tokens in URL fragments, no password logging", "Certificate comes from a local authority"),
    "1.3-5": ("Change needs current password and fresh code; reset needs email and second factor", ""),
    "1.3-6": ("Database-backed limits in the API (http.ts) and nginx limit_req", ""),
    "1.4-1": ("Opaque random tokens, only SHA-256 hashes stored (http.ts)", ""),
    "1.4-2": ("HttpOnly, Secure, SameSite=Strict cookies; no browser storage", ""),
    "1.4-3": ("10-minute access token; rotating refresh token with reuse detection", ""),
    "1.4-4": ("Server-side revocation on logout, per device, and on password or role change", ""),
    "1.4-5": ("15-minute idle and 8-hour absolute limits; warning in the browser", ""),
    "1.4-6": ("New session at MFA; X-CSRF-Token, Origin check and SameSite cookies", ""),
    "1.5-1": ("Password step only opens a session that can do nothing but MFA", ""),
    "1.5-2": ("TOTP required for every account, each code single-use", ""),
    "1.5-3": ("QR enrolment, 8 one-time backup codes, email-verified MFA reset", ""),
    "2.1-1": ("AuditLog: username, time, IP, action, result (core.ts)", ""),
    "2.1-2": ("auth, access and data categories", ""),
    "2.1-3": ("Logged: file downloads, exports, log verification, admin actions", ""),
    "2.2-1": ("startup, shutdown, configuration-change, service.failure, security.alert (main.ts, http.ts)", ""),
    "2.3-1": ("Detail encrypted with AES-256-GCM", "Time, user, action and IP stay readable for searching"),
    "2.3-2": ("Keyed hash chain, append-only triggers, database role without UPDATE/DELETE", "Someone holding both database superuser and HMAC key could rewrite the chain"),
    "2.3-3": ("logs.read belongs to the Security Auditor only", ""),
    "2.4-1": ("All instances and the worker write one central log table with search and dashboard", "A built-in log store, not a commercial SIEM"),
    "2.4-2": ("365-day retention purge that keeps the chain verifiable (worker.ts)", ""),
    "2.4-3": ("Alerts screen with 14-day trend table", ""),
    "2.5-1": ("Alerts: lockouts, privilege grants, repeated denials, tampering, config change, backup failure", ""),
    "2.5-2": ("Email to Auditor, escalation to Administrators after 30 minutes; docs/incident-response.md", "Delivered to the local test mailbox"),
    "3-1": ("Daily full and hourly incremental pg_basebackup (worker.ts); RPO 1 h, RTO 2 h", "Uploaded datasheets are copied with a manual command, not by the worker"),
    "3-2": ("AES-256-GCM before storage or transfer; database connection over TLS", "The link to the local object store is plain HTTP carrying already-encrypted data"),
    "3-3": ("Live data, local volume, S3 object store with compliance-mode object lock", "The 'offsite' store runs on the same computer"),
    "3-4": ("Only the worker reaches storage; backups.manage is Administrator only", ""),
    "3-5": ("Weekly automatic restore test and scripts/restore.sh", ""),
    "3-6": ("backup.* and restore.* audit entries", ""),
    "3-7": ("Overwrite and delete expired files; media disposal procedure (docs/backup-and-recovery.md)", "Physical destruction is a written procedure"),
    "4.1-1": ("zod strict schemas on every body; stock cannot go negative", ""),
    "4.1-2": ("Prisma parameterised queries only", ""),
    "4.1-3": ("React escaping, CSP, CSV formula guard", ""),
    "4.1-4": ("PNG/JPEG/PDF by content, 2 MB, server-chosen name (stock.ts)", ""),
    "4.2-1": ("Global ErrorFilter returns a reference number only (http.ts)", ""),
    "4.2-2": ("Stack trace to server log and audit entry with the same reference", ""),
    "4.3-1": ("HSTS, CSP, X-Content-Type-Options, X-Frame-Options, Referrer-Policy (deploy/nginx.conf)", ""),
    "4.4-1": ("TLS everywhere to the database and API; encrypted secrets, logs, files, backups", "Other database columns rely on full-disk encryption of the host"),
    "4.4-2": ("docs/data-classification.md with controls per class", ""),
    "4.4-3": ("deploy/mask.sql", ""),
    "4.4-4": ("Retention table; Erase personal data; automatic purges", ""),
    "4.5-1": ("Global Guard on all routes; public list is explicit", ""),
    "4.5-2": ("Rate limits at proxy and API; 100 KB JSON, 2 MB upload", ""),
    "4.5-3": ("Mutual TLS proxy to API and services to database", ""),
    "4.5-4": ("docs/api.md; only proxy and test mailbox ports published on localhost", ""),
    "5.1-1": ("OWASP Top 10 mapping in docs/secure-development.md", ""),
    "5.1-2": ("Review checklist in .github/pull_request_template.md", "No second human has reviewed this code yet: do a peer review and sign it"),
    "5.1-3": ("Secrets generated per install, ignored by git; startup fails without them", ""),
    "5.2-1": ("Semgrep (SAST) and OWASP ZAP baseline (DAST): tests/ops.sh and CI", ""),
    "5.2-2": ("npm audit of shipped packages", "Moderate findings remain in the test tool (Jest) only"),
    "5.2-3": ("Scripted attack cases and scans, written up in docs/pentest-report.md", "Self-assessment, not an independent penetration test"),
    "5.2-4": (".github/workflows/ci.yml: build, tests, SAST, secrets, dependencies, DAST", "The workflow has not run on GitHub yet; its steps were run locally"),
    "5.3-1": ("Separate staging stack; all tests run there", ""),
    "5.3-2": ("Git, package-lock.json, npm ci, base images pinned by digest", ""),
    "5.3-3": ("scripts/deploy.sh (verified backup, health check) and scripts/rollback.sh", ""),
    "6.1-1": ("docs/incident-response.md: roles", ""),
    "6.1-2": ("docs/incident-response.md: detect, contain, eradicate, recover, review", ""),
    "6.1-3": ("docs/incident-response.md: contacts and escalation", "Fill in real names and numbers"),
    "6.2-1": ("docs/backup-and-recovery.md: RPO and RTO", ""),
    "6.2-2": ("Recovery procedure and automated drill (tests/ops.sh)", ""),
    "6.2-3": ("Two API instances with failover in nginx", "Database, proxy and host are single points of failure"),
    "6.3-1": ("Guidance screen and docs/training.md", ""),
    "6.3-2": ("Campaign calendar; simulated phishing from the Users screen", ""),
    "8-1": ("docs/compliance.md: Proclamations 1321/2024 and 958/2016", "Summary from secondary sources; check the official text"),
    "8-2": ("docs/security-policy.md", ""),
    "8-3": ("Review and audit calendar in docs/compliance.md", "The calendar is defined; periodic reviews happen over time"),
    "8-4": ("docs/risk-register.md", ""),
    "8-5": ("Change management in docs/compliance.md; PR template", ""),
}


def load_evidence():
    evidence = {}
    for name in ("e2e", "ui"):
        file = RESULTS / f"{name}.json"
        if file.exists():
            for r in json.loads(file.read_text(encoding="utf-8"))["results"]:
                for i in r["ids"]:
                    evidence.setdefault(i, []).append((r["ok"], r["name"]))
    ops = RESULTS / "ops.tsv"
    if ops.exists():
        for ids, status, name in csv.reader(ops.open(encoding="utf-8"), delimiter="\t"):
            for i in ids.split(","):
                evidence.setdefault(i, []).append((status == "PASS", name))
    return evidence


def build():
    reqs = json.loads((ROOT / "docs" / "requirements.json").read_text(encoding="utf-8"))
    assert [r["id"] for r in reqs] == list(M), "mapping and requirement list differ"
    evidence = load_evidence()
    rows = []
    for r in reqs:
        where, limit = M[r["id"]]
        checks = evidence.get(r["id"], [])
        if any(not ok for ok, _ in checks):
            status = "FAILED"
        elif limit:
            status = "Partial"
        elif checks:
            status = "Tested"
        else:
            status = "Documented"
        proof = "; ".join(name for _, name in checks) or "Written document or procedure (not testable by running code)"
        rows.append({**r, "where": where, "limit": limit, "status": status, "proof": proof})
    return rows


def totals(rows):
    return {s: sum(x["status"] == s for x in rows) for s in ("Tested", "Documented", "Partial", "FAILED")}


INTRO = [
    ("Tested", "automated checks against the running system passed"),
    ("Documented", "met by a written policy, plan or procedure"),
    ("Partial", "implemented, with the stated limitation"),
    ("FAILED", "a check did not pass"),
]


def markdown(rows):
    t = totals(rows)
    out = ["# GuardedParts requirement mapping", "",
           f"{len(rows)} requirements from the course specification (it has no section 7): " + ", ".join(f"**{v} {k}**" for k, v in t.items()) + ".", ""]
    out += [f"- **{k}:** {v}." for k, v in INTRO]
    section = None
    cell = lambda s: s.replace("|", "\\|")
    for r in rows:
        if r["section"] != section:
            section = r["section"]
            out += ["", f"## {section}", "", "| ID | Requirement | Implementation | Evidence | Status |", "|---|---|---|---|---|"]
        where = r["where"] + (f". *Limitation: {r['limit']}*" if r["limit"] else "")
        out.append(f"| {r['id']} | {cell(r['text'])} | {cell(where)} | {cell(r['proof'])} | {r['status']} |")
    (ROOT / "docs" / "requirement-mapping.md").write_text("\n".join(out) + "\n", encoding="utf-8", newline="\n")


def shade(cell, colour):
    e = OxmlElement("w:shd")
    e.set(qn("w:val"), "clear")
    e.set(qn("w:fill"), colour)
    cell._tc.get_or_add_tcPr().append(e)


def word(rows):
    d = Document()
    s = d.sections[0]
    s.orientation = WD_ORIENT.LANDSCAPE
    s.page_width, s.page_height = Inches(11.69), Inches(8.27)
    s.left_margin = s.right_margin = s.top_margin = s.bottom_margin = Inches(0.6)
    d.styles["Normal"].font.name = "Calibri"
    d.styles["Normal"].font.size = Pt(10)
    d.add_heading("GuardedParts: requirement mapping", 0)
    d.add_paragraph("Computer System Security, Project One. Every requirement of the course specification, where it is implemented and how it was checked. The specification has no section 7.")
    t = totals(rows)
    d.add_paragraph(f"{len(rows)} requirements: " + ", ".join(f"{v} {k}" for k, v in t.items()) + ".")
    for k, v in INTRO:
        d.add_paragraph(f"{k}: {v}.", style="List Bullet")
    widths = [0.5, 2.6, 2.9, 3.6, 0.85]
    colours = {"Tested": "E2EFDA", "Documented": "DDEBF7", "Partial": "FFF2CC", "FAILED": "F8CBAD"}
    section = None
    table = None
    for r in rows:
        if r["section"] != section:
            section = r["section"]
            d.add_heading(section, 1)
            table = d.add_table(rows=1, cols=5)
            table.style = "Table Grid"
            for i, h in enumerate(["ID", "Requirement", "Implementation", "Evidence", "Status"]):
                c = table.rows[0].cells[i]
                c.text = h
                c.paragraphs[0].runs[0].bold = True
                shade(c, "D9E2F3")
            table.rows[0]._tr.get_or_add_trPr().append(OxmlElement("w:tblHeader"))
            for i, col in enumerate(table._tbl.tblGrid.findall(qn("w:gridCol"))):
                col.set(qn("w:w"), str(int(widths[i] * 1440)))
        cells = table.add_row().cells
        values = [r["id"], r["text"], r["where"], r["proof"], r["status"]]
        for i, v in enumerate(values):
            cells[i].text = v
        if r["limit"]:
            p = cells[2].add_paragraph()
            run = p.add_run(f"Limitation: {r['limit']}")
            run.italic = True
            run.font.color.rgb = RGBColor(0x7F, 0x5F, 0x00)
        shade(cells[4], colours[r["status"]])
        for i, c in enumerate(cells):
            c.width = Inches(widths[i])
            for p in c.paragraphs:
                p.paragraph_format.space_after = 0
                for run in p.runs:
                    run.font.size = Pt(8.5)
    d.save(ROOT / "docs" / "GuardedParts - Requirement Mapping.docx")


if __name__ == "__main__":
    rows = build()
    markdown(rows)
    word(rows)
    print(totals(rows))
    for r in rows:
        if r["status"] == "FAILED":
            print("FAILED", r["id"], r["text"])
