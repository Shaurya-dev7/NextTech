# NyayaSetu Odisha — Vercel Multi-Service Deployment Guide

## Vercel Services Architecture ([vercel.json](../vercel.json))
- **`app` (`root: "."`, `framework: "fastapi"`, `entrypoint: "src/app/main:app"`):**
  - Serves all FastAPI endpoints (`/api/*`, `/api/v1/*`) routed publicly via `{ "source": "/api/(.*)", "destination": { "service": "app" } }`.
- **`frontend` (`root: "frontend"`, `framework: "vite"`):**
  - Builds the React 19 + Vite SPA (`dist/`) and serves all remaining routes (`/(.*)` -> `frontend`), with [frontend/vercel.json](../frontend/vercel.json) handling SPA refresh fallback to `/index.html`.
  - Browser API calls use same-origin relative `/api/...` paths (`VITE_API_BASE_URL=/api`), matching both Vercel Services rewrites and Vite's dev proxy (`http://localhost:8000`).

---

## Local Testing & Deployment
Run both services locally under Vercel routing:
```powershell
vercel dev
```
Or deploy after authenticating (`vercel login`):
```powershell
vercel --prod
```

### Vercel Environment Variables
Set inside **Vercel Project Settings -> Environment Variables** (Production & Preview):

| Scope | Variable | Value |
| :--- | :--- | :--- |
| Backend (`app`) | `NVIDIA_API_KEY` | Your NVIDIA NIM secret (`nvapi-...`) |
| Backend (`app`) | `SUPABASE_URL` | `https://gljrbrjxpvgfaftihhtl.supabase.co` |
| Backend (`app`) | `SUPABASE_SERVICE_ROLE_KEY` | Secret key (`sb_secret_...`) |
| Frontend (`frontend`) | `VITE_API_BASE_URL` | `/api` (default same-origin route to `app`) |

> **Serverless Bundle Size Caveat:** `models/inlegalbert/` (`1.57 GB`) and `torch`/`transformers`/`ortools`/`xgboost`/`shap` exceed Vercel Python Serverless's `250 MB` limit. For cloud hosting of the full local-BERT ML stack, build [Dockerfile](../Dockerfile) on a container host and point `VITE_API_BASE_URL` (or `/api/(.*)` destination) at that container URL.
