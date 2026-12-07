# Security & Data Privacy Policy

**NyayaSetu Odisha** processes sensitive judicial metadata and Section 12 legal-aid eligibility indicators (such as SC/ST status, BPL status, annual income, and judicial custody duration). Security and litigant privacy are foundational design constraints.

---

## Built-In Security & Privacy Controls

1. **Zero-PII Public Display Projections:**
   - Public endpoints (`GET /api/display-board`, `GET /api/v1/public/display/{courtroom_id}`, `GET /api/v1/public/track/{cnr_number}`) strictly project non-sensitive scheduling fields (`slot_index`, `cnr_number`, `case_type`, `hearing_stage`, `estimated_calling_window`, `live_status`).
   - Fields `sc_st`, `bpl`, `annual_income_inr`, `is_in_detention`, `days_in_detention`, and `vulnerable_categories` are explicitly stripped and asserted absent in automated tests.
2. **Prompt-Injection Defense for LLM Triage:**
   - Unstructured `case_summary_text` sent to NVIDIA Nemotron (`src/agent/nemotron_agent.py`) is wrapped inside strict XML delimiters with explicit instructions to treat candidate summaries strictly as untrusted data.
   - Output `recommended_case_id` is validated against the exact submitted candidate ID set to eliminate hallucinated or injected IDs.
3. **Role-Based Access Control (RBAC):**
   - Mutating actions (case intake, recalculation, lawyer assignment, schedule generation, live recalculation) enforce role checks via `src/app/auth.py` (`dlsa_officer`, `courtmaster`, `judge`, `admin`).
4. **Secret Hygiene:**
   - All credentials (`NVIDIA_API_KEY`, `OPENROUTER_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) are loaded via environment variables and excluded from version control via `.gitignore` and `.dockerignore`.

---

## Reporting a Vulnerability

If you discover a security vulnerability, privacy leak, or authentication bypass:

1. **Do not** open a public GitHub issue with exploit details.
2. Report privately via GitHub **Security Advisories** (`Security` tab -> `Report a vulnerability`) or contact the maintainer directly via GitHub profile `@Shaurya-dev7`.
3. Include steps to reproduce, affected endpoints/files, and potential impact.

We aim to acknowledge reports within **48 hours** and provide a remediation plan within **7 days**.
