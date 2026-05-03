from dotenv import load_dotenv
from pathlib import Path

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

import os
import uuid
import logging
import asyncio
import requests
from datetime import datetime, timezone, timedelta
from typing import List, Optional, Literal

import bcrypt
import jwt
from bson import ObjectId
from fastapi import FastAPI, APIRouter, HTTPException, Request, Response, Depends, UploadFile, File, Form, Header, Query
from fastapi.responses import Response as FastResponse
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field, EmailStr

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
async def list_projects(category: Optional[str] = None, location: Optional[str] = None, min_budget: Optional[float] = None, max_budget: Optional[float] = None, verified_only: bool = False):
    q = {"status": "active"}
    if category:
        q["category"] = category
    if location:
        q["location"] = {"$regex": location, "$options": "i"}
    budget_q = {}
    if min_budget is not None:
        budget_q["$gte"] = min_budget
    if max_budget is not None:
        budget_q["$lte"] = max_budget
    if budget_q:
        q["funding_required"] = budget_q
    projects = await db.projects.find(q, {"_id": 0}).sort("created_at", -1).to_list(200)
    # enrich with verification status + website + logo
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
    # Filter verified only
    uids = list({p["ngo_user_id"] for p in projects})
    profiles = {p["user_id"]: p for p in await db.ngo_profiles.find({"user_id": {"$in": uids}}, {"_id": 0}).to_list(500)}
    verified_projects = [p for p in projects if profiles.get(p["ngo_user_id"], {}).get("verification_status") == "verified"]
    pool = verified_projects if verified_projects else projects

    brief = "\n".join([
        f"- id={p['id']} | title={p['title']} | category={p['category']} | location={p['location']} | funding=₹{p['funding_required']} | impact={p.get('impact_metric','')}"
        for p in pool[:30]
    ])
    prompt = (
        f"You are a CSR strategy advisor for Indian companies under the Companies Act 2013. "
        f"A company with budget ₹{body.budget:,.0f}, industry '{body.industry}', focus areas {body.focus_areas} wants recommended projects.\n\n"
        f"Available projects:\n{brief}\n\n"
        f"Pick the top 3 projects that best match budget fit, focus area, and impact. "
        f"Return ONLY a JSON object with keys: 'recommendations' (list of 3 project ids in order) and 'rationale' (2-3 sentence plain-text explanation). "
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
        return {"recommendations": recs, "rationale": parsed.get("rationale", "")}
    except Exception as e:
        logger.error(f"AI match failed: {e}")
        # fallback: simple rule-based
        sorted_pool = sorted(pool, key=lambda p: abs(p["funding_required"] - body.budget / 3))
        return {"recommendations": sorted_pool[:3], "rationale": "Rule-based recommendation by budget fit (AI unavailable)."}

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

# ---------- Root ----------
@api.get("/")
async def root():
    return {"app": "CSR Bridge", "status": "ok"}

@api.get("/public/featured-ngos")
async def public_featured_ngos(limit: int = 20):
    """Public endpoint — verified NGOs for landing page credibility rail."""
    ngos = await db.ngo_profiles.find(
        {"verification_status": "verified"},
        {"_id": 0, "bank_account_number": 0, "bank_ifsc": 0, "bank_account_name": 0}
    ).sort("verified_at", -1).to_list(limit)
    out = []
    for n in ngos:
        # Short tag derived from about (first sentence, max 110 chars)
        about = n.get("about", "") or ""
        tag = about.split(".")[0][:110] + ("…" if len(about) > 110 else "")
        out.append({
            "user_id": n["user_id"],
            "org_name": n["org_name"],
            "website": n.get("website", ""),
            "logo_url": n.get("logo_url", ""),
            "address": n.get("address", ""),
            "tag": tag,
        })
    return out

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
            continue
        doc = {
            "email": u["email"], "password_hash": hash_password(u["password"]),
            "name": u["name"], "role": u["role"], "organization": u["organization"],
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
            "logo_url": "",  # not publicly accessible; frontend falls back to monogram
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
            await db.projects.insert_one({
                "id": str(uuid.uuid4()), "ngo_user_id": tkf_uid, "ngo_name": "TIOL Knowledge Foundation",
                "status": "active", "created_at": now, **s,
            })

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
        await db.projects.insert_one({
            "id": pid, "ngo_user_id": ngo_uid, "ngo_name": "GRAM Association",
            "status": "active", "created_at": now, **s,
        })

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
