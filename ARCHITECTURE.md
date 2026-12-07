# Architecture — NyayaSetu Odisha (`TX-LAW-01`)

> **Design Philosophy:** Separate deterministic statutory scoring, explainable tabular ML, constrained mathematical optimization, and bounded LLM reasoning so each layer does only what it does best—auditable, fast, and resilient offline.

---

## 1. High-Level System Architecture

```mermaid
flowchart LR
    subgraph Client["React 19 + TypeScript + Vite SPA"]
        UI["Triage / Scheduler / Analytics / Cases"]
        PUB["Public Display Board & CNR Tracker (EN / OR)"]
    end

    subgraph API["FastAPI Backend (src/app/main.py)"]
        AUTH["RBAC Context (src/app/auth.py)"]
        STORE["Unified StateStore (src/app/state_store.py)"]
    end

    subgraph Intelligence["Neuro-Symbolic + OR-Tools Core"]
        BERT["law-ai/InLegalBERT + 16-dim SVD"]
        XGB["XGBoost (Urgency / Duration / Lifespan) + SHAP"]
        AGENT["NVIDIA Nemotron Top-15 Triage Agent"]
        OPT["OR-Tools CP-SAT Scheduler & Lawyer Matcher"]
    end

    subgraph Persistence["Storage & Fallbacks"]
        SUPA["Supabase PostgreSQL + pgvector"]
        CSV["Local Processed CSV Fallback"]
    end

    UI -->|"REST /api/* & /api/v1/*"| API
    PUB -->|"Zero-PII Public Projection"| API
    API --> AUTH
    API --> STORE
    STORE <--> SUPA
    STORE -.->|"Offline Fallback"| CSV
    API --> BERT --> XGB
    API --> AGENT
    API --> OPT
```

---

## 2. Hybrid Neuro-Symbolic + Operations Research Pipeline

### 2.1 Layer Separation

| Layer | Module | Responsibility | Fallback Behavior |
| :--- | :--- | :--- | :--- |
| **1. Statutory Gate** | `data/reference/nalsa_eligibility.json` | Evaluates Section 12 of the Legal Services Authorities Act, 1987 + Odisha OSLSA ₹3,00,000 annual income ceiling. | Deterministic JSON ruleset |
| **2. Legal NLP** | `src/ml/inlegalbert_extractor.py` | Generates 768-dim embeddings from `law-ai/InLegalBERT` and projects them via fitted TruncatedSVD into 16 compact semantic features (`bert_svd_0..15`) + complexity score. | Deterministic statutory complexity heuristic |
| **3. Tabular ML + SHAP** | `src/ml/predictor.py` | Three trained `XGBoost` models predict **Urgency (0–100)**, **Hearing Duration (`[5, 180]` mins)**, and **Expected Lifespan (Years/Months/Days)** with exact TreeSHAP explanations. | Stage baseline durations (`court_timings.json`) & weighted rubric |
| **4. Bounded LLM Agent** | `src/agent/nemotron_agent.py` | Evaluates only the top 15–20 unrepresented eligible candidates using `nvidia/nemotron-3.5-lightning-30b-a3b` inside XML-delimited prompts to detect unstructured crises (medical distress, CrPC 167(2) statutory bail). | Deterministic ML Rank #1 |
| **5. Operations Research** | `src/scheduler/cause_list_optimizer.py` & `lawyer_matcher.py` | Google OR-Tools CP-SAT solver packs Morning/Afternoon sessions and matches DLSA panel advocates under hard statutory & capacity constraints. | Greedy feasible incumbent within 3s budget |

---

## 3. Triage & Dynamic Scheduling Sequence

```mermaid
sequenceDiagram
    autonumber
    actor Officer as DLSA Officer / Courtmaster
    participant UI as React 19 UI
    participant API as FastAPI (/api/v1/*)
    participant ML as InLegalBERT + XGBoost + SHAP
    participant LLM as NVIDIA Nemotron (Top-15)
    participant OR as OR-Tools CP-SAT
    participant DB as Supabase / StateStore

    Officer->>UI: Submit case or click "Ask AI Agent"
    UI->>API: POST /api/predict or /api/v1/agent/suggest-next
    API->>ML: Compute 16-d SVD + Urgency + Duration + SHAP
    ML-->>API: Score, Priority Tier, Top-5 SHAP reasons
    API->>LLM: Sanitized XML blocks (Top-15 candidates)
    LLM-->>API: Validated candidate_id + emergency tags
    API-->>UI: Ranked recommendation + bilingual alert
    Officer->>UI: Click "Generate Optimized Cause List"
    UI->>API: POST /api/v1/schedule/generate
    API->>OR: Solve Morning + Afternoon CP-SAT (15% buffer)
    OR-->>API: Balanced slots + deferred overflow
    API->>DB: Persist slots & audit log
    API-->>UI: Live timeline + Public Display Board update
```

---

## 4. Database Schema (`supabase/migrations/001_initial_schema.sql`)

```mermaid
erDiagram
    COURTROOMS ||--o{ CAUSE_LISTS : hosts
    CAUSE_LISTS ||--o{ CAUSE_LIST_SLOTS : contains
    CASES ||--o{ CAUSE_LIST_SLOTS : scheduled_in
    CASES ||--o{ ASSIGNMENTS : receives
    LAWYERS ||--o{ ASSIGNMENTS : assigned_to
    CASES ||--o{ AI_AGENT_RECOMMENDATIONS : evaluated_in

    CASES {
        uuid id PK
        text cnr_number UK
        text district_code
        text case_type
        text hearing_stage
        boolean is_in_detention
        int days_in_detention
        boolean has_lawyer
        boolean is_eligible_legal_aid
        numeric urgency_score
        text priority_tier
        int predicted_duration_mins
        vector embedding
        jsonb shap_explanation
    }

    LAWYERS {
        uuid id PK
        text bar_enrollment_no UK
        text district_code
        text[] specializations
        int years_experience
        int current_active_cases
        int max_caseload
        text availability_status
    }

    CAUSE_LIST_SLOTS {
        uuid id PK
        uuid cause_list_id FK
        uuid case_id FK
        date hearing_date
        text session
        int position
        time estimated_start_time
        time estimated_end_time
        text live_status
        int version
    }
```

---

## 5. Mathematical Constraints in Google OR-Tools

### 5.1 Daily Cause-List Optimizer (`src/scheduler/cause_list_optimizer.py`)
* **Odisha Sitting Modes (`data/reference/court_timings.json`):**
  * `STANDARD`: Morning `11:00` (`150` mins) + Afternoon `14:00` (`180` mins), recess `01:30 PM – 02:00 PM`.
  * `SUMMER_MORNING` (April–June): Morning `07:30` (`150` mins) + Afternoon `10:30` (`150` mins), recess `10:00 AM – 10:30 AM`.
* **Overrun Buffer Cap:** Each session's scheduled sum is constrained to `floor(capacity_mins * (1 - buffer_pct))` (default `buffer_pct = 0.15`, capping utilization at `85%`).
* **Zero-Starvation Aging Bonus:** Continuous priority adjustment `min(20.0, case_age_days / 45.0) + min(12.0, adjournment_count * 2.0)` prevents routine cases from indefinite starvation.
* **Short Procedural Ordering:** Procedural matters (`<= 12` mins) are placed early in the morning session while witnesses and advocates assemble.
* **Live Re-Scheduling (`recalculate_live_schedule`):** Handles `SETTLED_EARLY`, `ADJOURNED`, and `OVERRUN` events by recomputing downstream calling windows and optionally pulling a fitting deferred case into newly freed slack.

### 5.2 DLSA Panel Lawyer Matcher (`src/scheduler/lawyer_matcher.py`)
* **Hard Constraints:**
  1. Same district (`KHORDHA_BBSR` or `CUTTACK`).
  2. `availability_status != "ON_LEAVE"` and `current_active_cases < max_caseload`.
  3. **Complexity-Seniority Guard:** High-complexity matters (`text_complexity_score >= 0.65`) require `years_experience >= 5`.
* **Composite Match Score (`0–100`):** Specialization Fit (`45 pts`) + Workload Balance (`35 pts`) + Seniority Margin (`20 pts`).

---

## 6. Security, Privacy & RBAC Architecture

* **Zero-PII Public Display Board:** `/api/display-board`, `/api/v1/public/display/{courtroom_id}`, and `/api/v1/public/track/{cnr_number}` expose only scheduling and anonymized status metadata. Fields `sc_st`, `bpl`, `annual_income_inr`, `is_in_detention`, and `days_in_detention` are strictly excluded.
* **Prompt-Injection Isolation:** `src/agent/nemotron_agent.py` wraps candidate summaries in XML tags and rejects any LLM response referencing a `case_id` outside the submitted candidate list.
* **Optimistic Concurrency & Audit Trail:** Mutations carry `version` checks and record structured before/after entries in `audit_logs`.
