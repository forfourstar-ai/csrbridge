# CSR Bridge — Product Requirement Document

## Original Problem Statement
Build a SaaS **CSR Marketplace Platform (India)** — a trusted web ecosystem connecting **Companies, NGOs, and Chartered Accountants** for executing Corporate Social Responsibility projects under the **Companies Act 2013 (Section 135)**.

## User Choices (locked)
- **Auth:** JWT
- **AI Matching:** Claude Sonnet 4.5 (via emergentintegrations)
- **File Storage:** Emergent Object Storage
- **Payments:** Razorpay in **mock/sandbox mode** (real keys can be plugged via .env without code changes)
- **Schedule VII engine:** Hybrid (rule-based first, Claude Sonnet 4.5 fallback when confidence < 0.6)
- **Impact feed:** public
- **Notifications:** in-app + SendGrid (env-gated, keys deferred)
- **Platform:** Responsive web

## Architecture
- **Backend:** FastAPI + Motor (async MongoDB) — `/app/backend/server.py` (~1,200 lines)
- **Frontend:** React 19 + React Router + Shadcn/UI + Tailwind — `/app/frontend/src/`
- **Design:** Organic & Earthy palette (#2B4C3B deep forest green + #D97757 terracotta); Outfit + IBM Plex Sans
- **Integrations:** emergentintegrations (Claude), razorpay, reportlab (PDF), sendgrid (env-gated), Emergent Object Storage

## User Personas
1. **Companies** — CFOs, CSR heads of Companies Act eligible firms. Need: discover → fund → prove compliance.
2. **NGOs** — Registered 12A/80G/FCRA non-profits. Need: visibility, credibility, dealflow.
3. **CAs** — Certified Chartered Accountants. Need: verification queue, audit trail.

## What's been implemented (as of Feb 2026)

### Auth & RBAC
- JWT access/refresh tokens, 3 roles, role-gated endpoints

### Marketplace
- Public project listing with filters (category/location/budget/verified_only)
- Project detail with NGO brand (logo + hyperlink), verification badge
- Express Interest flow (Company → NGO)

### Company Dashboard
- Stats tiles, CSR Spend Tracker (Section 135 compliance visual with mandated/allocated/unspent + FY-end countdown)
- AI Budget Matcher (Claude Sonnet 4.5) with 3 recommendations + rationale
- Section 135 **PDF** board report export (reportlab) + CSV export
- "Pay now" via Razorpay (mock/real) per interest

### NGO Dashboard
- Profile (incl. `website`, `logo_url`, bank, statutory proof)
- Project creation + listing
- Incoming interests with pledge amounts
- Impact Updates composer on project detail (when owner)

### CA Dashboard
- Verification queue: Pending / Verified / Rejected / All tabs
- Review dialog with approve/reject + notes
- Access to NGO uploaded documents

### Document Vault
- Role-scoped upload (Emergent Object Storage)
- Role-based download ACL (owner / CA / verified-NGO-to-company)
- Soft delete

### Public landing
- Hero, 3-pillars, **Featured NGOs marquee** (horizontally scrolling logo rail w/ hyperlinks), workflow, showcase, CTA

### Payments (Razorpay, mock-aware)
- `GET /api/payments/config` — returns enabled/mock status
- `POST /api/payments/create-order` — real order when keys present, `order_MOCK_*` when not
- `POST /api/payments/verify` — HMAC signature check in real mode; accept when mock
- Auto-notifies NGO on successful payment

### Schedule VII Checker (hybrid)
- 13 Schedule VII categories baked in
- `GET /api/schedule7/check/{project_id}` — rule-based keyword matching; auto-fallback to Claude if confidence < 0.6
- `GET /api/schedule7/categories` returns the catalog

### Impact Updates feed (public)
- NGO-owner composes `POST /api/projects/{id}/updates`
- Public `GET /api/projects/{id}/updates` (no auth)
- Notifies all interested companies (in-app + email when key)

### Notifications
- `GET /api/notifications` → `{unread, items}`
- Mark read / mark-all-read
- Bell icon in navbar with live badge (polls every 25s)
- Emails via SendGrid when `SENDGRID_API_KEY` set

### Section 135 PDF report
- `GET /api/reports/section135/pdf` — company only
- Mandate table (3-yr avg, mandated, pledged, paid, unspent)
- Pledged projects table with Schedule VII category IDs
- Verification & audit trail disclaimer

### Seed data
- 4 demo users (Company, 3 NGOs, CA) + 9 projects (5 GRAM Jharkhand + 3 TKF Delhi + 1 Disha pending)
- GRAM: real data + logo from gramassociation.org
- TKF: real data from tioltkf.org

## Testing
- **Backend: 31/31 pytest passing** (18 core + 13 new iteration-3 tests)
- **Frontend: 5/6 E2E flows verified** (post-fix for nested `<a>` + impact composer submit validated)
- **Feb 2026 SDG Personalization Suite verified** (Featured NGOs SDG filter, AI matcher overlap, NGO manual SDG override): backend curl + frontend screenshot smoke test passed
- **Feb 2026 SDG official UN icons on picker tiles**: added `icon_url` for all 17 SDGs from un.org/sustainabledevelopment (2019/12 action card squares); applied to Onboarding grid, SdgFocusEditor dialog, and NGO project-create picker

## Deployment
- **Deploy-readiness audit: PASS** (Feb 2026) — no hardcoded env vars, MongoDB `DB_NAME` env-driven, `REACT_APP_BACKEND_URL` everywhere, CORS `*`, no ML/blockchain deps, supervisor config valid, mocked Razorpay + env-gated SendGrid acceptable for deployment.

## Prioritized backlog
- **P1**: Real Razorpay keys activation + milestone-escrow splits (partial pledges → disburse in tranches)
- **P1**: Email activation (just add SendGrid key)
- **P2**: Impact scoring (AI) — aggregate metrics across updates
- **P2**: In-app messaging (Company ↔ NGO, Company ↔ CA)
- **P2**: Multi-language (Hindi, Marathi, Bengali, Tamil)
- **P3**: Multi-CA voting for large NGOs
- **P3**: Admin analytics (GMV, cohort retention)

## Known limitations / notes
- `server.py` is ~1,200 lines (monolith); split into routers when adding more features
- Mock mode for Razorpay and SendGrid is intentional and documented
- 12h JWT tokens; refresh endpoint defined but client does not use it yet
- Schedule VII confidence threshold (0.6) is a magic number — lift to a constant when tuning
