# Changelog

All notable changes to **NyayaSetu Odisha (`TX-LAW-01`)** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] - 2026-12-08

### Added
- **Super-Repo Governance & Engineering Standards:** Added `LICENSE` (MIT), `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `ARCHITECTURE.md`, `CHANGELOG.md`, `pyproject.toml`, `docker-compose.yml`, and `Makefile`.
- **GitHub Automation & Templates:** Added `.github/workflows/ci.yml` (Python tests + frontend lint/typecheck/build), `.github/dependabot.yml`, issue templates (`bug_report.yml`, `feature_request.yml`), and `PULL_REQUEST_TEMPLATE.md`.
- **Automated Test Suite:** Added `tests/test_core_invariants.py` covering statutory `days_to_ymd` conversion, reference rule schemas, Google OR-Tools cause-list constraints (`STANDARD` & `SUMMER_MORNING`), lawyer caseload cap enforcement, and FastAPI public-display zero-PII guarantees.
- **Visual Assets & Animated Diagrams:** Added custom generated hero & showcase visuals plus GitHub-native animated SVGs (`animated-header.svg`, `pipeline-flow.svg`, `impact-metrics.svg`) in `docs/assets/`.

## [1.0.0] - 2026-12-01

### Added
- **Backend API & Persistence (`src/app/`):** FastAPI application supporting both `/api/*` and `/api/v1/*` frontend contracts, Supabase PostgreSQL persistence (`supabase/migrations/001_initial_schema.sql`), RBAC context (`src/app/auth.py`), and automatic `local_csv` fallback.
- **Deployment Configuration:** Added `Dockerfile`, `vercel.json`, `frontend/vercel.json`, and `docs/DEPLOYMENT_VERCEL.md`.
- **ML & NLP Pipeline (`src/ml/`):** `law-ai/InLegalBERT` 16-component SVD feature extractor, three trained `XGBoost` models (Urgency, Hearing Duration, Case Lifespan) with `SHAP` factor attribution, and `docs/system_validation_report.md`.
- **Bounded LLM Triage (`src/agent/nemotron_agent.py`):** Top-15 NVIDIA Nemotron emergency detection with strict candidate ID validation and bilingual (English + Odia) litigant alerts.
- **OR-Tools Optimization (`src/scheduler/`):** CP-SAT balanced Morning/Afternoon cause-list optimizer (with 15% buffer and Odisha Summer Morning Sitting mode), live recalculation (`SETTLED_EARLY`, `ADJOURNED`, `OVERRUN`), and constrained DLSA panel lawyer matcher.
- **Frontend SPA (`frontend/`):** React 19 + TypeScript + Vite + Tailwind CSS v4 application with Triage Queue, Cause-List Scheduler, Public Live Display Board (English/Odia), Cases Explorer, Case Detail SHAP view, Analytics Impact dashboard, and RBAC sandbox login.
