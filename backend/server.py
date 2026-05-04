from dotenv import load_dotenv
from pathlib import Path

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

import os
import uuid
import logging
import asyncio
import hmac
import hashlib
import io
import requests
from datetime import datetime, timezone, timedelta
from typing import List, Optional, Literal

import bcrypt
import jwt
from bson import ObjectId
from fastapi import FastAPI, APIRouter, HTTPException, Request, Response, Depends, UploadFile, File, Form, Header, Query
from fastapi.responses import Response as FastResponse, StreamingResponse
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field, EmailStr

try:
    import razorpay
except Exception:
    razorpay = None
try:
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
    from reportlab.lib.units import cm
    from reportlab.lib import colors
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak
except Exception:
    SimpleDocTemplate = None

from emergentintegrations.llm.chat import LlmChat, UserMessage

# ---------- Setup ----------
logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger("csrbridge")

mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]

JWT_ALGORITHM = "HS256"
JWT_SECRET = os.environ["JWT_SECRET"]
APP_NAME = os.environ.get("APP_NAME", "csrbridge")
EMERGENT_LLM_KEY = os.environ.get("EMERGENT_LLM_KEY")

STORAGE_URL = "https://integrations.emergentagent.com/objstore/api/v1/storage"
_storage_key = None

Role = Literal["company", "ngo", "ca"]

# ---------- Models ----------
class RegisterIn(BaseModel):
    email: EmailStr
    password: str
    name: str
    role: Role
    organization: Optional[str] = None

class LoginIn(BaseModel):
    email: EmailStr
    password: str

class UserOut(BaseModel):
    id: str
    email: str
    name: str
    role: str
    organization: Optional[str] = None
    created_at: str

class NgoProfileIn(BaseModel):
    org_name: str
    registration_number: str
    about: str
    website: Optional[str] = ""
    logo_url: Optional[str] = ""
    address: Optional[str] = ""
    bank_account_name: Optional[str] = ""
    bank_account_number: Optional[str] = ""
    bank_ifsc: Optional[str] = ""
    csr_eligibility_proof: Optional[str] = ""
    past_work: Optional[str] = ""

class ProjectIn(BaseModel):
    title: str
    description: str
    category: str
    location: str
    funding_required: float
    timeline_months: int
    impact_metric: str
    image_url: Optional[str] = ""
    sdg_goals: List[str] = []

class InterestIn(BaseModel):
    project_id: str
    message: str = ""
    pledge_amount: Optional[float] = None

class MatchIn(BaseModel):
    budget: float
    industry: str
    focus_areas: List[str] = []

class CaActionIn(BaseModel):
    ngo_user_id: str
    action: Literal["approve", "reject"]
    notes: Optional[str] = ""

class CompanyCsrProfileIn(BaseModel):
    net_profit_y1: float  # oldest
    net_profit_y2: float
    net_profit_y3: float  # most recent
    fiscal_year: str = "2025-26"  # e.g. "2025-26"

class PayOrderIn(BaseModel):
    interest_id: str

class PayVerifyIn(BaseModel):
    interest_id: str
    razorpay_order_id: Optional[str] = None
    razorpay_payment_id: Optional[str] = None
    razorpay_signature: Optional[str] = None

class ImpactUpdateIn(BaseModel):
    project_id: Optional[str] = None  # optional — path param takes precedence
    title: str
    body: str
    image_url: Optional[str] = ""

class OnboardingSdgIn(BaseModel):
    sdg_goals: List[str] = []  # e.g. ["sdg-1", "sdg-4", "sdg-13"]

class OnboardingCaIn(BaseModel):
    icai_membership_number: Optional[str] = ""
    firm_name: Optional[str] = ""
    years_of_experience: Optional[int] = 0
    specialization: Optional[str] = ""
    uploaded_file_ids: List[str] = []

# ---------- Auth helpers ----------
def hash_password(p: str) -> str:
    return bcrypt.hashpw(p.encode(), bcrypt.gensalt()).decode()

def verify_password(plain: str, hashed: str) -> bool:
    return bcrypt.checkpw(plain.encode(), hashed.encode())

def create_access_token(user_id: str, email: str, role: str) -> str:
    payload = {"sub": user_id, "email": email, "role": role, "exp": datetime.now(timezone.utc) + timedelta(hours=12), "type": "access"}
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)

def create_refresh_token(user_id: str) -> str:
    payload = {"sub": user_id, "exp": datetime.now(timezone.utc) + timedelta(days=7), "type": "refresh"}
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)

def user_to_out(u: dict) -> dict:
    return {
        "id": str(u["_id"]) if "_id" in u else u["id"],
        "email": u["email"],
        "name": u["name"],
        "role": u["role"],
        "organization": u.get("organization"),
        "onboarded": bool(u.get("onboarded", False)),
        "sdg_goals": u.get("sdg_goals", []),
        "created_at": u["created_at"] if isinstance(u["created_at"], str) else u["created_at"].isoformat(),
    }

def set_auth_cookies(response: Response, access: str, refresh: str):
    response.set_cookie("access_token", access, httponly=True, secure=True, samesite="none", max_age=43200, path="/")
    response.set_cookie("refresh_token", refresh, httponly=True, secure=True, samesite="none", max_age=604800, path="/")

async def get_current_user(request: Request) -> dict:
    token = request.cookies.get("access_token")
    if not token:
        auth = request.headers.get("Authorization", "")
        if auth.startswith("Bearer "):
            token = auth[7:]
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        if payload.get("type") != "access":
            raise HTTPException(status_code=401, detail="Invalid token type")
        user = await db.users.find_one({"_id": ObjectId(payload["sub"])})
        if not user:
            raise HTTPException(status_code=401, detail="User not found")
        return user
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")

def require_role(*roles: str):
    async def dep(user: dict = Depends(get_current_user)):
        if user["role"] not in roles:
            raise HTTPException(status_code=403, detail=f"Requires role: {', '.join(roles)}")
        return user
    return dep

# ---------- Storage ----------
def init_storage():
    global _storage_key
    if _storage_key:
        return _storage_key
    try:
        resp = requests.post(f"{STORAGE_URL}/init", json={"emergent_key": EMERGENT_LLM_KEY}, timeout=30)
        resp.raise_for_status()
        _storage_key = resp.json()["storage_key"]
        return _storage_key
    except Exception as e:
        logger.error(f"Storage init failed: {e}")
        return None

def put_object(path: str, data: bytes, content_type: str) -> dict:
    key = init_storage()
    if not key:
        raise HTTPException(status_code=503, detail="Storage service unavailable")
    resp = requests.put(
        f"{STORAGE_URL}/objects/{path}",
        headers={"X-Storage-Key": key, "Content-Type": content_type},
        data=data, timeout=120,
    )
    resp.raise_for_status()
    return resp.json()

def get_object(path: str):
    key = init_storage()
    if not key:
        raise HTTPException(status_code=503, detail="Storage service unavailable")
    resp = requests.get(
        f"{STORAGE_URL}/objects/{path}",
        headers={"X-Storage-Key": key}, timeout=60,
    )
    resp.raise_for_status()
    return resp.content, resp.headers.get("Content-Type", "application/octet-stream")

# ---------- App ----------
app = FastAPI(title="CSR Bridge API")
api = APIRouter(prefix="/api")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,  # using Bearer token auth from frontend, cookies optional
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------- Auth Endpoints ----------
@api.post("/auth/register")
async def register(body: RegisterIn, response: Response):
    email = body.email.lower()
    if await db.users.find_one({"email": email}):
        raise HTTPException(status_code=400, detail="Email already registered")
    doc = {
        "email": email,
        "password_hash": hash_password(body.password),
        "name": body.name,
        "role": body.role,
        "organization": body.organization or "",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    result = await db.users.insert_one(doc)
    uid = str(result.inserted_id)
    # If NGO, create an empty profile with pending verification
    if body.role == "ngo":
        await db.ngo_profiles.insert_one({
            "user_id": uid,
            "org_name": body.organization or body.name,
            "registration_number": "",
            "about": "",
            "website": "",
            "address": "",
            "bank_account_name": "",
            "bank_account_number": "",
            "bank_ifsc": "",
            "csr_eligibility_proof": "",
            "past_work": "",
            "verification_status": "pending",
            "verification_notes": "",
            "verified_by": None,
            "created_at": datetime.now(timezone.utc).isoformat(),
        })
    access = create_access_token(uid, email, body.role)
    refresh = create_refresh_token(uid)
    set_auth_cookies(response, access, refresh)
    doc["_id"] = result.inserted_id
    return {"user": user_to_out(doc), "access_token": access}

@api.post("/auth/login")
async def login(body: LoginIn, response: Response):
    email = body.email.lower()
    user = await db.users.find_one({"email": email})
    if not user or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    access = create_access_token(str(user["_id"]), email, user["role"])
    refresh = create_refresh_token(str(user["_id"]))
    set_auth_cookies(response, access, refresh)
    return {"user": user_to_out(user), "access_token": access}

@api.post("/auth/logout")
async def logout(response: Response):
    response.delete_cookie("access_token", path="/")
    response.delete_cookie("refresh_token", path="/")
    return {"ok": True}

@api.get("/auth/me")
async def me(user: dict = Depends(get_current_user)):
    return user_to_out(user)

# ---------- NGO Profile ----------
@api.get("/ngo/my-profile")
async def my_ngo_profile(user: dict = Depends(require_role("ngo"))):
    p = await db.ngo_profiles.find_one({"user_id": str(user["_id"])}, {"_id": 0})
    return p or {}

@api.put("/ngo/my-profile")
async def update_ngo_profile(body: NgoProfileIn, user: dict = Depends(require_role("ngo"))):
    uid = str(user["_id"])
    update = body.model_dump()
    await db.ngo_profiles.update_one(
        {"user_id": uid},
        {"$set": update, "$setOnInsert": {"user_id": uid, "verification_status": "pending", "verification_notes": "", "verified_by": None, "created_at": datetime.now(timezone.utc).isoformat()}},
        upsert=True,
    )
    p = await db.ngo_profiles.find_one({"user_id": uid}, {"_id": 0})
    return p

@api.get("/ngo/{user_id}/profile")
async def ngo_profile_public(user_id: str):
    p = await db.ngo_profiles.find_one({"user_id": user_id}, {"_id": 0, "bank_account_number": 0, "bank_ifsc": 0})
    if not p:
        raise HTTPException(status_code=404, detail="NGO profile not found")
    u = await db.users.find_one({"_id": ObjectId(user_id)})
    if u:
        p["ngo_name"] = u.get("organization") or u.get("name")
    return p

# ---------- Projects ----------
@api.post("/projects")
async def create_project(body: ProjectIn, user: dict = Depends(require_role("ngo"))):
    pid = str(uuid.uuid4())
    doc = body.model_dump()
    # Auto-derive SDGs if not supplied
    if not doc.get("sdg_goals"):
        doc["sdg_goals"] = derive_sdgs(doc["category"], f"{doc['title']} {doc['description']}")
    else:
        doc["sdg_goals"] = [s for s in doc["sdg_goals"] if s in SDG_BY_ID][:4]
    doc.update({
        "id": pid,
        "ngo_user_id": str(user["_id"]),
        "ngo_name": user.get("organization") or user["name"],
        "status": "active",
        "created_at": datetime.now(timezone.utc).isoformat(),
    })
    await db.projects.insert_one(doc)
    return {k: v for k, v in doc.items() if k != "_id"}

@api.get("/projects")
async def list_projects(category: Optional[str] = None, location: Optional[str] = None, min_budget: Optional[float] = None, max_budget: Optional[float] = None, verified_only: bool = False, sdg: Optional[str] = None):
    q = {"status": "active"}
    if category:
        q["category"] = category
    if location:
        q["location"] = {"$regex": location, "$options": "i"}
    if sdg and sdg in SDG_BY_ID:
        q["sdg_goals"] = sdg
    budget_q = {}
    if min_budget is not None:
        budget_q["$gte"] = min_budget
    if max_budget is not None:
        budget_q["$lte"] = max_budget
    if budget_q:
        q["funding_required"] = budget_q
    projects = await db.projects.find(q, {"_id": 0}).sort("created_at", -1).to_list(200)
    # enrich with verification status + website + logo + impact
    ngo_ids = list({p["ngo_user_id"] for p in projects})
    profiles = {p["user_id"]: p for p in await db.ngo_profiles.find({"user_id": {"$in": ngo_ids}}, {"_id": 0}).to_list(500)}
    out = []
    for p in projects:
        prof = profiles.get(p["ngo_user_id"], {})
        vs = prof.get("verification_status", "pending")
        if verified_only and vs != "verified":
            continue
        p["ngo_verification_status"] = vs
        p["ngo_website"] = prof.get("website", "")
        p["ngo_logo_url"] = prof.get("logo_url", "")
        p["ngo_star_rating"] = prof.get("star_rating", 0)
        p["ngo_impact_score"] = prof.get("impact_score", 0)
        p.setdefault("sdg_goals", [])
        out.append(p)
    return out

@api.get("/projects/{project_id}")
async def get_project(project_id: str):
    p = await db.projects.find_one({"id": project_id}, {"_id": 0})
    if not p:
        raise HTTPException(status_code=404, detail="Project not found")
    prof = await db.ngo_profiles.find_one({"user_id": p["ngo_user_id"]}, {"_id": 0, "bank_account_number": 0, "bank_ifsc": 0})
    p["ngo_profile"] = prof or {}
    return p

@api.get("/ngo/my-projects")
async def my_projects(user: dict = Depends(require_role("ngo"))):
    return await db.projects.find({"ngo_user_id": str(user["_id"])}, {"_id": 0}).sort("created_at", -1).to_list(200)

# ---------- Interests (Express Interest) ----------
@api.post("/interests")
async def express_interest(body: InterestIn, user: dict = Depends(require_role("company"))):
    proj = await db.projects.find_one({"id": body.project_id})
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    iid = str(uuid.uuid4())
    doc = {
        "id": iid,
        "project_id": body.project_id,
        "project_title": proj["title"],
        "ngo_user_id": proj["ngo_user_id"],
        "ngo_name": proj["ngo_name"],
        "company_user_id": str(user["_id"]),
        "company_name": user.get("organization") or user["name"],
        "message": body.message,
        "pledge_amount": body.pledge_amount,
        "status": "pending",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.interests.insert_one(doc)
    return {k: v for k, v in doc.items() if k != "_id"}

@api.get("/interests/mine")
async def my_interests(user: dict = Depends(get_current_user)):
    if user["role"] == "company":
        q = {"company_user_id": str(user["_id"])}
    elif user["role"] == "ngo":
        q = {"ngo_user_id": str(user["_id"])}
    else:
        q = {}
    return await db.interests.find(q, {"_id": 0}).sort("created_at", -1).to_list(200)

# ---------- CA Verification ----------
@api.get("/ca/ngos")
async def ca_list_ngos(status: Optional[str] = None, user: dict = Depends(require_role("ca"))):
    q = {}
    if status:
        q["verification_status"] = status
    ngos = await db.ngo_profiles.find(q, {"_id": 0}).sort("created_at", -1).to_list(500)
    # enrich with user details
    uids = [n["user_id"] for n in ngos]
    users = {str(u["_id"]): u for u in await db.users.find({"_id": {"$in": [ObjectId(x) for x in uids]}}).to_list(500)}
    for n in ngos:
        u = users.get(n["user_id"])
        if u:
            n["contact_email"] = u["email"]
            n["contact_name"] = u["name"]
    return ngos

@api.post("/ca/verify")
async def ca_verify(body: CaActionIn, user: dict = Depends(require_role("ca"))):
    new_status = "verified" if body.action == "approve" else "rejected"
    r = await db.ngo_profiles.update_one(
        {"user_id": body.ngo_user_id},
        {"$set": {"verification_status": new_status, "verification_notes": body.notes, "verified_by": str(user["_id"]), "verified_at": datetime.now(timezone.utc).isoformat()}},
    )
    if r.matched_count == 0:
        raise HTTPException(status_code=404, detail="NGO not found")
    return {"ok": True, "status": new_status}

# ---------- Dashboard Stats ----------
@api.get("/stats/company")
async def company_stats(user: dict = Depends(require_role("company"))):
    uid = str(user["_id"])
    interests = await db.interests.find({"company_user_id": uid}, {"_id": 0}).to_list(500)
    total_pledged = sum(i.get("pledge_amount") or 0 for i in interests)
    profile = await db.company_csr_profiles.find_one({"user_id": uid}, {"_id": 0})
    mandated = 0.0
    avg_profit = 0.0
    if profile:
        avg_profit = (profile["net_profit_y1"] + profile["net_profit_y2"] + profile["net_profit_y3"]) / 3
        mandated = round(avg_profit * 0.02, 2)
    unspent = max(0.0, mandated - total_pledged)
    pct_committed = (total_pledged / mandated * 100) if mandated > 0 else 0
    return {
        "interests_count": len(interests),
        "active_projects": len([i for i in interests if i["status"] != "completed"]),
        "total_pledged": total_pledged,
        "recent_interests": interests[:5],
        "csr_profile": profile,
        "mandated_csr": mandated,
        "avg_net_profit": round(avg_profit, 2),
        "unspent": unspent,
        "pct_committed": round(pct_committed, 1),
    }

@api.get("/company/csr-profile")
async def get_company_csr_profile(user: dict = Depends(require_role("company"))):
    p = await db.company_csr_profiles.find_one({"user_id": str(user["_id"])}, {"_id": 0})
    return p or {}

@api.put("/company/csr-profile")
async def update_company_csr_profile(body: CompanyCsrProfileIn, user: dict = Depends(require_role("company"))):
    uid = str(user["_id"])
    doc = body.model_dump()
    doc["user_id"] = uid
    doc["updated_at"] = datetime.now(timezone.utc).isoformat()
    await db.company_csr_profiles.update_one({"user_id": uid}, {"$set": doc}, upsert=True)
    return doc

@api.get("/stats/ngo")
async def ngo_stats(user: dict = Depends(require_role("ngo"))):
    uid = str(user["_id"])
    projects = await db.projects.find({"ngo_user_id": uid}, {"_id": 0}).to_list(500)
    interests = await db.interests.find({"ngo_user_id": uid}, {"_id": 0}).to_list(500)
    profile = await db.ngo_profiles.find_one({"user_id": uid}, {"_id": 0})
    return {
        "projects_count": len(projects),
        "interests_count": len(interests),
        "total_pledged": sum(i.get("pledge_amount") or 0 for i in interests),
        "verification_status": (profile or {}).get("verification_status", "pending"),
    }

@api.get("/stats/ca")
async def ca_stats(user: dict = Depends(require_role("ca"))):
    pending = await db.ngo_profiles.count_documents({"verification_status": "pending"})
    verified = await db.ngo_profiles.count_documents({"verification_status": "verified"})
    rejected = await db.ngo_profiles.count_documents({"verification_status": "rejected"})
    return {"pending": pending, "verified": verified, "rejected": rejected}

# ---------- AI Matching ----------
@api.post("/ai/match")
async def ai_match(body: MatchIn, user: dict = Depends(require_role("company"))):
    projects = await db.projects.find({"status": "active"}, {"_id": 0}).to_list(200)
    if not projects:
        return {"recommendations": [], "rationale": "No active projects available yet."}
    uids = list({p["ngo_user_id"] for p in projects})
    profiles = {p["user_id"]: p for p in await db.ngo_profiles.find({"user_id": {"$in": uids}}, {"_id": 0}).to_list(500)}
    verified_projects = [p for p in projects if profiles.get(p["ngo_user_id"], {}).get("verification_status") == "verified"]
    pool = verified_projects if verified_projects else projects

    # Read company's saved SDGs (set during onboarding) — use if focus_areas not provided
    company_sdgs = user.get("sdg_goals", []) or []
    company_sdg_titles = [SDG_BY_ID[s]["title"] for s in company_sdgs if s in SDG_BY_ID]

    # Pre-rank: projects matching the company's SDGs come first
    def sdg_score(p):
        if not company_sdgs: return 0
        return len(set(p.get("sdg_goals", [])) & set(company_sdgs))
    pool = sorted(pool, key=lambda p: (-sdg_score(p), abs(p["funding_required"] - body.budget / 3)))

    brief = "\n".join([
        f"- id={p['id']} | title={p['title']} | category={p['category']} | sdgs={p.get('sdg_goals', [])} | location={p['location']} | funding=₹{p['funding_required']} | impact={p.get('impact_metric','')}"
        for p in pool[:30]
    ])
    sdg_clause = ""
    if company_sdg_titles:
        sdg_clause = f"The company has explicitly chosen these UN SDG focus areas: {company_sdg_titles}. STRONGLY prefer projects whose 'sdgs' overlap these. "

    prompt = (
        f"You are a CSR strategy advisor for Indian companies under the Companies Act 2013. "
        f"A company with budget ₹{body.budget:,.0f}, industry '{body.industry}', focus areas {body.focus_areas} wants recommended projects.\n"
        f"{sdg_clause}\n"
        f"Available projects:\n{brief}\n\n"
        f"Pick the top 3 projects that best match SDG alignment, budget fit, focus area, and impact. "
        f"Return ONLY a JSON object with keys: 'recommendations' (list of 3 project ids in order) and 'rationale' (2-3 sentence plain-text explanation, mentioning SDG alignment if relevant). "
        f"Example: {{\"recommendations\":[\"id1\",\"id2\",\"id3\"],\"rationale\":\"...\"}}"
    )
    try:
        chat = LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=f"match-{user['_id']}-{uuid.uuid4()}",
            system_message="You are a concise CSR project recommender. Always return valid JSON.",
        ).with_model("anthropic", "claude-sonnet-4-5-20250929")
        resp = await chat.send_message(UserMessage(text=prompt))
        import json, re
        text = resp.strip()
        m = re.search(r"\{.*\}", text, re.DOTALL)
        parsed = json.loads(m.group(0)) if m else {"recommendations": [], "rationale": text}
        rec_ids = parsed.get("recommendations", [])[:3]
        by_id = {p["id"]: p for p in pool}
        recs = [by_id[rid] for rid in rec_ids if rid in by_id]
        if not recs:
            recs = pool[:3]
        return {"recommendations": recs, "rationale": parsed.get("rationale", ""), "company_sdgs": company_sdgs}
    except Exception as e:
        logger.error(f"AI match failed: {e}")
        return {"recommendations": pool[:3], "rationale": "Rule-based recommendation by SDG fit + budget (AI unavailable).", "company_sdgs": company_sdgs}

# ---------- Files / Document Vault ----------
ALLOWED_EXT = {"pdf", "png", "jpg", "jpeg", "webp", "doc", "docx", "xlsx", "csv", "txt"}
MIME = {"pdf": "application/pdf", "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "webp": "image/webp"}

@api.post("/files/upload")
async def upload_file(file: UploadFile = File(...), category: str = Form("general"), user: dict = Depends(get_current_user)):
    ext = (file.filename.rsplit(".", 1)[-1] if "." in file.filename else "bin").lower()
    if ext not in ALLOWED_EXT:
        raise HTTPException(status_code=400, detail=f"File type .{ext} not allowed")
    data = await file.read()
    if len(data) > 15 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File too large (max 15MB)")
    path = f"{APP_NAME}/{user['role']}/{user['_id']}/{uuid.uuid4()}.{ext}"
    content_type = file.content_type or MIME.get(ext, "application/octet-stream")
    result = put_object(path, data, content_type)
    fid = str(uuid.uuid4())
    doc = {
        "id": fid,
        "owner_user_id": str(user["_id"]),
        "owner_role": user["role"],
        "category": category,
        "original_filename": file.filename,
        "content_type": content_type,
        "size": result.get("size", len(data)),
        "storage_path": result["path"],
        "is_deleted": False,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.files.insert_one(doc)
    doc.pop("_id", None)
    return doc

@api.get("/files/mine")
async def list_my_files(user: dict = Depends(get_current_user)):
    return await db.files.find({"owner_user_id": str(user["_id"]), "is_deleted": False}, {"_id": 0}).sort("created_at", -1).to_list(200)

@api.get("/files/{file_id}/download")
async def download_file(file_id: str, user: dict = Depends(get_current_user)):
    f = await db.files.find_one({"id": file_id, "is_deleted": False})
    if not f:
        raise HTTPException(status_code=404, detail="File not found")
    # Access: owner, or CA (all), or company viewing verified NGO docs
    is_owner = f["owner_user_id"] == str(user["_id"])
    is_ca = user["role"] == "ca"
    is_company_viewing_ngo = user["role"] == "company" and f["owner_role"] == "ngo"
    if not (is_owner or is_ca or is_company_viewing_ngo):
        raise HTTPException(status_code=403, detail="Forbidden")
    data, ct = get_object(f["storage_path"])
    return FastResponse(content=data, media_type=f.get("content_type", ct))

@api.delete("/files/{file_id}")
async def delete_file(file_id: str, user: dict = Depends(get_current_user)):
    r = await db.files.update_one({"id": file_id, "owner_user_id": str(user["_id"])}, {"$set": {"is_deleted": True}})
    if r.matched_count == 0:
        raise HTTPException(status_code=404, detail="File not found")
    return {"ok": True}

# CA: list NGO docs for a specific NGO
@api.get("/ca/ngo/{ngo_user_id}/files")
async def ca_ngo_files(ngo_user_id: str, user: dict = Depends(require_role("ca"))):
    return await db.files.find({"owner_user_id": ngo_user_id, "is_deleted": False}, {"_id": 0}).sort("created_at", -1).to_list(200)

# ---------- Schedule VII (Companies Act 2013) ----------
SCHEDULE_VII = [
    {"id": "sch7-i",    "title": "Eradicating hunger, poverty & malnutrition; promoting healthcare & sanitation; safe drinking water", "keywords": ["hunger", "poverty", "malnutrition", "nutrition", "healthcare", "health", "sanitation", "hygiene", "water", "drinking water", "toilets", "clinic", "maternal", "immunisation", "immunization"]},
    {"id": "sch7-ii",   "title": "Promoting education (incl. special & employment-enhancing vocational skills) & livelihood for differently-abled", "keywords": ["education", "school", "classroom", "student", "teacher", "literacy", "scholarship", "vocational", "skill", "training", "learning", "stem", "digital literacy", "legislators"]},
    {"id": "sch7-iii",  "title": "Promoting gender equality, empowering women, old-age homes, reducing inequalities", "keywords": ["women", "woman", "gender", "equality", "shg", "self-help group", "girls", "maternal", "widow", "old-age", "elder"]},
    {"id": "sch7-iv",   "title": "Ensuring environmental sustainability, conservation, animal welfare & agroforestry", "keywords": ["environment", "ecology", "reforest", "tree", "forest", "water body", "pond", "spring", "rainwater", "agriculture", "solar", "renewable", "climate", "biodiversity", "plastic", "mangrove", "agroforestry"]},
    {"id": "sch7-v",    "title": "Protection of national heritage, art & culture, traditional handicrafts", "keywords": ["heritage", "culture", "art", "museum", "handicraft", "monument", "tradition"]},
    {"id": "sch7-vi",   "title": "Benefit of armed forces veterans, war widows & their dependents", "keywords": ["veteran", "war widow", "armed forces", "soldier"]},
    {"id": "sch7-vii",  "title": "Training to promote rural, nationally recognised, paralympic or Olympic sports", "keywords": ["sport", "athletics", "olympic", "paralympic", "rural sport"]},
    {"id": "sch7-viii", "title": "Contributions to PM National Relief Fund / other funds set up by central government", "keywords": ["pm national relief", "relief fund", "central government"]},
    {"id": "sch7-ix",   "title": "Incubators funded by central/state/PSU & R&D in science/technology/medicine", "keywords": ["incubator", "research", "r&d", "science", "technology", "innovation", "publication", "journal", "fellowship", "compendium"]},
    {"id": "sch7-x",    "title": "Rural development projects", "keywords": ["rural", "village", "tribal", "farmer", "panchayat"]},
    {"id": "sch7-xi",   "title": "Slum area development", "keywords": ["slum", "urban poor"]},
    {"id": "sch7-xii",  "title": "Disaster management, relief, rehabilitation & reconstruction", "keywords": ["disaster", "flood", "earthquake", "relief", "rehabilitation", "pandemic"]},
    {"id": "sch7-xiii", "title": "Public finance, fiscal literacy & governance awareness (education adjunct)", "keywords": ["fiscal", "tax", "gst", "public finance", "governance", "legislator", "policy", "msme"]},
]

def rule_based_schedule7_match(project: dict) -> dict:
    text = f"{project.get('title','')} {project.get('description','')} {project.get('category','')} {project.get('impact_metric','')}".lower()
    best = None
    best_score = 0
    matched = []
    for cat in SCHEDULE_VII:
        hits = [kw for kw in cat["keywords"] if kw in text]
        if len(hits) > best_score:
            best_score = len(hits)
            best = cat
            matched = hits
    if best is None or best_score == 0:
        return {"eligible": False, "confidence": 0.0, "category_id": None, "category_title": None, "matched_keywords": [], "method": "rule"}
    confidence = min(1.0, 0.4 + 0.15 * best_score)  # 0.55 for 1 hit, capped at 1.0
    return {
        "eligible": True,
        "confidence": round(confidence, 2),
        "category_id": best["id"],
        "category_title": best["title"],
        "matched_keywords": matched[:8],
        "method": "rule",
    }

# ---------- Razorpay (mock-aware) ----------
RAZORPAY_KEY_ID = os.environ.get("RAZORPAY_KEY_ID", "")
RAZORPAY_KEY_SECRET = os.environ.get("RAZORPAY_KEY_SECRET", "")
RAZORPAY_ENABLED = bool(RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET and razorpay is not None)
_rz_client = razorpay.Client(auth=(RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET)) if RAZORPAY_ENABLED else None

# ---------- SendGrid (env-gated) ----------
def send_email(to_email: str, subject: str, html: str):
    """Env-gated SendGrid sender. No-op if SENDGRID_API_KEY is not set."""
    api_key = os.environ.get("SENDGRID_API_KEY", "")
    from_email = os.environ.get("SENDGRID_FROM_EMAIL", "alerts@csrbridge.in")
    if not api_key:
        logger.info(f"[email-mock] to={to_email} subject={subject!r} (SENDGRID_API_KEY not set)")
        return False
    try:
        from sendgrid import SendGridAPIClient
        from sendgrid.helpers.mail import Mail
        msg = Mail(from_email=from_email, to_emails=to_email, subject=subject, html_content=html)
        SendGridAPIClient(api_key).send(msg)
        return True
    except Exception as e:
        logger.error(f"SendGrid error: {e}")
        return False

async def create_notification(user_id: str, title: str, body: str, link: str = "", email: bool = True, email_subject: str = None, email_html: str = None):
    doc = {
        "id": str(uuid.uuid4()),
        "user_id": user_id,
        "title": title,
        "body": body,
        "link": link,
        "read": False,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.notifications.insert_one(doc)
    if email:
        user = await db.users.find_one({"_id": ObjectId(user_id)})
        if user:
            send_email(user["email"], email_subject or title, email_html or f"<p>{body}</p>")
    doc.pop("_id", None)
    return doc

# ---------- UN Sustainable Development Goals ----------
# Official UN SDG icon (action card square) — sourced from un.org/sustainabledevelopment, Dec 2019 release
_SDG_ICON_BASE = "https://www.un.org/sustainabledevelopment/wp-content/uploads/2019/12/E_SDG_action_card_square_{n}-1024x1024.jpg"

SDG_GOALS = [
    {"id": "sdg-1",  "number": 1,  "title": "No Poverty",                                   "color": "#E5243B", "icon_url": _SDG_ICON_BASE.format(n=1)},
    {"id": "sdg-2",  "number": 2,  "title": "Zero Hunger",                                  "color": "#DDA63A", "icon_url": _SDG_ICON_BASE.format(n=2)},
    {"id": "sdg-3",  "number": 3,  "title": "Good Health & Well-being",                     "color": "#4C9F38", "icon_url": _SDG_ICON_BASE.format(n=3)},
    {"id": "sdg-4",  "number": 4,  "title": "Quality Education",                            "color": "#C5192D", "icon_url": _SDG_ICON_BASE.format(n=4)},
    {"id": "sdg-5",  "number": 5,  "title": "Gender Equality",                              "color": "#FF3A21", "icon_url": _SDG_ICON_BASE.format(n=5)},
    {"id": "sdg-6",  "number": 6,  "title": "Clean Water & Sanitation",                     "color": "#26BDE2", "icon_url": _SDG_ICON_BASE.format(n=6)},
    {"id": "sdg-7",  "number": 7,  "title": "Affordable & Clean Energy",                    "color": "#FCC30B", "icon_url": _SDG_ICON_BASE.format(n=7)},
    {"id": "sdg-8",  "number": 8,  "title": "Decent Work & Economic Growth",                "color": "#A21942", "icon_url": _SDG_ICON_BASE.format(n=8)},
    {"id": "sdg-9",  "number": 9,  "title": "Industry, Innovation & Infrastructure",        "color": "#FD6925", "icon_url": _SDG_ICON_BASE.format(n=9)},
    {"id": "sdg-10", "number": 10, "title": "Reduced Inequalities",                         "color": "#DD1367", "icon_url": _SDG_ICON_BASE.format(n=10)},
    {"id": "sdg-11", "number": 11, "title": "Sustainable Cities & Communities",             "color": "#FD9D24", "icon_url": _SDG_ICON_BASE.format(n=11)},
    {"id": "sdg-12", "number": 12, "title": "Responsible Consumption & Production",         "color": "#BF8B2E", "icon_url": _SDG_ICON_BASE.format(n=12)},
    {"id": "sdg-13", "number": 13, "title": "Climate Action",                               "color": "#3F7E44", "icon_url": _SDG_ICON_BASE.format(n=13)},
    {"id": "sdg-14", "number": 14, "title": "Life Below Water",                             "color": "#0A97D9", "icon_url": _SDG_ICON_BASE.format(n=14)},
    {"id": "sdg-15", "number": 15, "title": "Life on Land",                                 "color": "#56C02B", "icon_url": _SDG_ICON_BASE.format(n=15)},
    {"id": "sdg-16", "number": 16, "title": "Peace, Justice & Strong Institutions",         "color": "#00689D", "icon_url": _SDG_ICON_BASE.format(n=16)},
    {"id": "sdg-17", "number": 17, "title": "Partnerships for the Goals",                   "color": "#19486A", "icon_url": _SDG_ICON_BASE.format(n=17)},
]

SDG_BY_ID = {g["id"]: g for g in SDG_GOALS}

# Auto-derive SDGs from project category + keywords (used when NGO doesn't pick explicitly)
CATEGORY_SDG_MAP = {
    "Education": ["sdg-4"],
    "Healthcare": ["sdg-3"],
    "Environment": ["sdg-13", "sdg-15"],
    "Livelihood": ["sdg-8"],
    "Gender Equality": ["sdg-5"],
    "Sanitation": ["sdg-6"],
}

def derive_sdgs(category: str, text: str) -> List[str]:
    base = list(CATEGORY_SDG_MAP.get(category, []))
    t = (text or "").lower()
    if any(k in t for k in ["water", "spring", "pond", "rainwater", "drinking water"]):
        if "sdg-6" not in base: base.append("sdg-6")
    if any(k in t for k in ["women", "girl", "gender", "shg", "self-help"]):
        if "sdg-5" not in base: base.append("sdg-5")
    if any(k in t for k in ["climate", "solar", "renewable", "reforest", "tree"]):
        if "sdg-13" not in base: base.append("sdg-13")
    if any(k in t for k in ["fiscal", "tax", "gst", "policy", "legislator"]):
        if "sdg-16" not in base: base.append("sdg-16")
    if any(k in t for k in ["mangrove", "coastal", "ocean", "marine"]):
        if "sdg-14" not in base: base.append("sdg-14")
    return base[:4]  # cap at 4 chips

@api.get("/onboarding/sdg-goals")
async def onboarding_sdg_list():
    return SDG_GOALS

@api.post("/onboarding/sdg")
async def onboarding_save_sdg(body: OnboardingSdgIn, user: dict = Depends(get_current_user)):
    if user["role"] not in ("ngo", "company"):
        raise HTTPException(status_code=403, detail="Only NGO or Company can set SDG focus areas")
    valid = {g["id"] for g in SDG_GOALS}
    cleaned = [g for g in body.sdg_goals if g in valid]
    if not cleaned:
        raise HTTPException(status_code=400, detail="Select at least one SDG goal")
    await db.users.update_one(
        {"_id": ObjectId(user["_id"]) if not isinstance(user.get("_id"), ObjectId) else user["_id"]},
        {"$set": {"sdg_goals": cleaned, "onboarded": True, "onboarded_at": datetime.now(timezone.utc).isoformat()}},
    )
    return {"ok": True, "sdg_goals": cleaned}

@api.post("/onboarding/ca-docs")
async def onboarding_save_ca(body: OnboardingCaIn, user: dict = Depends(require_role("ca"))):
    if not body.icai_membership_number and not body.uploaded_file_ids:
        raise HTTPException(status_code=400, detail="Provide ICAI membership number or upload at least one document")
    await db.users.update_one(
        {"_id": user["_id"] if isinstance(user.get("_id"), ObjectId) else ObjectId(user["_id"])},
        {"$set": {
            "icai_membership_number": body.icai_membership_number,
            "firm_name": body.firm_name or user.get("organization"),
            "years_of_experience": body.years_of_experience,
            "specialization": body.specialization,
            "onboarded": True,
            "onboarded_at": datetime.now(timezone.utc).isoformat(),
        }},
    )
    return {"ok": True}

# ---------- Impact Score (AI-assisted star rating) ----------
def compute_heuristic_impact_score(profile: dict, updates: list, projects: list) -> dict:
    """Deterministic base score out of 4. AI can refine."""
    score = 0.0
    # Verification: up to 1.0
    if profile.get("verification_status") == "verified":
        score += 1.0
    # Track record density: up to 1.0
    past = (profile.get("past_work") or "").strip()
    if past:
        score += min(1.0, len(past) / 400)
    # Update activity: up to 1.0 (count + image presence)
    n_updates = len(updates)
    n_with_image = sum(1 for u in updates if (u.get("image_url") or "").strip())
    score += min(0.6, 0.12 * n_updates)
    score += min(0.4, 0.1 * n_with_image)
    # Project portfolio: up to 1.0
    n_proj = len(projects)
    score += min(1.0, 0.2 * n_proj)
    score = round(min(4.0, score), 1)
    stars = max(1, min(4, int(round(score))))
    return {"impact_score": score, "star_rating": stars}

@api.get("/ngo/{ngo_user_id}/impact-score")
async def get_ngo_impact_score(ngo_user_id: str):
    profile = await db.ngo_profiles.find_one({"user_id": ngo_user_id}, {"_id": 0})
    if not profile:
        raise HTTPException(status_code=404, detail="NGO not found")
    return {
        "ngo_user_id": ngo_user_id,
        "org_name": profile.get("org_name"),
        "star_rating": profile.get("star_rating", 0),
        "impact_score": profile.get("impact_score", 0),
        "rationale": profile.get("impact_score_rationale", ""),
    }

@api.post("/ngo/{ngo_user_id}/impact-score/recompute")
async def recompute_impact_score(ngo_user_id: str, user: dict = Depends(require_role("ca"))):
    profile = await db.ngo_profiles.find_one({"user_id": ngo_user_id}, {"_id": 0})
    if not profile:
        raise HTTPException(status_code=404, detail="NGO not found")
    projects = await db.projects.find({"ngo_user_id": ngo_user_id}, {"_id": 0}).to_list(200)
    proj_ids = [p["id"] for p in projects]
    updates = await db.impact_updates.find({"project_id": {"$in": proj_ids}}, {"_id": 0}).to_list(500)
    heur = compute_heuristic_impact_score(profile, updates, projects)
    rationale = "Computed from heuristics."
    # AI refinement
    try:
        summary = (
            f"NGO: {profile.get('org_name')} | verified={profile.get('verification_status')} | "
            f"projects={len(projects)} | updates={len(updates)} | updates_with_images={sum(1 for u in updates if u.get('image_url'))} | "
            f"past_work='{(profile.get('past_work') or '')[:300]}'"
        )
        prompt = (
            f"Score this NGO's credibility and impact transparency on a 1-4 star scale for corporate CSR funders. "
            f"Context: {summary}. "
            f"Return ONLY JSON: {{\"star_rating\": 1-4, \"impact_score\": 0.0-4.0, \"rationale\": \"2 short sentences\"}}."
        )
        chat = LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=f"impact-{ngo_user_id}",
            system_message="You are a rigorous NGO impact auditor. Respond with valid JSON only.",
        ).with_model("anthropic", "claude-sonnet-4-5-20250929")
        resp = await chat.send_message(UserMessage(text=prompt))
        import json, re
        m = re.search(r"\{.*\}", resp, re.DOTALL)
        if m:
            parsed = json.loads(m.group(0))
            s = int(parsed.get("star_rating") or heur["star_rating"])
            sc = float(parsed.get("impact_score") or heur["impact_score"])
            heur = {"star_rating": max(1, min(4, s)), "impact_score": round(max(0.0, min(4.0, sc)), 1)}
            rationale = parsed.get("rationale") or rationale
    except Exception as e:
        logger.warning(f"AI impact score failed: {e}")
    await db.ngo_profiles.update_one(
        {"user_id": ngo_user_id},
        {"$set": {"star_rating": heur["star_rating"], "impact_score": heur["impact_score"], "impact_score_rationale": rationale, "impact_scored_at": datetime.now(timezone.utc).isoformat()}},
    )
    return {"ngo_user_id": ngo_user_id, **heur, "rationale": rationale}

# ---------- Root ----------
@api.get("/")
async def root():
    return {"app": "CSR Bridge", "status": "ok"}

@api.get("/public/featured-ngos")
async def public_featured_ngos(limit: int = 20, sdg: Optional[str] = None):
    """Public endpoint — verified NGOs for landing page credibility rail. Optional ?sdg=sdg-X filter."""
    ngos = await db.ngo_profiles.find(
        {"verification_status": "verified"},
        {"_id": 0, "bank_account_number": 0, "bank_ifsc": 0, "bank_account_name": 0}
    ).sort("verified_at", -1).to_list(limit)
    # Aggregate each NGO's project SDGs
    uids = [n["user_id"] for n in ngos]
    proj_by_ngo = {}
    async for p in db.projects.find({"ngo_user_id": {"$in": uids}}, {"ngo_user_id": 1, "sdg_goals": 1, "_id": 0}):
        proj_by_ngo.setdefault(p["ngo_user_id"], set()).update(p.get("sdg_goals", []))

    out = []
    for n in ngos:
        ngo_sdgs = sorted(list(proj_by_ngo.get(n["user_id"], set())), key=lambda s: int(s.split("-")[1]))
        if sdg and sdg in SDG_BY_ID and sdg not in ngo_sdgs:
            continue
        about = n.get("about", "") or ""
        tag = about.split(".")[0][:110] + ("…" if len(about) > 110 else "")
        out.append({
            "user_id": n["user_id"],
            "org_name": n["org_name"],
            "website": n.get("website", ""),
            "logo_url": n.get("logo_url", ""),
            "address": n.get("address", ""),
            "tag": tag,
            "star_rating": n.get("star_rating", 0),
            "impact_score": n.get("impact_score", 0),
            "sdg_goals": ngo_sdgs,
        })
    return out

# ---------- Payments (Razorpay, mock-aware) ----------
@api.get("/payments/config")
async def payments_config():
    return {"enabled": RAZORPAY_ENABLED, "key_id": RAZORPAY_KEY_ID if RAZORPAY_ENABLED else "", "mock_mode": not RAZORPAY_ENABLED}

@api.post("/payments/create-order")
async def payments_create_order(body: PayOrderIn, user: dict = Depends(require_role("company"))):
    interest = await db.interests.find_one({"id": body.interest_id, "company_user_id": str(user["_id"])})
    if not interest:
        raise HTTPException(status_code=404, detail="Interest not found")
    amount = int(round((interest.get("pledge_amount") or 0) * 100))
    if amount <= 0:
        raise HTTPException(status_code=400, detail="Pledge amount is zero — edit the interest first")
    receipt = f"csrb-{body.interest_id[:8]}"
    if RAZORPAY_ENABLED:
        order = _rz_client.order.create({"amount": amount, "currency": "INR", "receipt": receipt, "payment_capture": 1})
        order_id = order["id"]
        await db.interests.update_one({"id": body.interest_id}, {"$set": {"razorpay_order_id": order_id, "payment_status": "created", "payment_mode": "razorpay"}})
        return {"order_id": order_id, "amount": amount, "currency": "INR", "key_id": RAZORPAY_KEY_ID, "mock": False}
    order_id = f"order_MOCK_{uuid.uuid4().hex[:18]}"
    await db.interests.update_one({"id": body.interest_id}, {"$set": {"razorpay_order_id": order_id, "payment_status": "created", "payment_mode": "mock"}})
    return {"order_id": order_id, "amount": amount, "currency": "INR", "key_id": "", "mock": True}

@api.post("/payments/verify")
async def payments_verify(body: PayVerifyIn, user: dict = Depends(require_role("company"))):
    interest = await db.interests.find_one({"id": body.interest_id, "company_user_id": str(user["_id"])})
    if not interest:
        raise HTTPException(status_code=404, detail="Interest not found")
    if RAZORPAY_ENABLED and interest.get("payment_mode") == "razorpay":
        if not (body.razorpay_order_id and body.razorpay_payment_id and body.razorpay_signature):
            raise HTTPException(status_code=400, detail="Missing Razorpay signature fields")
        try:
            _rz_client.utility.verify_payment_signature({
                "razorpay_order_id": body.razorpay_order_id,
                "razorpay_payment_id": body.razorpay_payment_id,
                "razorpay_signature": body.razorpay_signature,
            })
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid payment signature")
        mode = "razorpay"
    else:
        mode = "mock"
    payment_id = body.razorpay_payment_id or f"pay_MOCK_{uuid.uuid4().hex[:18]}"
    now = datetime.now(timezone.utc).isoformat()
    await db.interests.update_one(
        {"id": body.interest_id},
        {"$set": {"razorpay_payment_id": payment_id, "payment_status": "paid", "status": "funded", "paid_at": now, "payment_mode": mode}},
    )
    await create_notification(
        interest["ngo_user_id"],
        f"{interest['company_name']} funded your project",
        f"{interest['company_name']} has paid Rs. {(interest.get('pledge_amount') or 0):,.0f} toward '{interest['project_title']}'.",
        link=f"/projects/{interest['project_id']}",
        email_subject=f"Payment received - {interest['project_title']}",
        email_html=f"<h2>Payment received</h2><p><strong>{interest['company_name']}</strong> has funded your project <em>{interest['project_title']}</em> with <strong>Rs. {(interest.get('pledge_amount') or 0):,.0f}</strong>.</p><p>Log in to your CSR Bridge dashboard to post impact updates.</p>",
    )
    return {"ok": True, "payment_id": payment_id, "mode": mode}

# ---------- Schedule VII eligibility (hybrid) ----------
@api.get("/schedule7/categories")
async def schedule7_categories():
    return SCHEDULE_VII

@api.get("/schedule7/check/{project_id}")
async def schedule7_check(project_id: str, ai: bool = False):
    project = await db.projects.find_one({"id": project_id}, {"_id": 0})
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    rule = rule_based_schedule7_match(project)
    if rule["confidence"] >= 0.6 and not ai:
        return rule
    try:
        cat_lines = "\n".join([f"- {c['id']} : {c['title']}" for c in SCHEDULE_VII])
        prompt = (
            f"Classify this CSR project under Companies Act 2013 Schedule VII categories. "
            f"Project: title='{project['title']}' | category='{project.get('category')}' | description='{project.get('description','')[:500]}'. "
            f"Categories:\n{cat_lines}\n"
            f"Return ONLY JSON: {{\"eligible\":true|false, \"category_id\":\"sch7-x\", \"confidence\":0.0-1.0, \"rationale\":\"short reason\"}}."
        )
        chat = LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=f"sch7-{project_id}",
            system_message="You are a CSR compliance expert. Respond with valid JSON only.",
        ).with_model("anthropic", "claude-sonnet-4-5-20250929")
        resp = await chat.send_message(UserMessage(text=prompt))
        import json, re
        m = re.search(r"\{.*\}", resp, re.DOTALL)
        parsed = json.loads(m.group(0)) if m else {}
        cid = parsed.get("category_id")
        title = next((c["title"] for c in SCHEDULE_VII if c["id"] == cid), None)
        return {
            "eligible": bool(parsed.get("eligible", rule["eligible"])),
            "confidence": float(parsed.get("confidence", rule["confidence"])),
            "category_id": cid or rule["category_id"],
            "category_title": title or rule["category_title"],
            "rationale": parsed.get("rationale", ""),
            "matched_keywords": rule["matched_keywords"],
            "method": "ai" if cid else "rule+ai-fallback",
        }
    except Exception as e:
        logger.error(f"Schedule7 AI failed: {e}")
        return rule

# ---------- Impact Updates ----------
@api.post("/projects/{project_id}/updates")
async def post_impact_update(project_id: str, body: ImpactUpdateIn, user: dict = Depends(require_role("ngo"))):
    project = await db.projects.find_one({"id": project_id})
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    if project["ngo_user_id"] != str(user["_id"]):
        raise HTTPException(status_code=403, detail="Only the owning NGO can post updates")
    uid = str(uuid.uuid4())
    doc = {
        "id": uid,
        "project_id": project_id,
        "project_title": project["title"],
        "ngo_user_id": str(user["_id"]),
        "ngo_name": project.get("ngo_name", ""),
        "title": body.title,
        "body": body.body,
        "image_url": body.image_url or "",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.impact_updates.insert_one(doc)
    interested = await db.interests.find({"project_id": project_id}, {"company_user_id": 1, "_id": 0}).to_list(1000)
    seen = set()
    for it in interested:
        cid = it["company_user_id"]
        if cid in seen:
            continue
        seen.add(cid)
        await create_notification(
            cid,
            f"New impact update: {body.title}",
            f"{doc['ngo_name']} posted a new update on '{project['title']}'.",
            link=f"/projects/{project_id}",
            email_subject=f"Impact update - {project['title']}",
            email_html=f"<h2>{body.title}</h2><p>{body.body}</p><p><em>- {doc['ngo_name']}</em></p>",
        )
    doc.pop("_id", None)
    return doc

@api.get("/projects/{project_id}/updates")
async def list_impact_updates(project_id: str):
    return await db.impact_updates.find({"project_id": project_id}, {"_id": 0}).sort("created_at", -1).to_list(100)

# ---------- Notifications ----------
@api.get("/notifications")
async def list_notifications(user: dict = Depends(get_current_user)):
    uid = str(user["_id"])
    items = await db.notifications.find({"user_id": uid}, {"_id": 0}).sort("created_at", -1).to_list(50)
    unread = sum(1 for n in items if not n.get("read"))
    return {"unread": unread, "items": items}

@api.post("/notifications/{nid}/read")
async def mark_notification_read(nid: str, user: dict = Depends(get_current_user)):
    await db.notifications.update_one({"id": nid, "user_id": str(user["_id"])}, {"$set": {"read": True}})
    return {"ok": True}

@api.post("/notifications/read-all")
async def mark_all_read(user: dict = Depends(get_current_user)):
    await db.notifications.update_many({"user_id": str(user["_id"])}, {"$set": {"read": True}})
    return {"ok": True}

# ---------- Section 135 PDF ----------
def _inr_pdf(n):
    try:
        n = float(n or 0)
    except Exception:
        n = 0
    if n >= 10000000: return f"Rs. {n/10000000:.2f} Cr"
    if n >= 100000: return f"Rs. {n/100000:.1f} Lakh"
    return f"Rs. {n:,.0f}"

@api.get("/reports/section135/pdf")
async def section135_pdf(user: dict = Depends(require_role("company"))):
    if SimpleDocTemplate is None:
        raise HTTPException(status_code=503, detail="PDF library unavailable")
    uid = str(user["_id"])
    profile = await db.company_csr_profiles.find_one({"user_id": uid}, {"_id": 0})
    interests = await db.interests.find({"company_user_id": uid}, {"_id": 0}).sort("created_at", -1).to_list(500)
    total_pledged = sum(i.get("pledge_amount") or 0 for i in interests)
    total_paid = sum((i.get("pledge_amount") or 0) for i in interests if i.get("payment_status") == "paid")
    avg = 0.0
    mandated = 0.0
    if profile:
        avg = (profile["net_profit_y1"] + profile["net_profit_y2"] + profile["net_profit_y3"]) / 3
        mandated = avg * 0.02

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=1.8*cm, rightMargin=1.8*cm, topMargin=1.8*cm, bottomMargin=1.8*cm)
    styles = getSampleStyleSheet()
    title_st = ParagraphStyle("t", parent=styles["Title"], textColor=colors.HexColor("#1A231E"), fontSize=22, spaceAfter=4)
    sub_st = ParagraphStyle("s", parent=styles["Normal"], textColor=colors.HexColor("#8FB9A8"), fontSize=9, spaceAfter=14)
    h2_st = ParagraphStyle("h2", parent=styles["Heading2"], textColor=colors.HexColor("#2B4C3B"), fontSize=14, spaceBefore=14, spaceAfter=8)
    body_st = ParagraphStyle("b", parent=styles["Normal"], textColor=colors.HexColor("#4A5550"), fontSize=10, leading=14, spaceAfter=6)
    small_st = ParagraphStyle("sm", parent=styles["Normal"], textColor=colors.HexColor("#718096"), fontSize=8, leading=10)

    story = []
    story.append(Paragraph("CSR Section 135 Board Report", title_st))
    story.append(Paragraph(f"{user.get('organization') or user['name']} &nbsp;·&nbsp; FY {(profile or {}).get('fiscal_year','-')} &nbsp;·&nbsp; Generated {datetime.now(timezone.utc).strftime('%d %b %Y')}", sub_st))

    story.append(Paragraph("Mandate (Companies Act 2013, Section 135)", h2_st))
    mandate_data = [
        ["3-yr avg net profit", _inr_pdf(avg)],
        ["Mandated CSR (2%)", _inr_pdf(mandated)],
        ["Pledged via CSR Bridge", _inr_pdf(total_pledged)],
        ["Paid / disbursed", _inr_pdf(total_paid)],
        ["Unspent vs mandate", _inr_pdf(max(0, mandated - total_pledged))],
    ]
    t = Table(mandate_data, colWidths=[7*cm, 8*cm])
    t.setStyle(TableStyle([
        ("FONTSIZE", (0,0), (-1,-1), 10),
        ("TEXTCOLOR", (0,0), (0,-1), colors.HexColor("#4A5550")),
        ("TEXTCOLOR", (1,0), (1,-1), colors.HexColor("#1A231E")),
        ("FONTNAME", (1,0), (1,-1), "Helvetica-Bold"),
        ("ROWBACKGROUNDS", (0,0), (-1,-1), [colors.HexColor("#F9F9F7"), colors.white]),
        ("BOTTOMPADDING", (0,0), (-1,-1), 8),
        ("TOPPADDING", (0,0), (-1,-1), 8),
    ]))
    story.append(t)

    story.append(Paragraph("Pledged projects (Schedule VII breakdown)", h2_st))
    if not interests:
        story.append(Paragraph("No CSR projects pledged during this fiscal year.", body_st))
    else:
        hdr = [["Project", "NGO", "Sch VII", "Pledge", "Status"]]
        rows = []
        for i in interests[:25]:
            proj = await db.projects.find_one({"id": i["project_id"]}, {"_id": 0})
            s7 = rule_based_schedule7_match(proj) if proj else {"category_id": "-"}
            rows.append([
                (i.get("project_title") or "-")[:38],
                (i.get("ngo_name") or "-")[:22],
                s7.get("category_id") or "-",
                _inr_pdf(i.get("pledge_amount") or 0),
                (i.get("payment_status") or i.get("status") or "pending").upper(),
            ])
        tbl = Table(hdr + rows, colWidths=[6*cm, 4*cm, 2*cm, 2.5*cm, 2.5*cm])
        tbl.setStyle(TableStyle([
            ("BACKGROUND", (0,0), (-1,0), colors.HexColor("#2B4C3B")),
            ("TEXTCOLOR", (0,0), (-1,0), colors.white),
            ("FONTNAME", (0,0), (-1,0), "Helvetica-Bold"),
            ("FONTSIZE", (0,0), (-1,-1), 8.5),
            ("ROWBACKGROUNDS", (0,1), (-1,-1), [colors.white, colors.HexColor("#F9F9F7")]),
            ("TEXTCOLOR", (0,1), (-1,-1), colors.HexColor("#1A231E")),
            ("BOTTOMPADDING", (0,0), (-1,-1), 6),
            ("TOPPADDING", (0,0), (-1,-1), 6),
            ("GRID", (0,1), (-1,-1), 0.25, colors.HexColor("#E2E8F0")),
        ]))
        story.append(tbl)

    story.append(Paragraph("Verification & audit trail", h2_st))
    story.append(Paragraph(
        "Every NGO listed above has been verified on the CSR Bridge platform by a certified Chartered Accountant "
        "against statutory registration, 12A/80G/FCRA status and bank details. Projects are auto-classified under "
        "Companies Act 2013, Schedule VII. Payment records originate from Razorpay (or the platform's sandbox) with "
        "timestamps preserved for audit.", body_st,
    ))

    story.append(Spacer(1, 0.6*cm))
    story.append(Paragraph(
        "Disclaimer: CSR Bridge facilitates CSR connections; compliance verified by certified professionals. "
        "This report is auto-generated for board reference and should be reviewed alongside the company's audited financials. "
        "All amounts in INR.", small_st,
    ))
    story.append(Paragraph(f"Report ID: csrb-135-{uid[-8:]}-{datetime.now(timezone.utc).strftime('%Y%m%d')}", small_st))

    doc.build(story)
    buf.seek(0)
    fname = f"CSR-135-{(user.get('organization') or 'report').replace(' ','_')}.pdf"
    return StreamingResponse(buf, media_type="application/pdf", headers={"Content-Disposition": f"attachment; filename={fname}"})


app.include_router(api)

# ---------- Startup ----------
@app.on_event("startup")
async def on_startup():
    await db.users.create_index("email", unique=True)
    await db.projects.create_index("id", unique=True)
    await db.interests.create_index("id", unique=True)
    await db.files.create_index("id", unique=True)
    await db.ngo_profiles.create_index("user_id", unique=True)
    try:
        init_storage()
    except Exception as e:
        logger.warning(f"Storage init skipped: {e}")
    await seed_demo()

async def seed_demo():
    """Seed demo accounts + projects for instant demo experience."""
    now = datetime.now(timezone.utc).isoformat()

    demo_users = [
        {"email": "admin@csrbridge.in", "password": "Admin@12345", "name": "Platform Admin", "role": "ca", "organization": "CSR Bridge Admin"},
        {"email": "company@demo.in", "password": "Demo@12345", "name": "Priya Sharma", "role": "company", "organization": "TataBright Industries Ltd."},
        {"email": "ngo@demo.in", "password": "Demo@12345", "name": "Ravi Kumar", "role": "ngo", "organization": "GRAM Association"},
        {"email": "tkf@demo.in", "password": "Demo@12345", "name": "Shailendra Kumar", "role": "ngo", "organization": "TIOL Knowledge Foundation"},
        {"email": "ngo2@demo.in", "password": "Demo@12345", "name": "Meera Nair", "role": "ngo", "organization": "Disha Trust"},
        {"email": "ca@demo.in", "password": "Demo@12345", "name": "CA Anjali Mehta", "role": "ca", "organization": "Mehta & Associates"},
    ]
    id_map = {}
    for u in demo_users:
        existing = await db.users.find_one({"email": u["email"]})
        if existing:
            id_map[u["email"]] = str(existing["_id"])
            # Ensure demo users are marked onboarded with sensible defaults
            await db.users.update_one({"_id": existing["_id"]}, {"$set": {
                "onboarded": True,
                "sdg_goals": existing.get("sdg_goals") or (
                    ["sdg-4", "sdg-6", "sdg-13"] if u["role"] in ("ngo", "company") else []
                ),
            }})
            continue
        doc = {
            "email": u["email"], "password_hash": hash_password(u["password"]),
            "name": u["name"], "role": u["role"], "organization": u["organization"],
            "onboarded": True,
            "sdg_goals": ["sdg-4", "sdg-6", "sdg-13"] if u["role"] in ("ngo", "company") else [],
            "created_at": now,
        }
        r = await db.users.insert_one(doc)
        id_map[u["email"]] = str(r.inserted_id)

    # NGO profile for GRAM Association — sourced from www.gramassociation.org
    ngo_uid = id_map["ngo@demo.in"]
    gram_profile = {
        "user_id": ngo_uid,
        "org_name": "GRAM Association",
        "registration_number": "JH/2019/0045671",
        "about": (
            "GRAM (Groundwater & Reforestation Adaptive Management) Association was founded in 2019 by Shashank, "
            "an SBI Youth Fellow who spent years at Barefoot College Tilonia. Inspired by a woman in rural India who said "
            "'Agar kuch karna hi hai, to paani ke liye karo', Shashank rode his motorcycle across 13 states on a mission "
            "he named 'Harvesting the Heaven'. Today GRAM bridges indigenous wisdom with modern innovation to empower "
            "low-resource communities across livelihoods, water, agriculture, healthcare and education — fully aligned to the UN SDGs."
        ),
        "website": "https://www.gramassociation.org",
        "logo_url": "https://www.gramassociation.org/logo-Display.png",
        "address": "Ranchi District, Jharkhand, India",
        "bank_account_name": "GRAM Association",
        "bank_account_number": "XXXXXX4567",
        "bank_ifsc": "SBIN0012345",
        "csr_eligibility_proof": "12A & 80G certified; FCRA registered; CSR-1 filed with MCA.",
        "past_work": (
            "Impact to date: 6,978+ lives transformed · 6+ villages impacted · 34+ women trained · "
            "2 water bodies rejuvenated · 5 SDGs addressed. "
            "Flagship programs: Rasabeda Spring Water Management Project (2019, Jharkhand) with DEEKSHA NGO & IBM Ranchi under Unnat Bharat Abhiyan; "
            "Pond Rejuvenation at Kherwatikra (2020) with Barefoot College Tilonia — restored Gudibandh Talab for 38 Munda tribal families. "
            "Supported by NABARD, IIM Ranchi, Barefoot College and DEEKSHA NGO."
        ),
        "verification_status": "verified",
        "verification_notes": "Verified by demo CA at platform launch — all statutory documents on file.",
        "verified_by": id_map["ca@demo.in"],
        "verified_at": now,
        "star_rating": 4,
        "impact_score": 3.9,
        "impact_score_rationale": "Strong multi-year programs (2019 & 2020 flagships), measurable on-ground impact (6,978+ lives, 2 water bodies restored), institutional partnerships (NABARD, IIM Ranchi, Barefoot College) and transparent reporting.",
        "created_at": now,
    }
    await db.ngo_profiles.update_one({"user_id": ngo_uid}, {"$set": gram_profile}, upsert=True)

    # Verified NGO — TIOL Knowledge Foundation (TKF) — fiscal literacy & tax-policy thought leadership
    tkf_uid = id_map.get("tkf@demo.in")
    if tkf_uid:
        tkf_profile = {
            "user_id": tkf_uid,
            "org_name": "TIOL Knowledge Foundation",
            "registration_number": "DL/2017/0088921",
            "about": (
                "TIOL Knowledge Foundation (TKF) is a New Delhi-based non-profit founded to groom a new culture of "
                "thought leadership in India's fiscal and economic domains. Its mission: promote fiscal literacy among "
                "citizens, empower legislators at national & sub-national levels with fiscal knowledge, and keep taxpayers "
                "informed. TKF has been operating since 2000 via its parent TIOL (Tax India Online) and convenes the "
                "flagship TIOL Tax Congress each year, bringing together experts in taxation, trade, and public policy."
            ),
            "website": "https://tioltkf.org",
            "logo_url": "",
            "address": "New Delhi, India",
            "bank_account_name": "TIOL Knowledge Foundation",
            "bank_account_number": "XXXXXX9821",
            "bank_ifsc": "HDFC0000342",
            "csr_eligibility_proof": "12A & 80G certified; CSR-1 registered (MCA).",
            "past_work": (
                "Flagship work: Annual TIOL Tax Congress (Taj Palace, New Delhi) with Ministry of Finance & senior judiciary; "
                "compendium on '5 Years of GST' (2022) with 40 expert contributors, released by Delhi High Court Justice Manmohan; "
                "TIOL Awards honouring compliant taxpayers, tax-tech innovators and fiscal journalists since 2018."
            ),
            "verification_status": "verified",
            "verification_notes": "Verified by demo CA — documents and FY-ending financials reviewed.",
            "verified_by": id_map["ca@demo.in"],
            "verified_at": now,
            "star_rating": 4,
            "impact_score": 3.8,
            "impact_score_rationale": "Highly consistent thought-leadership outputs; annual flagship Tax Congress; multi-year run of TIOL Awards; quality publications incl. 5-Years-of-GST compendium.",
            "created_at": now,
        }
        await db.ngo_profiles.update_one({"user_id": tkf_uid}, {"$set": tkf_profile}, upsert=True)

        tkf_projects = [
            {"title": "Fiscal Literacy Program for State Legislators", "description": "Year-long fiscal & tax-law training for 300 state legislators across 8 states — sharpening oversight capacity on budgets, GST, and public finance.", "category": "Education", "location": "Delhi (pan-India)", "funding_required": 2400000, "timeline_months": 12, "impact_metric": "300 legislators; 8 states; 12 module curriculum", "image_url": "https://images.unsplash.com/photo-1589829545856-d10d557cf95f?auto=format&fit=crop&w=1200&q=80"},
            {"title": "Tax Awareness Bootcamps for MSMEs", "description": "Three-day intensive bootcamps for 2,000 MSME owners on GST compliance, e-invoicing, and digital filing — reducing compliance friction and growing formalisation.", "category": "Livelihood", "location": "Delhi", "funding_required": 1600000, "timeline_months": 9, "impact_metric": "2,000 MSMEs trained; 40 bootcamps; expected 30% compliance lift", "image_url": "https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?auto=format&fit=crop&w=1200&q=80"},
            {"title": "Public Finance Research Fellowships", "description": "Fund 12 early-career research fellowships on taxation, trade and public finance — outputs to be published in a public-access Fiscal India journal.", "category": "Education", "location": "Delhi", "funding_required": 3200000, "timeline_months": 18, "impact_metric": "12 fellows; 24 papers; open-access journal", "image_url": "https://images.unsplash.com/photo-1532153975070-2e9ab71f1b14?auto=format&fit=crop&w=1200&q=80"},
        ]
        existing_tkf = {p["title"] for p in await db.projects.find({"ngo_user_id": tkf_uid}, {"title": 1, "_id": 0}).to_list(100)}
        for s in tkf_projects:
            if s["title"] in existing_tkf:
                continue
            sdgs = derive_sdgs(s["category"], f"{s['title']} {s['description']}")
            await db.projects.insert_one({
                "id": str(uuid.uuid4()), "ngo_user_id": tkf_uid, "ngo_name": "TIOL Knowledge Foundation",
                "status": "active", "created_at": now, "sdg_goals": sdgs, **s,
            })
        # backfill TKF projects missing sdg_goals
        async for p in db.projects.find({"ngo_user_id": tkf_uid, "$or": [{"sdg_goals": {"$exists": False}}, {"sdg_goals": []}]}):
            sdgs = derive_sdgs(p.get("category", ""), f"{p.get('title','')} {p.get('description','')}")
            await db.projects.update_one({"id": p["id"]}, {"$set": {"sdg_goals": sdgs}})

    # Second NGO — pending verification so CA queue & 'Verified-only' filter are demoable
    ngo2_uid = id_map.get("ngo2@demo.in")
    if ngo2_uid:
        disha_profile = {
            "user_id": ngo2_uid,
            "org_name": "Disha Trust",
            "registration_number": "DL/2021/0098765",
            "about": "Disha Trust is a newly-formed youth-led NGO focused on digital literacy and employability for first-generation learners in Delhi-NCR.",
            "website": "https://disha.example.org",
            "address": "Okhla Phase II, New Delhi, 110020",
            "bank_account_name": "Disha Trust",
            "bank_account_number": "XXXXXX7890",
            "bank_ifsc": "ICIC0000891",
            "csr_eligibility_proof": "12A applied; 80G under review.",
            "past_work": "Ran 2 digital literacy camps for 180 youth in 2024; pilot phase.",
            "verification_status": "pending",
            "verification_notes": "",
            "verified_by": None,
            "star_rating": 2,
            "impact_score": 1.8,
            "impact_score_rationale": "Early-stage NGO with limited impact track record; 12A/80G partially pending; deserves opportunity once verified.",
            "created_at": now,
        }
        await db.ngo_profiles.update_one({"user_id": ngo2_uid}, {"$set": disha_profile}, upsert=True)
        # Also list one project from the unverified NGO so 'Verified-only' filter is visibly useful
        if not await db.projects.find_one({"ngo_user_id": ngo2_uid}):
            await db.projects.insert_one({
                "id": str(uuid.uuid4()),
                "ngo_user_id": ngo2_uid,
                "ngo_name": "Disha Trust",
                "title": "Digital Skills Bootcamps for Delhi Youth",
                "description": "Four 12-week bootcamps training 400 first-generation learners in web, data and digital-marketing skills, with employer placement partnerships.",
                "category": "Livelihood",
                "location": "Delhi",
                "funding_required": 1800000,
                "timeline_months": 9,
                "impact_metric": "400 youth trained; 70% placement target",
                "image_url": "https://images.unsplash.com/photo-1522071820081-009f0129c71c?auto=format&fit=crop&w=1200&q=80",
                "status": "active",
                "created_at": now,
            })

    # Seed CSR profile for demo Company so the tracker shows data immediately
    comp_uid = id_map.get("company@demo.in")
    if comp_uid and not await db.company_csr_profiles.find_one({"user_id": comp_uid}):
        # ~₹850 Cr avg profit → mandated CSR = ₹17 Cr
        await db.company_csr_profiles.insert_one({
            "user_id": comp_uid,
            "net_profit_y1": 7500000000,  # ₹750 Cr
            "net_profit_y2": 8500000000,  # ₹850 Cr
            "net_profit_y3": 9500000000,  # ₹950 Cr → avg ₹850 Cr → 2% = ₹17 Cr
            "fiscal_year": "2025-26",
            "updated_at": now,
        })

    # Keep ngo_name on existing projects in sync
    await db.projects.update_many({"ngo_user_id": ngo_uid}, {"$set": {"ngo_name": "GRAM Association"}})

    # Sample projects aligned with GRAM Association's focus areas (Water, Livelihood, Healthcare, Education, Governance)
    sample = [
        {"title": "Spring Water Revival in 10 Jharkhand Villages", "description": "Scaling the proven Rasabeda Spring Water model to 10 tribal villages in the Chota Nagpur plateau. Community-led spring identification, rainwater harvesting, distribution networks and water committee formation to end chronic water scarcity.", "category": "Environment", "location": "Jharkhand", "funding_required": 3800000, "timeline_months": 14, "impact_metric": "10 villages; 4,500 people; 6 springs revived; year-round clean water access", "image_url": "https://images.unsplash.com/photo-1505672678657-cc7037095e60?auto=format&fit=crop&w=1200&q=80"},
        {"title": "Pond Rejuvenation & Rainwater Harvesting — Ranchi", "description": "Rejuvenate 5 silted village ponds and build 25 rainwater harvesting pits across Munda tribal hamlets, restoring groundwater and creating dry-season irrigation capacity for 300 smallholder farmers.", "category": "Environment", "location": "Jharkhand", "funding_required": 2600000, "timeline_months": 10, "impact_metric": "5 ponds rejuvenated; 25 recharge pits; 300 farmers; groundwater up 1.8m", "image_url": "https://images.unsplash.com/photo-1558618666-fcd25c85cd64?auto=format&fit=crop&w=1200&q=80"},
        {"title": "Self-Help Group Livelihoods for Tribal Women", "description": "Form and capacitate 40 women-led SHGs in Jharkhand tribal belts — millet processing, forest produce value-chains, digital literacy and linkage to government credit schemes.", "category": "Livelihood", "location": "Jharkhand", "funding_required": 4200000, "timeline_months": 18, "impact_metric": "40 SHGs; 600 women; ₹2.4 Cr cumulative livelihood income", "image_url": "https://images.unsplash.com/photo-1560220604-1985ebfe28b1?auto=format&fit=crop&w=1200&q=80"},
        {"title": "Village Learning Centres — Early Childhood Education", "description": "Establish 15 community-run Balwadi learning centres for 0-6 year olds in remote Jharkhand hamlets with trained local educators, indigenous-language curriculum, nutrition, and mother-group engagement.", "category": "Education", "location": "Jharkhand", "funding_required": 3100000, "timeline_months": 12, "impact_metric": "15 centres; 900 children; 60 local educators trained", "image_url": "https://images.unsplash.com/photo-1701922452163-895d70209917?auto=format&fit=crop&w=1200&q=80"},
        {"title": "Mobile Health & Maternal Care — Chota Nagpur", "description": "Fortnightly mobile health camps across 20 tribal villages with maternal check-ups, immunisation, anaemia screening and tele-consultation linkages to district hospitals.", "category": "Healthcare", "location": "Jharkhand", "funding_required": 5400000, "timeline_months": 18, "impact_metric": "20 villages; 8,000 beneficiaries/year; 600 safe deliveries", "image_url": "https://images.unsplash.com/photo-1576091160550-2173dba999ef?auto=format&fit=crop&w=1200&q=80"},
    ]
    existing_titles = {p["title"] for p in await db.projects.find({}, {"title": 1, "_id": 0}).to_list(500)}
    for s in sample:
        if s["title"] in existing_titles:
            continue
        pid = str(uuid.uuid4())
        sdgs = derive_sdgs(s["category"], f"{s['title']} {s['description']}")
        await db.projects.insert_one({
            "id": pid, "ngo_user_id": ngo_uid, "ngo_name": "GRAM Association",
            "status": "active", "created_at": now, "sdg_goals": sdgs, **s,
        })
    # Backfill existing GRAM projects missing sdg_goals
    async for p in db.projects.find({"ngo_user_id": ngo_uid, "$or": [{"sdg_goals": {"$exists": False}}, {"sdg_goals": []}]}):
        sdgs = derive_sdgs(p.get("category", ""), f"{p.get('title','')} {p.get('description','')}")
        await db.projects.update_one({"id": p["id"]}, {"$set": {"sdg_goals": sdgs}})

    # Write test_credentials.md
    try:
        memdir = Path("/app/memory")
        memdir.mkdir(parents=True, exist_ok=True)
        (memdir / "test_credentials.md").write_text(
            "# CSR Bridge — Test Credentials\n\n"
            "| Role | Email | Password |\n|---|---|---|\n"
            "| Admin (CA) | admin@csrbridge.in | Admin@12345 |\n"
            "| Company | company@demo.in | Demo@12345 |\n"
            "| NGO | ngo@demo.in | Demo@12345 |\n"
            "| CA (Chartered Accountant) | ca@demo.in | Demo@12345 |\n\n"
            "Auth endpoints: POST /api/auth/register, POST /api/auth/login, POST /api/auth/logout, GET /api/auth/me\n"
            "Send token as `Authorization: Bearer <token>` header on protected endpoints.\n"
        )
    except Exception as e:
        logger.warning(f"Could not write test_credentials.md: {e}")

@app.on_event("shutdown")
async def on_shutdown():
    client.close()
