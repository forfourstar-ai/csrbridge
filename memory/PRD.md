# CSR Bridge — Product Requirement Document

## Original Problem Statement
Build a SaaS **CSR Marketplace Platform (India)** — a trusted web ecosystem connecting **Companies, NGOs, and Chartered Accountants** for executing Corporate Social Responsibility projects under the **Companies Act 2013 (Section 135)**. Companies discover and fund verified CSR projects; NGOs showcase credible initiatives; CAs verify NGOs and audit CSR fund usage.

## User Choices (locked in on Day 1)
- **Auth:** JWT-based custom auth (email/password + role)
- **AI Matching:** Claude Sonnet 4.5 (via Emergent Universal LLM Key, `emergentintegrations`)
- **File Storage:** Emergent Object Storage (primary); local fallback not implemented
- **Payments:** Deferred post-MVP (Express Interest flow only). Razorpay will be added in Phase 2
- **Platform:** Responsive web only (mobile-friendly)

## Architecture
- **Backend:** FastAPI + Motor (async MongoDB) — `/app/backend/server.py`
- **Frontend:** React 19 + React Router + Shadcn/UI (Radix) + TailwindCSS — `/app/frontend/src/`
- **Design system:** "Organic & Earthy (Professional Corporate)" — deep forest green `#2B4C3B` + terracotta `#D97757`; Outfit (headings) + IBM Plex Sans (body)
- **Storage:** Emergent Object Storage for uploads, MongoDB source-of-truth with `is_deleted` soft-delete
- **AI:** `claude-sonnet-4-5-20250929` via `emergentintegrations` with JSON-mode prompt + rule-based fallback

## User Personas
1. **Companies** — CFOs, CSR heads of Companies Act eligible firms (turnover ≥ ₹1,000 Cr or profit ≥ ₹5 Cr). Need: discover verified projects, match to spend, prove compliance.
2. **NGOs** — Registered non-profits (12A/80G/FCRA) seeking corporate funding. Need: visibility, legitimacy, and faster deal flow.
3. **Chartered Accountants** — Certified CAs who verify NGOs and audit CSR fund flows. Need: queue-based review workflow, audit trail.

## Core Requirements (static)
- Role-based auth with Company / NGO / CA
- NGO profile + verification workflow (CA approves/rejects)
- Project listing with filters (category, location, budget, verified-only)
- Express Interest flow (Company → Project)
- AI-assisted recommendations on Company dashboard
- Role-scoped document vault
- Dashboards per role with key stats
- Audit-friendly compliance disclaimer + role-based access on all endpoints

## What's been implemented (v1 — Feb 2026)
**Backend endpoints (all `/api/*`):**
- `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`
- `GET /projects` (filters: category, location, min/max budget, verified_only), `GET /projects/{id}`, `POST /projects` (NGO only), `GET /ngo/my-projects`
- `GET/PUT /ngo/my-profile`, `GET /ngo/{user_id}/profile`
- `POST /interests`, `GET /interests/mine` (role-aware)
- `GET /ca/ngos`, `POST /ca/verify`, `GET /ca/ngo/{id}/files`
- `POST /ai/match` (Claude Sonnet 4.5)
- `POST /files/upload`, `GET /files/mine`, `GET /files/{id}/download`, `DELETE /files/{id}` (Emergent Object Storage)
- `GET /stats/company` (includes CSR tracker figures), `GET /stats/ngo`, `GET /stats/ca`
- `GET/PUT /company/csr-profile` — 3-year net profit entry

**Frontend pages:**
- Landing, Login, Register (with role selector), Marketplace (with filters), Project Detail (with Express Interest dialog), Company Dashboard (stats + **CSR Spend Tracker (Section 135) with mandated vs allocated vs unspent visual + FY-end countdown** + AI Budget Matcher + CSV export + interests table), NGO Dashboard (Profile / Projects / Interests tabs + project creation dialog), CA Dashboard (Pending / Verified / Rejected queue + Review dialog), Documents Vault

**Seed data:**
- 3 demo accounts: Company (`company@demo.in`), NGO (`ngo@demo.in` — **GRAM Association**, pre-verified, real data from gramassociation.org), CA (`ca@demo.in`). All password `Demo@12345`.
- Plus 1 additional un-verified NGO (Disha Trust) so CA pending queue + "verified only" filter are demoable.
- 6 seed projects (5 from GRAM in Jharkhand, 1 from Disha in Delhi) spanning Environment / Livelihood / Education / Healthcare.

**Testing:**
- Backend: 18/18 pytest cases passing (`/app/backend/tests/backend_test.py`)
- Frontend: 11/11 critical E2E flows passing (see `/app/test_reports/iteration_2.json`)

## Prioritized backlog (Phase 2)
- **P0**: Razorpay payment gateway integration (pledge → actual fund disbursement with escrow milestones)
- **P0**: Impact updates feed on project pages (NGO posts photo + progress update → Company notified)
- **P1**: Section 135 compliance PDF generator (auto-formatted board report with impact + fund trail)
- **P1**: In-app messaging (Company ↔ NGO, Company ↔ CA)
- **P1**: Multi-language support (Hindi, Marathi, Bengali, Tamil)
- **P2**: Email / WhatsApp notifications (SendGrid / Twilio)
- **P2**: Advanced impact scoring (AI-assisted, based on SDG alignment + verification history)
- **P2**: Multi-CA assignment & voting for large NGO verifications
- **P2**: Analytics dashboard (platform admin: GMV, conversion, retention)

## Known limitations
- JWT tokens expire in 12h with no client-side refresh path (refresh endpoint issued but not used)
- `requests` (sync) used inside async endpoints for storage — OK for MVP scale, migrate to `httpx.AsyncClient` under load
- `server.py` is monolithic (~700 lines); consider splitting into `routers/` when adding new features
- No rate-limiting, no CAPTCHA, no email verification on register
