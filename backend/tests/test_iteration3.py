"""Iteration 3: payments (mock), schedule VII, impact updates, notifications, Section 135 PDF."""
import os
import uuid
import pytest
import requests
from pathlib import Path

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL")
if not BASE_URL:
    for line in Path("/app/frontend/.env").read_text().splitlines():
        if line.startswith("REACT_APP_BACKEND_URL="):
            BASE_URL = line.split("=", 1)[1].strip()
BASE_URL = BASE_URL.rstrip("/")
API = f"{BASE_URL}/api"

DEMO = {
    "company": ("company@demo.in", "Demo@12345"),
    "ngo": ("ngo@demo.in", "Demo@12345"),
    "tkf": ("tkf@demo.in", "Demo@12345"),
    "ngo2": ("ngo2@demo.in", "Demo@12345"),
    "ca": ("ca@demo.in", "Demo@12345"),
}


def _login(role):
    email, pwd = DEMO[role]
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": pwd}, timeout=30)
    assert r.status_code == 200, f"login {role} failed: {r.text}"
    d = r.json()
    return d["access_token"], d["user"]


def _h(tok):
    return {"Authorization": f"Bearer {tok}"}


# ---------- Payments (mock mode) ----------
def test_payments_config_mock():
    r = requests.get(f"{API}/payments/config", timeout=15)
    assert r.status_code == 200
    d = r.json()
    assert d["enabled"] is False
    assert d["mock_mode"] is True


def test_payments_full_mock_flow():
    # company expresses interest with pledge_amount, then create-order and verify
    tok_c, user_c = _login("company")
    projects = requests.get(f"{API}/projects", timeout=15).json()
    assert projects, "no projects seeded"
    pid = projects[0]["id"]
    ngo_owner_id = projects[0]["ngo_user_id"]
    pledge = 250000
    r = requests.post(
        f"{API}/interests",
        json={"project_id": pid, "message": "TEST mock pay", "pledge_amount": pledge},
        headers=_h(tok_c), timeout=15,
    )
    assert r.status_code == 200, r.text
    iid = r.json()["id"]

    # create-order
    r2 = requests.post(f"{API}/payments/create-order", json={"interest_id": iid}, headers=_h(tok_c), timeout=15)
    assert r2.status_code == 200, r2.text
    order = r2.json()
    assert order["mock"] is True
    assert order["order_id"].startswith("order_MOCK_"), order
    assert order["amount"] == pledge * 100
    assert order["currency"] == "INR"

    # verify - no razorpay fields needed in mock
    r3 = requests.post(f"{API}/payments/verify", json={"interest_id": iid}, headers=_h(tok_c), timeout=15)
    assert r3.status_code == 200, r3.text
    v = r3.json()
    assert v["ok"] is True
    assert v["mode"] == "mock"
    assert v["payment_id"].startswith("pay_MOCK_")

    # persistence: interest reflects paid/funded in company's interests list
    r4 = requests.get(f"{API}/interests/mine", headers=_h(tok_c), timeout=15).json()
    my = [i for i in r4 if i["id"] == iid][0]
    assert my.get("payment_status") == "paid"
    assert my.get("status") == "funded"

    # NGO gets a notification
    # Figure out NGO credentials: login of ngo owner mapping - use ngo@ demo (GRAM owns seed projects)
    tok_n, _ = _login("ngo")
    rn = requests.get(f"{API}/notifications", headers=_h(tok_n), timeout=15)
    assert rn.status_code == 200
    body = rn.json()
    assert "unread" in body and "items" in body
    # At least one notification mentions the project title
    titles = [it.get("title", "") for it in body["items"]]
    assert any("funded" in t.lower() for t in titles), titles


def test_payments_create_order_404_for_bad_interest():
    tok_c, _ = _login("company")
    r = requests.post(f"{API}/payments/create-order", json={"interest_id": "does-not-exist"}, headers=_h(tok_c), timeout=15)
    assert r.status_code == 404


def test_payments_role_enforced():
    tok_n, _ = _login("ngo")
    r = requests.post(f"{API}/payments/create-order", json={"interest_id": "x"}, headers=_h(tok_n), timeout=15)
    assert r.status_code == 403


# ---------- Schedule VII ----------
def test_schedule7_categories():
    r = requests.get(f"{API}/schedule7/categories", timeout=15)
    assert r.status_code == 200
    cats = r.json()
    assert isinstance(cats, list)
    assert len(cats) == 13
    assert all("id" in c and "title" in c for c in cats)


def test_schedule7_check_tkf_fiscal_hybrid_rule():
    # Find a TKF Fiscal project
    projects = requests.get(f"{API}/projects", timeout=15).json()
    tkf = [p for p in projects if "fiscal" in (p.get("title", "") + " " + p.get("description", "")).lower()
           or "tkf" in (p.get("title", "").lower()) or "rural" in p.get("category", "").lower()]
    # Broader search: any project whose ngo_name references TKF
    if not tkf:
        tkf = [p for p in projects if "tkf" in p.get("ngo_name", "").lower() or "kalam" in p.get("ngo_name", "").lower()]
    assert tkf, f"no TKF project found among: {[p.get('title') for p in projects]}"

    # Prefer one with 'fiscal' in title/description
    fiscal = [p for p in tkf if "fiscal" in (p.get("title", "") + " " + p.get("description", "")).lower()]
    project = (fiscal or tkf)[0]

    r = requests.get(f"{API}/schedule7/check/{project['id']}", timeout=30)
    assert r.status_code == 200, r.text
    d = r.json()
    for k in ("eligible", "category_id", "confidence", "matched_keywords", "method"):
        assert k in d, f"missing {k} in {d}"
    # Expected: sch7-xiii via rule with high confidence (per request)
    if fiscal:
        assert d["category_id"] == "sch7-xiii"
        assert d["method"] == "rule"
        assert d["confidence"] >= 0.6


def test_schedule7_check_404():
    r = requests.get(f"{API}/schedule7/check/nonexistent-id", timeout=15)
    assert r.status_code == 404


# ---------- Impact updates ----------
def test_impact_updates_public_list_and_owner_post():
    # find a project owned by ngo@demo.in (GRAM)
    tok_n, user_n = _login("ngo")
    projects = requests.get(f"{API}/projects", timeout=15).json()
    mine = [p for p in projects if p.get("ngo_user_id") == str(user_n["id"])]
    assert mine, "ngo has no owned projects"
    pid = mine[0]["id"]

    # Public list - no auth
    r = requests.get(f"{API}/projects/{pid}/updates", timeout=15)
    assert r.status_code == 200
    assert isinstance(r.json(), list)

    # Owner posts an update
    body = {"project_id": pid, "title": f"TEST update {uuid.uuid4().hex[:4]}", "body": "Progress report", "image_url": ""}
    r2 = requests.post(f"{API}/projects/{pid}/updates", json=body, headers=_h(tok_n), timeout=15)
    assert r2.status_code == 200, r2.text
    assert r2.json().get("id")

    # verify it shows in public list
    r3 = requests.get(f"{API}/projects/{pid}/updates", timeout=15).json()
    assert any(u["title"] == body["title"] for u in r3)


def test_impact_update_non_owner_403():
    # A different NGO (ngo2/disha) tries to post to GRAM's project -> 403
    tok_owner, user_owner = _login("ngo")
    projects = requests.get(f"{API}/projects", timeout=15).json()
    mine = [p for p in projects if p.get("ngo_user_id") == str(user_owner["id"])]
    pid = mine[0]["id"]

    try:
        tok_other, _ = _login("ngo2")
    except AssertionError:
        pytest.skip("ngo2 demo user not seeded")
    r = requests.post(
        f"{API}/projects/{pid}/updates",
        json={"project_id": pid, "title": "bad", "body": "x"},
        headers=_h(tok_other), timeout=15,
    )
    assert r.status_code == 403


# ---------- Notifications ----------
def test_notifications_list_and_read_flow():
    tok, _ = _login("ngo")
    r = requests.get(f"{API}/notifications", headers=_h(tok), timeout=15)
    assert r.status_code == 200
    d = r.json()
    assert "unread" in d and "items" in d
    assert isinstance(d["items"], list)

    # read-all
    r2 = requests.post(f"{API}/notifications/read-all", headers=_h(tok), timeout=15)
    assert r2.status_code == 200

    r3 = requests.get(f"{API}/notifications", headers=_h(tok), timeout=15).json()
    assert r3["unread"] == 0

    if r3["items"]:
        nid = r3["items"][0]["id"]
        r4 = requests.post(f"{API}/notifications/{nid}/read", headers=_h(tok), timeout=15)
        assert r4.status_code == 200


def test_notifications_unauth():
    r = requests.get(f"{API}/notifications", timeout=15)
    assert r.status_code == 401


# ---------- Section 135 PDF ----------
def test_section135_pdf_company_only():
    tok_c, _ = _login("company")
    r = requests.get(f"{API}/reports/section135/pdf", headers=_h(tok_c), timeout=60)
    assert r.status_code == 200, r.text[:200]
    ct = r.headers.get("content-type", "")
    assert "application/pdf" in ct, ct
    assert r.content.startswith(b"%PDF"), r.content[:20]


def test_section135_pdf_forbidden_for_ngo():
    tok_n, _ = _login("ngo")
    r = requests.get(f"{API}/reports/section135/pdf", headers=_h(tok_n), timeout=30)
    assert r.status_code == 403
