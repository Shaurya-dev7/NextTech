<div align="center">

<img src="docs/assets/animated-header.svg" alt="NyayaSetu Odisha Animated Header" width="100%" />

<br />

[![CI](https://github.com/Shaurya-dev7/NextTech/actions/workflows/ci.yml/badge.svg)](https://github.com/Shaurya-dev7/NextTech/actions/workflows/ci.yml)
[![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-3776AB?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115%2B-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![OR-Tools](https://img.shields.io/badge/Google%20OR--Tools-CP--SAT-4285F4?style=flat-square&logo=google&logoColor=white)](https://developers.google.com/optimization)
[![XGBoost + SHAP](https://img.shields.io/badge/ML-InLegalBERT%20%2B%20XGBoost%20%2B%20SHAP-F59E0B?style=flat-square)](docs/system_validation_report.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981?style=flat-square)](LICENSE)

<p>
  <a href="#-architecture--pipeline">Architecture</a> •
  <a href="#-verified-impact--benchmarks">Benchmarks</a> •
  <a href="#-key-features--ui-routes">Features</a> •
  <a href="#-api-reference">API Reference</a> •
  <a href="#-quickstart">Quickstart</a> •
  <a href="ARCHITECTURE.md">Deep Dive</a>
</p>

</div>

---

<p align="center">
  <img src="docs/assets/hero-banner.jpg" alt="NyayaSetu Odisha — Bridge to Justice" width="100%" />
</p>

## Overview

**NyayaSetu Odisha (`TX-LAW-01`)** is a **Neuro-Symbolic + Operations Research decision-support platform** built for **Odisha's District Courts** (Pilot Focus: **Khordha / Bhubaneswar** and **Cuttack**). It solves two systemic bottlenecks in district-level justice delivery:

1. **Equitable Legal Aid Triage:** Replaces manual FIFO registers with automated **Section 12 (Legal Services Authorities Act, 1987 + OSLSA)** eligibility screening, **InLegalBERT + XGBoost + SHAP** urgency scoring (`0–100`), bounded **NVIDIA Nemotron** emergency detection, and **Google OR-Tools** constrained DLSA panel lawyer matching.
2. **Realistic, Live-Adapting Cause Lists:** Predicts minute-level hearing durations (`[5, 180]` mins) and packs Morning & Afternoon sessions with a **15% overrun buffer** (supporting both **Standard** and Odisha **Summer Morning** sittings), dynamically recalculating live calling windows when hearings settle early, adjourn, or overrun.

---

## ⚡ Architecture & Pipeline

<p align="center">
  <img src="docs/assets/pipeline-flow.svg" alt="NyayaSetu Odisha Hybrid Neuro-Symbolic Pipeline" width="100%" />
</p>

| Layer | Technology | Role in NyayaSetu Odisha |
| :--- | :--- | :--- |
| **Statutory Rule Gate** | `data/reference/nalsa_eligibility.json` | Enforces Section 12(a)–(h) criteria (SC/ST, Woman, Child, Disabled, Custody, Victim, Workman, BPL / `<= ₹3,00,000` Odisha income ceiling). |
| **Indian Legal NLP** | `law-ai/InLegalBERT` + TruncatedSVD | Extracts 768-dim legal embeddings compressed into 16 semantic features (`bert_svd_0..15`) + statutory complexity score. |
| **Explainable Tabular ML** | 3 × `XGBoost` + TreeSHAP | Deterministic predictions for **Urgency Score**, **Hearing Duration (mins)**, and **Expected Lifespan (Y/M/D)** with human-readable SHAP factor attribution. |
| **Bounded LLM Agent** | `nvidia/nemotron-3.5-lightning-30b-a3b` | Evaluates **only the Top 15–20 candidates** inside XML-delimited prompts to flag unstructured crises (medical distress, CrPC 167(2) statutory bail). Zero hallucinated IDs. |
| **Constraint Optimization** | `Google OR-Tools` (`CP-SAT`) | Solves daily Morning/Afternoon cause-list bin-packing (`<= 85%` buffered capacity) and enforces DLSA lawyer district, caseload, and seniority rules. |
| **Persistence & Fallback** | `Supabase PostgreSQL` + `local_csv` | Cloud persistence with automatic zero-downtime `local_csv` fallback when offline. |

> See [ARCHITECTURE.md](ARCHITECTURE.md) for sequence diagrams, Supabase ER schema, and OR-Tools mathematical constraints.

---

## 📊 Verified Impact & Benchmarks

<p align="center">
  <img src="docs/assets/impact-metrics.svg" alt="NyayaSetu Odisha Impact Metrics" width="100%" />
</p>

All claims are audited against **256,311 Odisha DDL 2018 records** (`39,547` Khordha + Cuttack pilot rows) in [`docs/system_validation_report.md`](docs/system_validation_report.md):

| Audit Suite | Verified Result | Status |
| :--- | :--- | :---: |
| **1. ML Generalization & Monotonicity** | `1,715` held-out pilot rows; `0` NaN/negative predictions; `5/5` counterfactual monotonicity checks (`+180d detention`, `unrepresented`, `+8 adjournments`) | `PASS` |
| **2. NALSA Section 12 Queue Integrity** | `4,000` audited rows (`1,401` actionable); `0` ineligible or already-represented cases leaked into actionable queue | `PASS` |
| **3. Live NVIDIA Nemotron Grounding** | `0` hallucinated IDs; `0` unmatched non-statute numbers; flagged `CrPC 167(2)` prolonged detention (`243d`) | `PASS` |
| **4. OR-Tools Scheduler & Lawyer Matcher** | `STANDARD` (`84.0%` morning / `85.0%` afternoon, `131 ms`); `SUMMER_MORNING` (`84.7%` / `84.0%`, `423 ms`); `20/20` lawyer matches, `0` violations | `PASS` |
| **5. FastAPI Privacy & Edge Payloads** | `POST /api/predict` HTTP 200; `GET /api/display-board` Zero-PII check (`0` leaked `sc_st`, `bpl`, or `is_in_detention` fields) | `PASS` |

---

## 🖥️ Product Showcase & UI Routes

<p align="center">
  <img src="docs/assets/courtroom-intelligence.jpg" alt="NyayaSetu Odisha Workspace Showcase" width="100%" />
</p>

Built with **React 19, TypeScript, Tailwind CSS v4, Recharts, and Lucide Icons** (`frontend/`):

| Route | View | Key Capabilities |
| :--- | :--- | :--- |
| `/` | **Command Overview** | Role-aware dashboard, quick actions, district summary (`KHORDHA_BBSR` & `CUTTACK`), and live system health. |
| `/triage` | **DLSA Legal Aid Triage** | Section 12 ranked urgency queue, **Nemotron "Ask AI: Which Case Next?"** card, and one-click OR-Tools lawyer matcher. |
| `/scheduler` | **Cause-List Optimizer** | Morning/Afternoon timeline packing, `STANDARD` vs `SUMMER_MORNING` sitting toggle, and live `SETTLED_EARLY` / `ADJOURNED` / `OVERRUN` triggers. |
| `/display` | **Public Live Display Board** | Zero-auth, Zero-PII courtroom board (`HEARING NOW`, `UP NEXT`), bilingual **English / Odia** alerts, and CNR case position lookup. |
| `/cases` | **Cases Explorer** | Filterable district registry with intake modal (`POST /api/predict` + `POST /api/cases`). |
| `/cases/:caseId` | **Case Detail & SHAP** | Full TreeSHAP factor breakdown, lifespan estimate (`Y/M/D`), duration confidence, and statutory audit metadata. |
| `/analytics` | **Impact Analytics** | Empirical Before-vs-After FIFO baseline comparisons across wait times, utilization, spillover, and duration MAE. |
| `/login` | **RBAC Sandbox** | Instant role switching (`dlsa_officer`, `courtmaster`, `judge`, `admin`) across Khordha & Cuttack. |

---

## 🔌 API Reference

FastAPI (`src/app/main.py`) exposes interactive Swagger docs at `/docs` alongside dual REST + `/api/v1/*` frontend contract routes:

<details>
<summary><strong>Click to expand all 28 API endpoints</strong></summary>

| Category | Method & Endpoint | Description |
| :--- | :--- | :--- |
| **Health & Meta** | `GET /api/health` | Model readiness, state store mode (`supabase` / `local_csv`), case & lawyer counts |
| **Cases & ML** | `GET /api/cases`, `GET /api/cases/{case_id}`, `POST /api/cases` | Filterable case list, SHAP detail + bilingual alert, new case intake |
| **Live Inference** | `POST /api/predict` | Live `InLegalBERT` + `XGBoost` + `SHAP` prediction (`lifespan`, `duration`, `urgency`) |
| **Triage & AI** | `GET /api/triage/queue`, `GET /api/v1/cases/triage-queue` | Ranked Section 12 unrepresented legal-aid queue |
| **Nemotron Agent** | `POST /api/triage/nemotron-evaluate`, `POST /api/v1/agent/suggest-next` | Bounded Top-15 LLM emergency evaluation & recommendation |
| **Lawyer Matching** | `GET /api/lawyers/match/{case_id}`, `POST /api/v1/lawyers/match`, `POST /api/assignments`, `POST /api/v1/assignments` | OR-Tools constrained DLSA panel advocate matching & assignment |
| **Cause-List Scheduler** | `GET /api/courtrooms`, `GET /api/scheduler/cause-list`, `POST /api/scheduler/optimize`, `POST /api/v1/schedule/generate` | CP-SAT balanced Morning/Afternoon schedule generation |
| **Live Re-Scheduling** | `POST /api/scheduler/recalculate`, `PATCH /api/v1/schedule/slots/{slot_id}/status` | Dynamic `SETTLED_EARLY` / `ADJOURNED` / `OVERRUN` window recalculation |
| **Public Display (Zero-PII)** | `GET /api/display-board`, `GET /api/v1/public/display/{courtroom_id}`, `GET /api/v1/public/track/{cnr_number}` | Public courtroom display & CNR calling-window tracker |
| **Analytics & Audit** | `GET /api/analytics/impact`, `GET /api/v1/analytics/impact`, `GET /api/audit-logs`, `POST /api/v1/notifications/preview` | Impact KPIs, immutable audit trail, and English/Odia notification previews |

</details>

---

## 🚀 Quickstart

### Option 1: Local Development (Backend + Frontend)

```bash
# 1. Clone the repository
git clone https://github.com/Shaurya-dev7/NextTech.git
cd NextTech

# 2. Set up Python backend
python -m venv .venv
source .venv/bin/activate        # Windows PowerShell: .\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
cp .env.example .env             # Optional: add NVIDIA_API_KEY / SUPABASE_* keys

# Start FastAPI server (http://127.0.0.1:8000)
uvicorn src.app.main:app --reload --port 8000
```

In a second terminal:
```bash
# 3. Set up React + Vite frontend (http://localhost:5173)
cd frontend
npm ci
cp .env.example .env
npm run dev
```

### Option 2: Docker Compose

```bash
cp .env.example .env
docker compose up --build -d
# Backend -> http://localhost:8000/docs
# Frontend -> http://localhost:5173/
```

### Option 3: Vercel Multi-Service Deployment

See [`docs/DEPLOYMENT_VERCEL.md`](docs/DEPLOYMENT_VERCEL.md) and [`vercel.json`](vercel.json) for full multi-service routing and bundle-size guidance.

---

## 🧪 Testing & Quality Checks

```bash
# Backend invariant tests (OR-Tools constraints, Section 12 rules, Zero-PII public display)
pytest

# Frontend lint, TypeScript check & production bundle
cd frontend
npm run lint
npm run build
```

---

## 📁 Project Structure

```text
NextTech/
├── .github/                  # CI workflows, Dependabot, Issue & PR templates
├── data/
│   ├── raw/                  # [Read-only, gitignored] Odisha DDL 2018 & Indian Legal texts
│   ├── reference/            # NALSA Section 12 rules, Odisha court timings, canonical maps
│   └── processed/            # [Gitignored] Cleaned feature-engineered datasets
├── docs/
│   ├── assets/               # Hero banners, showcase visuals & animated SVGs
│   ├── PRD.md                # Full Product Requirements Document
│   ├── data_inventory.md     # Dataset schema & audit inventory
│   ├── ml_audit_report.md    # Pre-ML dataset & feature audit
│   ├── system_validation_report.md  # 5-stage system stress-test report
│   └── DEPLOYMENT_VERCEL.md  # Vercel multi-service deployment guide
├── frontend/                 # React 19 + TypeScript + Vite + Tailwind CSS v4 SPA
├── models/                   # [Gitignored] Local InLegalBERT & trained XGBoost weights
├── src/
│   ├── agent/                # Bounded NVIDIA Nemotron priority & bilingual alert agent
│   ├── app/                  # FastAPI server, RBAC auth, StateStore & Supabase mapper
│   ├── data/                 # Preprocessing & Supabase seeding scripts
│   ├── ml/                   # InLegalBERT SVD extractor, XGBoost + SHAP trainer & predictor
│   └── scheduler/            # Google OR-Tools CP-SAT cause-list optimizer & lawyer matcher
├── supabase/migrations/      # PostgreSQL + pgvector initial schema (001_initial_schema.sql)
├── tests/                    # Pytest invariant & API privacy test suite
├── ARCHITECTURE.md           # Technical architecture, sequences & ER diagrams
├── CHANGELOG.md              # Release history
├── CONTRIBUTING.md           # Contribution & verification guide
├── SECURITY.md               # Zero-PII, RBAC & prompt-injection security policy
├── docker-compose.yml        # Multi-container local orchestration
├── Dockerfile                # Production Python 3.11 FastAPI container
├── Makefile                  # Developer workflow shortcuts
├── pyproject.toml            # Python project, Ruff & Pytest configuration
└── vercel.json               # Vercel Services routing config
```

---

## 🔒 Security & Data Governance

* **`data/raw/` is strictly read-only** and excluded from Git alongside `data/processed/`, `models/`, and `.env`.
* **Zero-PII Public Display:** Public display boards strictly omit `sc_st`, `bpl`, `annual_income_inr`, and detention status fields.
* **Prompt-Injection Defense:** Candidate text sent to NVIDIA Nemotron is isolated inside XML tags and validated strictly against submitted candidate IDs.
* See [`SECURITY.md`](SECURITY.md) for full details and vulnerability reporting.

---

## 🤝 Contributing & License

Contributions are welcome! Please read [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) before opening a pull request.

Distributed under the **MIT License**. See [`LICENSE`](LICENSE) for details.
