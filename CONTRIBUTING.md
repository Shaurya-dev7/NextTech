# Contributing to NyayaSetu Odisha (`TX-LAW-01`)

Thank you for contributing to **NyayaSetu Odisha**! Whether you are improving statutory Section 12 triage rules, optimizing Google OR-Tools cause-list constraints, refining the React 19 UI, or adding automated tests, we welcome clean, well-verified pull requests.

---

## Development Setup

### Prerequisites
- **Python 3.11+** (tested on Python 3.11 / 3.13)
- **Node.js 20+** & **npm 10+**
- Optional: **Docker & Docker Compose**, **Supabase project** (falls back to `local_csv` automatically when unset), **NVIDIA NIM API key** (falls back to deterministic ML Rank #1 when unset)

### 1. Backend Setup
```bash
python -m venv .venv
# Linux/macOS:
source .venv/bin/activate
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1

pip install -r requirements.txt
cp .env.example .env
uvicorn src.app.main:app --reload --port 8000
```

### 2. Frontend Setup
```bash
cd frontend
npm ci
cp .env.example .env
npm run dev
```

---

## Non-Negotiable Project Rules

1. **Raw Data Immutability:** `data/raw/` is strictly **read-only**. Never edit, overwrite, or commit raw datasets, `data/processed/`, `*.csv`, `models/`, or `.env` files.
2. **Public Privacy Guardrail:** Endpoints serving the Public Display Board (`/api/display-board`, `/api/v1/public/display/*`, `/api/v1/public/track/*`) must **never** expose sensitive litigant PII (`sc_st`, `bpl`, `annual_income_inr`, `is_in_detention`, `days_in_detention`, `vulnerable_categories`).
3. **Bounded AI Safety:** `src/agent/nemotron_agent.py` must sanitize inputs inside XML delimiters, validate `recommended_case_id` strictly against the submitted candidate pool, and preserve deterministic ML fallback behavior.
4. **OR-Tools Schedule Invariants:** Cause-list optimization must honor the `buffer_pct` capacity ceiling (default `15%`, i.e., `<= 85%` utilization) and support both `STANDARD` and `SUMMER_MORNING` Odisha court sitting modes.

---

## Verification Checklist (Run Before Opening a PR)

```bash
# 1. Backend unit & invariant tests
pytest

# 2. Frontend lint + TypeScript check + production build
cd frontend
npm run lint
npm run build
```

---

## Pull Request & Commit Conventions

We follow [Conventional Commits](https://www.conventionalcommits.org/):
- `feat:` — New user-facing or pipeline feature
- `fix:` — Bug fix or regression patch
- `docs:` — Documentation, diagrams, or README updates
- `test:` — Adding or improving tests
- `chore:` — CI, tooling, dependency, or maintenance updates
- `refactor:` — Code restructuring with no behavior change

Please fill out `.github/PULL_REQUEST_TEMPLATE.md` when submitting your PR.
