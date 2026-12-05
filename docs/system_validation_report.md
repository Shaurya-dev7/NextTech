# NyayaSetu Odisha — System Quality Validation & Stress-Test Report

> **Generated:** 2026-11-29 19:11:13 UTC | **Scope:** Strictly read-only validation of ML models, NALSA Section 12 queue, live NVIDIA Nemotron agent, OR-Tools schedulers, and FastAPI privacy.

## Test 1: ML Generalization, Domain Separation & Monotonicity

- **Held-Out Pilot Rows (`dist_code in [1, 8]`):** `1,715` rows
- **Negative/NaN Lifespan Predictions:** `0` | **Prediction StdDev:** `113.98 days` (Collapsed: `False`)

| Case Type | Held-Out Count | Actual Median (d) | Pred Median (d) | Pred Median (Y/M/D) | Actual Mean (d) | Pred Mean (d) |
|:---|---:|---:|---:|:---|---:|---:|
| `BAIL_APPLICATION` | 751 | 11.0 | 11.6 | 12 Days | 16.1 | 12.8 |
| `EXCISE_COMPLAINT` | 223 | 14.0 | 13.1 | 13 Days | 60.2 | 54.9 |
| `GR_CRIMINAL` | 190 | 83.5 | 76.0 | 2 Months, 16 Days | 190.6 | 173.2 |
| `CIVIL_SUIT` | 90 | 139.5 | 114.6 | 3 Months, 25 Days | 188.5 | 126.4 |

- **Hearing Duration Bounds Check (`[5, 90]` mins across `4,000` rows):** Violations = `0` (Raw min=`8.44`, max=`91.56`)

| Hearing Stage (`canonical_purpose`) | Count | Min (m) | Median (m) | Max (m) |
|:---|---:|---:|---:|---:|
| `APPEARANCE` | 774 | 14 | 27.0 | 43 |
| `CHARGE` | 51 | 33 | 49.0 | 67 |
| `HEARING` | 562 | 30 | 48.0 | 61 |
| `JUDGEMENT` | 70 | 30 | 43.5 | 58 |

### Counterfactual Monotonicity Check (5 Sample Eligible Cases)

| CNR | Baseline Score | +180d Detention | Unrepresented (`has_lawyer=0`, 120d) | +8 Adjournments | Monotonic? |
|:---|---:|---:|---:|---:|:---:|
| `ODKH030020922018` | 22.37 | 51.59 (SHAP `+18.17`) | 49.12 (SHAP `+14.70`) | 35.87 (SHAP `+4.44`) | PASS |
| `ODKH030001202018` | 13.86 | 43.73 (SHAP `+18.06`) | 37.33 (SHAP `+14.35`) | 28.47 (SHAP `+4.63`) | PASS |
| `ODKH020011232018` | 27.07 | 57.12 (SHAP `+18.43`) | 52.32 (SHAP `+14.32`) | 41.80 (SHAP `+4.49`) | PASS |
| `ODKH020048662018` | 24.89 | 55.53 (SHAP `+18.56`) | 50.53 (SHAP `+14.52`) | 39.17 (SHAP `+4.55`) | PASS |
| `ODKH010026542018` | 16.49 | 46.50 (SHAP `+18.59`) | 41.28 (SHAP `+14.43`) | 30.12 (SHAP `+4.47`) | PASS |

**Test 1 Verdict:** `PASS`

## Test 2: NALSA Section 12 Legal Eligibility & Queue Integrity Audit

- **Total Queue Rows Audited:** `4,000` | **Actionable Queue Rows:** `1,401`
- **Actionable rows with `is_nalsa_eligible == False`:** `0` (Target: `0`)
- **Actionable rows with `has_lawyer == True`:** `0` (Target: `0`)
- **Independent Section 12 Re-check Mismatches:** `0` (Target: `0`)

| Priority Tier | Count | Min Score | P25 | Median | P75 | Max Score |
|:---|---:|---:|---:|---:|---:|---:|
| `CRITICAL` | 57 | 80.50 | 82.14 | 83.77 | 87.32 | 94.22 |
| `HIGH` | 313 | 60.01 | 62.30 | 64.96 | 70.62 | 79.98 |
| `MEDIUM` | 1,125 | 40.01 | 43.97 | 49.93 | 54.06 | 59.96 |
| `ROUTINE` | 2,505 | 1.38 | 12.98 | 22.04 | 33.15 | 39.99 |

**Test 2 Verdict:** `PASS`

## Test 3: Live NVIDIA Nemotron Factual Grounding & Hallucination Check

- **Model Used:** `nvidia/nemotron-3.5-lightning-30b-a3b` | **`was_fallback`:** `False` | **Latency:** `3881 ms`
- **Recommended Case ID:** `11-08-04-215700006062018` (`ODKH020068562018`, ML Rank `#3`)
- **Hallucinated IDs Count:** `0` (`[]`)
- **Emergency Triggers:** `['prolonged_detention_243_days', 'unrepresented_148_days', 'bpl_1_SC_status']`

| Ground-Truth DB Field | Actual Value |
|:---|:---|
| `cnr_number` | `ODKH020068562018` |
| `days_in_detention` | `243` |
| `days_unrepresented` | `148` |
| `adjournment_count` | `9` |
| `case_age_days` | `314` |
| `sc_st` | `SC` |
| `bpl` | `1` |
| `ml_urgency_score` | `87.31999969482422` |

- **Nemotron Justification:** "SC BPL petitioner with 243 days detention and 148 days unrepresented exceeds CrPC 167(2) statutory bail window. Prolonged incarceration without counsel combined with economic vulnerability constitutes a statutory emergency requiring immediate DLSA intervention."
- **Numeric Tokens in Justification:** `[243, 148, 167, 2]` | **Unmatched Non-Statute Numbers:** `[]`

**Test 3 Verdict:** `PASS`

## Test 4: OR-Tools Cause-List Scheduler & Lawyer Matcher Stress Test

| Sitting Mode | Morning Util | Morning Buf Left | Afternoon Util | Afternoon Buf Left | Scheduled | Deferred | Solver (ms) |
|:---|---:|---:|---:|---:|---:|---:|---:|
| `STANDARD` | 84.0% (126/127m) | 24m | 85.0% (153/153m) | 27m | 15 | 10 | 131 |
| `SUMMER_MORNING` | 84.7% (127/127m) | 23m | 84.0% (126/127m) | 24m | 14 | 11 | 423 |

- **Buffer Cap Violations (>85% usable capacity):** `0` (Target: `0`)
- **Short Procedural Ordering Violations (`<=12m` after `>12m`):** `0` (Target: `0`)
- **`SETTLED_EARLY` Recalculation Timestamp/Position Errors:** `0` (Pulled case ID: `None`)
- **OR-Tools Lawyer Matcher Top-20 Critical Audit:** `20/20` cases matched, Constraint Violations = `0` (Target: `0`)

**Test 4 Verdict:** `PASS`

## Test 5: FastAPI Edge-Case Payload & Public Privacy Leakage Check

- **Minimal `POST /api/predict` Status:** `HTTP 200` -> Lifespan: `1 Month, 18 Days`, Hearing: `34m`, Urgency: `56.82`
- **`GET /api/display-board` Status:** `HTTP 200` | Slots Checked: `8` | Leaked PII Fields: `0` (`[]`)

**Test 5 Verdict:** `PASS`

---

## Overall System Summary

- **Test 1 (ML Generalization, Domain Separation & Monotonicity):** `PASS`
- **Test 2 (NALSA Section 12 Eligibility & Queue Integrity):** `PASS`
- **Test 3 (Live NVIDIA Nemotron Grounding & Hallucination Check):** `PASS`
- **Test 4 (OR-Tools Scheduler & Lawyer Matcher Stress Test):** `PASS`
- **Test 5 (FastAPI Edge Payload & Display Privacy Check):** `PASS`

**OVERALL VERDICT:** `PASS`
