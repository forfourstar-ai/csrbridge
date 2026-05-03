"""CSR Bridge backend API tests"""
import os
import io
import uuid
import pytest
import requests

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") if os.environ.get("REACT_APP_BACKEND_URL") else None
if not BASE_URL:
    # fallback from frontend .env
    from pathlib import Path
    for line in Path("/app/frontend/.env").read_text().splitlines():
        if line.startswith("REACT_APP_BACKEND_URL="):
            BASE_URL = line.split("=", 1)[1].strip().rstrip("/")

API = f"{BASE_URL}/api"

DEMO = {
    "company": ("company@demo.in", "Demo@12345"),
    "ngo": ("ngo@demo.in", "Demo@12345"),
    "ca": ("ca@demo.in", "Demo@12345"),
}


def _login(role):
    email, pwd = DEMO[role]
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": pwd}, timeout=30)
    assert r.status_code == 200, f"login {role} failed: {r.text}"
    data = r.json()
    assert "access_token" in data and data["user"]["role"] == role
    return data["access_token"], data["user"]


def _hdr(tok):
    return {"Authorization": f"Bearer {tok}"}


# --- Health / Root ---
def test_root():
    r = requests.get(f"{API}/", timeout=15)
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


# --- Auth ---
def test_login_all_roles():
    for role in DEMO:
        tok, user = _login(role)
        assert tok and user["email"] == DEMO[role][0]


def test_login_invalid():
    r = requests.post(f"{API}/auth/login", json={"email": "bad@x.in", "password": "x"}, timeout=15)
    assert r.status_code == 401


def test_me():
    tok, _ = _login("company")
    r = requests.get(f"{API}/auth/me", headers=_hdr(tok), timeout=15)
    assert r.status_code == 200
    assert r.json()["role"] == "company"


def test_me_unauth():
    r = requests.get(f"{API}/auth/me", timeout=15)
    assert r.status_code == 401


def test_register_and_duplicate():
    email = f"test_{uuid.uuid4().hex[:8]}@demo.in"
    body = {"email": email, "password": "Test@12345", "name": "Test U", "role": "company", "organization": "TestCo"}
    r = requests.post(f"{API}/auth/register", json=body, timeout=20)
    assert r.status_code == 200, r.text
    assert r.json()["user"]["email"] == email
    # duplicate
    r2 = requests.post(f"{API}/auth/register", json=body, timeout=15)
    assert r2.status_code == 400


# --- Projects ---
def test_list_projects():
    r = requests.get(f"{API}/projects", timeout=15)
    assert r.status_code == 200
    data = r.json()
    assert isinstance(data, list) and len(data) >= 5
    assert "ngo_verification_status" in data[0]


def test_list_projects_verified_only():
    r = requests.get(f"{API}/projects?verified_only=true", timeout=15)
    assert r.status_code == 200
    for p in r.json():
        assert p["ngo_verification_status"] == "verified"


def test_filter_category():
    r = requests.get(f"{API}/projects?category=Education", timeout=15)
    assert r.status_code == 200
    for p in r.json():
        assert p["category"] == "Education"


def test_project_detail():
    lst = requests.get(f"{API}/projects", timeout=15).json()
    pid = lst[0]["id"]
    r = requests.get(f"{API}/projects/{pid}", timeout=15)
    assert r.status_code == 200
    assert r.json()["id"] == pid
    assert "ngo_profile" in r.json()


def test_create_project_role_enforced():
    tok_c, _ = _login("company")
    r = requests.post(f"{API}/projects", json={
        "title": "X", "description": "x", "category": "Education", "location": "MH",
        "funding_required": 1000, "timeline_months": 3, "impact_metric": "x"
    }, headers=_hdr(tok_c), timeout=15)
    assert r.status_code == 403

    tok_n, _ = _login("ngo")
    r = requests.post(f"{API}/projects", json={
        "title": f"TEST_{uuid.uuid4().hex[:6]}", "description": "desc", "category": "Education",
        "location": "Maharashtra", "funding_required": 100000, "timeline_months": 6, "impact_metric": "100 kids"
    }, headers=_hdr(tok_n), timeout=15)
    assert r.status_code == 200
    assert r.json()["ngo_user_id"]


# --- Interests ---
def test_express_interest_role_enforced():
    lst = requests.get(f"{API}/projects", timeout=15).json()
    pid = lst[0]["id"]
    tok_n, _ = _login("ngo")
    r = requests.post(f"{API}/interests", json={"project_id": pid, "message": "x"}, headers=_hdr(tok_n), timeout=15)
    assert r.status_code == 403

    tok_c, _ = _login("company")
    r = requests.post(f"{API}/interests", json={"project_id": pid, "message": "TEST interest", "pledge_amount": 500000}, headers=_hdr(tok_c), timeout=15)
    assert r.status_code == 200
    iid = r.json()["id"]
    assert iid

    # visible in mine (company)
    r2 = requests.get(f"{API}/interests/mine", headers=_hdr(tok_c), timeout=15)
    assert r2.status_code == 200
    assert any(i["id"] == iid for i in r2.json())

    # visible on NGO side
    r3 = requests.get(f"{API}/interests/mine", headers=_hdr(tok_n), timeout=15)
    assert r3.status_code == 200
    assert any(i["id"] == iid for i in r3.json())


# --- NGO profile ---
def test_ngo_profile_update():
    tok, _ = _login("ngo")
    body = {
        "org_name": "Saksham Foundation", "registration_number": "MH/2015/0189234",
        "about": "Updated about text for TEST", "website": "https://saksham.example.org",
        "address": "NaviMumbai", "bank_account_name": "Saksham", "bank_account_number": "XXXX1234",
        "bank_ifsc": "HDFC0000567", "csr_eligibility_proof": "12A/80G", "past_work": "x"
    }
    r = requests.put(f"{API}/ngo/my-profile", json=body, headers=_hdr(tok), timeout=15)
    assert r.status_code == 200
    assert r.json()["about"].startswith("Updated about")


# --- CA ---
def test_ca_list_and_stats():
    tok, _ = _login("ca")
    r = requests.get(f"{API}/ca/ngos", headers=_hdr(tok), timeout=15)
    assert r.status_code == 200
    assert isinstance(r.json(), list)
    s = requests.get(f"{API}/stats/ca", headers=_hdr(tok), timeout=15)
    assert s.status_code == 200
    assert "verified" in s.json()


def test_ca_role_enforced():
    tok, _ = _login("company")
    r = requests.get(f"{API}/ca/ngos", headers=_hdr(tok), timeout=15)
    assert r.status_code == 403


# --- Stats ---
def test_company_and_ngo_stats():
    tc, _ = _login("company")
    r = requests.get(f"{API}/stats/company", headers=_hdr(tc), timeout=15)
    assert r.status_code == 200 and "interests_count" in r.json()
    tn, _ = _login("ngo")
    r = requests.get(f"{API}/stats/ngo", headers=_hdr(tn), timeout=15)
    assert r.status_code == 200 and r.json()["verification_status"] == "verified"


# --- AI Match ---
def test_ai_match():
    tok, _ = _login("company")
    r = requests.post(f"{API}/ai/match", json={
        "budget": 5000000, "industry": "IT Services", "focus_areas": ["Education", "Environment"]
    }, headers=_hdr(tok), timeout=90)
    assert r.status_code == 200, r.text
    data = r.json()
    assert "recommendations" in data
    assert len(data["recommendations"]) >= 1
    assert "rationale" in data


# --- Files ---
def test_file_upload_download_delete():
    tok, _ = _login("ngo")
    content = b"TEST file content for CSR Bridge"
    files = {"file": ("test.txt", io.BytesIO(content), "text/plain")}
    r = requests.post(f"{API}/files/upload", files=files, data={"category": "test"}, headers=_hdr(tok), timeout=60)
    if r.status_code == 503:
        pytest.skip("Storage service unavailable")
    assert r.status_code == 200, r.text
    fid = r.json()["id"]

    r2 = requests.get(f"{API}/files/mine", headers=_hdr(tok), timeout=15)
    assert any(f["id"] == fid for f in r2.json())

    r3 = requests.get(f"{API}/files/{fid}/download", headers=_hdr(tok), timeout=60)
    assert r3.status_code == 200
    assert r3.content == content

    r4 = requests.delete(f"{API}/files/{fid}", headers=_hdr(tok), timeout=15)
    assert r4.status_code == 200
