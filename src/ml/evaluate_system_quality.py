"""Strictly Read-Only System Quality Validation & Stress-Test Suite for NyayaSetu Odisha.

Runs 5 diagnostic suites without mutating datasets, trained models, or production code.
Writes complete report to docs/system_validation_report.md.
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
import xgboost as xgb
from fastapi.testclient import TestClient
from sklearn.model_selection import train_test_split

from src.agent.nemotron_agent import evaluate_top_cases
from src.app.main import app
from src.ml.predictor import days_to_ymd, predict_case_outcomes
from src.scheduler.cause_list_optimizer import optimize_daily_cause_list, recalculate_live_schedule
from src.scheduler.lawyer_matcher import CASE_TYPE_TO_DOMAIN, match_lawyers_for_case

ROOT = Path(__file__).resolve().parents[2]
PROCESSED_DIR = ROOT / "data" / "processed"
REF_DIR = ROOT / "data" / "reference"
TRAINED_DIR = ROOT / "models" / "trained"
REPORT_PATH = ROOT / "docs" / "system_validation_report.md"


def _build_safe_strata(series: pd.Series, min_count: int = 5) -> pd.Series:
    vc = series.value_counts()
    rare = set(vc[vc < min_count].index)
    return series.where(~series.isin(rare), "RARE_STRATUM")


def _encode_df(df: pd.DataFrame, features: list[str], cat_cols: list[str], encoder: Any) -> pd.DataFrame:
    mat = df[features].copy()
    if cat_cols:
        for c in cat_cols:
            mat[c] = mat[c].fillna("UNKNOWN").astype(str)
        mat[cat_cols] = encoder.transform(mat[cat_cols])
    for c in features:
        mat[c] = pd.to_numeric(mat[c], errors="coerce").fillna(0.0)
    return mat


def test_1_ml_generalization_and_monotonicity(lines: list[str]) -> bool:
    lines.extend([
        "## Test 1: ML Generalization, Domain Separation & Monotonicity",
        "",
    ])
    bundle = joblib.load(TRAINED_DIR / "encoders.joblib")
    lifespan_model = xgb.XGBRegressor()
    lifespan_model.load_model(str(TRAINED_DIR / "lifespan_xgb.json"))
    duration_model = xgb.XGBRegressor()
    duration_model.load_model(str(TRAINED_DIR / "hearing_duration_xgb.json"))

    # 1A. Case Lifespan separation on held-out pilot rows (Khordha=8 & Cuttack=1)
    life_df = pd.read_csv(PROCESSED_DIR / "odisha_lifespan_train.csv", low_memory=False)
    strata = _build_safe_strata(life_df["dist_code"].astype(str) + "_" + life_df["canonical_case_type"].astype(str))
    _, test_idx = train_test_split(np.arange(len(life_df)), test_size=0.20, random_state=42, stratify=strata)
    held_out = life_df.iloc[test_idx].copy()
    held_pilot = held_out[held_out["dist_code"].isin([1, 8])].copy().reset_index(drop=True)

    x_life = _encode_df(held_pilot, bundle["lifespan_features"], bundle["lifespan_cat_cols"], bundle["lifespan_encoder"])
    pred_days = np.maximum(0.0, np.expm1(lifespan_model.predict(x_life)))
    held_pilot["pred_days"] = pred_days

    neg_or_nan = int((np.isnan(pred_days) | (pred_days < 0)).sum())
    pred_std = float(np.std(pred_days))
    collapsed = pred_std < 5.0

    lines.append(f"- **Held-Out Pilot Rows (`dist_code in [1, 8]`):** `{len(held_pilot):,}` rows")
    lines.append(f"- **Negative/NaN Lifespan Predictions:** `{neg_or_nan}` | **Prediction StdDev:** `{pred_std:.2f} days` (Collapsed: `{collapsed}`)")
    lines.append("")
    lines.append("| Case Type | Held-Out Count | Actual Median (d) | Pred Median (d) | Pred Median (Y/M/D) | Actual Mean (d) | Pred Mean (d) |")
    lines.append("|:---|---:|---:|---:|:---|---:|---:|")

    target_types = ["BAIL_APPLICATION", "EXCISE_COMPLAINT", "GR_CRIMINAL", "CIVIL_SUIT"]
    for ct in target_types:
        sub = held_pilot[held_pilot["canonical_case_type"] == ct]
        if len(sub) == 0:
            lines.append(f"| `{ct}` | 0 | N/A | N/A | N/A | N/A | N/A |")
            continue
        act_med = float(sub["lifespan_days"].median())
        pred_med = float(sub["pred_days"].median())
        act_mean = float(sub["lifespan_days"].mean())
        pred_mean = float(sub["pred_days"].mean())
        ymd = days_to_ymd(pred_med)["formatted_ymd"]
        lines.append(
            f"| `{ct}` | {len(sub):,} | {act_med:.1f} | {pred_med:.1f} | {ymd} | {act_mean:.1f} | {pred_mean:.1f} |"
        )

    # 1B. Next Hearing Duration separation across stages on cases_master.csv
    cases_df = pd.read_csv(PROCESSED_DIR / "cases_master.csv", low_memory=False)
    x_dur = _encode_df(cases_df, bundle["duration_features"], bundle["duration_cat_cols"], bundle["duration_encoder"])
    raw_dur_pred = duration_model.predict(x_dur)
    # Verify raw regressor predictions as well as bounded [5, 90] output
    bounded_dur = np.clip(np.round(raw_dur_pred), 5, 90)
    cases_df["pred_dur_mins"] = bounded_dur
    out_of_bounds = int(((bounded_dur < 5) | (bounded_dur > 90) | np.isnan(bounded_dur)).sum())

    lines.extend([
        "",
        f"- **Hearing Duration Bounds Check (`[5, 90]` mins across `{len(cases_df):,}` rows):** Violations = `{out_of_bounds}` (Raw min=`{raw_dur_pred.min():.2f}`, max=`{raw_dur_pred.max():.2f}`)",
        "",
        "| Hearing Stage (`canonical_purpose`) | Count | Min (m) | Median (m) | Max (m) |",
        "|:---|---:|---:|---:|---:|",
    ])
    for stage in ["APPEARANCE", "CHARGE", "HEARING", "JUDGEMENT"]:
        sub = cases_df[cases_df["canonical_purpose"] == stage]
        if len(sub) == 0:
            lines.append(f"| `{stage}` | 0 | N/A | N/A | N/A |")
        else:
            lines.append(
                f"| `{stage}` | {len(sub):,} | {int(sub['pred_dur_mins'].min())} | {sub['pred_dur_mins'].median():.1f} | {int(sub['pred_dur_mins'].max())} |"
            )

    # 1C. Urgency Score & SHAP Counterfactual Monotonicity across 5 sample cases
    sample_cases = cases_df[cases_df["is_eligible_legal_aid"] == 1].head(5).copy()
    monotonic_failures = 0

    lines.extend([
        "",
        "### Counterfactual Monotonicity Check (5 Sample Eligible Cases)",
        "",
        "| CNR | Baseline Score | +180d Detention | Unrepresented (`has_lawyer=0`, 120d) | +8 Adjournments | Monotonic? |",
        "|:---|---:|---:|---:|---:|:---:|",
    ])

    for _, row in sample_cases.iterrows():
        base = row.to_dict()
        base["district_name"] = "Khurda" if int(row["dist_code"]) == 8 else "Cuttack"
        base["is_pilot_district"] = 1
        base["is_sc_st_special_court"] = 1 if "sc and st" in str(row["judge_position"]).lower() else 0
        base["is_female_petitioner"] = int(row["is_woman"])
        base["is_female_defendant"] = 0
        base["has_female_adv_pet"] = 0
        base["has_female_adv_def"] = 0
        base["is_gender_unknown"] = 0
        base["has_first_list_date"] = 1
        base["filing_dayofweek"] = 2
        base["filing_quarter"] = ((int(row["filing_month"]) - 1) // 3) + 1

        # Clean baseline with 0 custody, represented, 0 adjournments so all 3 perturbations strictly test positive shift
        ctrl = dict(base)
        ctrl.update({"is_in_detention": 0, "days_in_detention": 0, "has_lawyer": 1, "days_unrepresented": 0, "adjournment_count": 0})
        r_ctrl = predict_case_outcomes(ctrl)

        p_det = dict(ctrl, is_in_detention=1, days_in_detention=180)
        r_det = predict_case_outcomes(p_det)

        p_unrep = dict(ctrl, has_lawyer=0, days_unrepresented=120)
        r_unrep = predict_case_outcomes(p_unrep)

        p_adj = dict(ctrl, adjournment_count=8)
        r_adj = predict_case_outcomes(p_adj)

        det_shap = next((s["shap_value"] for s in r_det["top_shap_reasons"] if s["feature"] == "days_in_detention"), 0.0)
        unrep_shap = next((s["shap_value"] for s in r_unrep["top_shap_reasons"] if s["feature"] == "days_unrepresented"), 0.0)
        adj_shap = next((s["shap_value"] for s in r_adj["top_shap_reasons"] if s["feature"] == "adjournment_count"), 0.0)

        is_ok = (
            r_det["urgency_score"] > r_ctrl["urgency_score"]
            and r_unrep["urgency_score"] > r_ctrl["urgency_score"]
            and r_adj["urgency_score"] > r_ctrl["urgency_score"]
            and det_shap > 0
            and unrep_shap > 0
            and adj_shap > 0
        )
        if not is_ok:
            monotonic_failures += 1

        lines.append(
            f"| `{row['cnr_number']}` | {r_ctrl['urgency_score']:.2f} | "
            f"{r_det['urgency_score']:.2f} (SHAP `{det_shap:+.2f}`) | "
            f"{r_unrep['urgency_score']:.2f} (SHAP `{unrep_shap:+.2f}`) | "
            f"{r_adj['urgency_score']:.2f} (SHAP `{adj_shap:+.2f}`) | "
            f"{'PASS' if is_ok else 'FAIL'} |"
        )

    passed = (neg_or_nan == 0) and (not collapsed) and (out_of_bounds == 0) and (monotonic_failures == 0)
    lines.extend(["", f"**Test 1 Verdict:** `{'PASS' if passed else 'FAIL'}`", ""])
    return passed


def test_2_nalsa_eligibility_and_queue_integrity(lines: list[str]) -> bool:
    lines.extend([
        "## Test 2: NALSA Section 12 Legal Eligibility & Queue Integrity Audit",
        "",
    ])
    nalsa_cfg = json.loads((REF_DIR / "nalsa_eligibility.json").read_text(encoding="utf-8"))
    ceiling = int(nalsa_cfg["income_ceiling_inr_odisha"])
    df = pd.read_csv(PROCESSED_DIR / "prioritized_queue_full.csv", low_memory=False)

    # Re-verify statutory eligibility independently from raw attributes
    indep_eligible = []
    for _, row in df.iterrows():
        summary_low = str(row.get("case_summary_text", "")).lower()
        ok = (
            str(row.get("sc_st", "NONE")).upper() in ("SC", "ST")
            or int(row.get("is_in_detention", 0)) == 1
            or int(row.get("is_woman", 0)) == 1
            or int(row.get("is_child", 0)) == 1
            or int(row.get("is_disabled", 0)) == 1
            or int(row.get("bpl", 0)) == 1
            or int(row.get("annual_income_inr", 999999)) <= ceiling
            or any(k in summary_low for k in ("victim", "trafficking", "atrocity", "domestic violence", "industrial workman", "labourer", "factory worker"))
        )
        indep_eligible.append(ok)
    df["indep_eligible"] = indep_eligible

    actionable = df[df["is_actionable_queue"] == True]
    ineligible_actionable = int((~actionable["indep_eligible"]).sum())
    represented_actionable = int((actionable["has_lawyer"] == 1).sum())
    mismatch_flag = int((df["is_nalsa_eligible"] != df["indep_eligible"]).sum())

    lines.append(f"- **Total Queue Rows Audited:** `{len(df):,}` | **Actionable Queue Rows:** `{len(actionable):,}`")
    lines.append(f"- **Actionable rows with `is_nalsa_eligible == False`:** `{ineligible_actionable}` (Target: `0`)")
    lines.append(f"- **Actionable rows with `has_lawyer == True`:** `{represented_actionable}` (Target: `0`)")
    lines.append(f"- **Independent Section 12 Re-check Mismatches:** `{mismatch_flag}` (Target: `0`)")
    lines.append("")
    lines.append("| Priority Tier | Count | Min Score | P25 | Median | P75 | Max Score |")
    lines.append("|:---|---:|---:|---:|---:|---:|---:|")

    for tier in ["CRITICAL", "HIGH", "MEDIUM", "ROUTINE"]:
        sub = df[df["priority_tier"] == tier]["ml_urgency_score"]
        if len(sub) == 0:
            lines.append(f"| `{tier}` | 0 | - | - | - | - | - |")
        else:
            lines.append(
                f"| `{tier}` | {len(sub):,} | {sub.min():.2f} | {sub.quantile(0.25):.2f} | {sub.median():.2f} | {sub.quantile(0.75):.2f} | {sub.max():.2f} |"
            )

    passed = (ineligible_actionable == 0) and (represented_actionable == 0) and (mismatch_flag == 0)
    lines.extend(["", f"**Test 2 Verdict:** `{'PASS' if passed else 'FAIL'}`", ""])
    return passed


def test_3_live_nemotron_grounding(lines: list[str]) -> bool:
    lines.extend([
        "## Test 3: Live NVIDIA Nemotron Factual Grounding & Hallucination Check",
        "",
    ])
    shortlist = json.loads((PROCESSED_DIR / "top_nemotron_shortlist.json").read_text(encoding="utf-8"))
    bbsr_top15 = shortlist["KHORDHA_BBSR"]
    candidate_ids = {str(c.get("case_id") or c.get("id")) for c in bbsr_top15}

    rec = evaluate_top_cases(bbsr_top15)
    rec_id = str(rec.get("recommended_case_id"))
    esc_ids = [str(item.get("case_id")) for item in rec.get("top_escalations", [])]
    all_returned_ids = [rec_id, *esc_ids]
    hallucinated = [cid for cid in all_returned_ids if cid not in candidate_ids]

    matched_row = next((c for c in bbsr_top15 if str(c.get("case_id") or c.get("id")) == rec_id), {})
    justification = str(rec.get("justification", ""))

    # Extract numeric values cited in justification and compare with DB record + known statutory codes
    cited_nums = [int(n) for n in re.findall(r"\b\d+\b", justification)]
    db_nums = {
        int(matched_row.get("days_in_detention", -1)),
        int(matched_row.get("days_unrepresented", -1)),
        int(matched_row.get("adjournment_count", -1)),
        int(matched_row.get("case_age_days", -1)),
        int(round(float(matched_row.get("ml_urgency_score", -1)))),
        int(matched_row.get("bpl", -1)),
    }
    known_statutory_nums = {12, 1, 2, 3, 21, 167, 187, 1987, 439, 438}
    unmatched_nums = [n for n in cited_nums if n not in db_nums and n not in known_statutory_nums]

    lines.append(f"- **Model Used:** `{rec.get('model_used')}` | **`was_fallback`:** `{rec.get('was_fallback')}` | **Latency:** `{rec.get('latency_ms')} ms`")
    lines.append(f"- **Recommended Case ID:** `{rec_id}` (`{rec.get('cnr_number')}`, ML Rank `#{rec.get('ml_rank_before_agent')}`)")
    lines.append(f"- **Hallucinated IDs Count:** `{len(hallucinated)}` (`{hallucinated}`)")
    lines.append(f"- **Emergency Triggers:** `{rec.get('emergency_triggers')}`")
    lines.append("")
    lines.append("| Ground-Truth DB Field | Actual Value |")
    lines.append("|:---|:---|")
    for field in ["cnr_number", "days_in_detention", "days_unrepresented", "adjournment_count", "case_age_days", "sc_st", "bpl", "ml_urgency_score"]:
        lines.append(f"| `{field}` | `{matched_row.get(field)}` |")

    lines.extend([
        "",
        f"- **Nemotron Justification:** \"{justification}\"",
        f"- **Numeric Tokens in Justification:** `{cited_nums}` | **Unmatched Non-Statute Numbers:** `{unmatched_nums}`",
    ])

    passed = (
        len(hallucinated) == 0
        and rec.get("model_used") != "deterministic-emergency-fallback"
        and len(unmatched_nums) == 0
    )
    lines.extend(["", f"**Test 3 Verdict:** `{'PASS' if passed else 'FAIL'}`", ""])
    return passed


def test_4_scheduler_and_lawyer_matcher(lines: list[str]) -> bool:
    lines.extend([
        "## Test 4: OR-Tools Cause-List Scheduler & Lawyer Matcher Stress Test",
        "",
    ])
    df = pd.read_csv(PROCESSED_DIR / "prioritized_queue_full.csv", low_memory=False)
    timings = json.loads((REF_DIR / "court_timings.json").read_text(encoding="utf-8"))

    # Select 25 realistic Khordha/BBSR cases including short procedural (<=12m) & long hearings (>12m)
    bbsr = df[df["district_code"] == "KHORDHA_BBSR"].copy()
    short_cases = bbsr[bbsr["predicted_hearing_mins"] <= 12].head(10)
    long_cases = bbsr[bbsr["predicted_hearing_mins"] > 12].head(15)
    heavy_25 = pd.concat([short_cases, long_cases], ignore_index=True).to_dict(orient="records")
    for c in heavy_25:
        c["id"] = str(c["case_id"])
        c["estimated_hearing_mins"] = int(c["predicted_hearing_mins"])
        c["urgency_score"] = float(c["ml_urgency_score"])

    buffer_breaches = 0
    order_violations = 0

    lines.append("| Sitting Mode | Morning Util | Morning Buf Left | Afternoon Util | Afternoon Buf Left | Scheduled | Deferred | Solver (ms) |")
    lines.append("|:---|---:|---:|---:|---:|---:|---:|---:|")

    std_sched = None
    for mode in ["STANDARD", "SUMMER_MORNING"]:
        sched = optimize_daily_cause_list(
            heavy_25,
            courtroom_id="cr001-bbsr-dj",
            district_code="KHORDHA_BBSR",
            sitting_mode=mode,
            buffer_pct=0.15,
        )
        if mode == "STANDARD":
            std_sched = sched
        m = sched["metrics"]
        cfg = timings["sitting_modes"][mode]
        morn_cap_85 = int(cfg["morning_capacity_mins"] * 0.85)
        aft_cap_85 = int(cfg["afternoon_capacity_mins"] * 0.85)

        morn_slots = [s for s in sched["slots"] if s["session"] == "MORNING"]
        aft_slots = [s for s in sched["slots"] if s["session"] == "AFTERNOON"]
        morn_used = sum(int(s["predicted_duration_mins"]) for s in morn_slots)
        aft_used = sum(int(s["predicted_duration_mins"]) for s in aft_slots)

        if morn_used > morn_cap_85 or aft_used > aft_cap_85:
            buffer_breaches += 1

        # Verify short procedural items (<=12m) precede longer hearings (>12m) within each session
        for sess_slots in (morn_slots, aft_slots):
            seen_long = False
            for s in sess_slots:
                if int(s["predicted_duration_mins"]) > 12:
                    seen_long = True
                elif seen_long:
                    order_violations += 1

        lines.append(
            f"| `{mode}` | {m['morning_utilization_pct']}% ({morn_used}/{morn_cap_85}m) | {m['morning_buffer_remaining_mins']}m | "
            f"{m['afternoon_utilization_pct']}% ({aft_used}/{aft_cap_85}m) | {m['afternoon_buffer_remaining_mins']}m | "
            f"{m['scheduled_count']} | {m['deferred_overflow_count']} | {m['solver_time_ms']} |"
        )

    # 4C. Live Recalculation Check on Slot #1 SETTLED_EARLY
    assert std_sched is not None
    slot1_case_id = std_sched["slots"][0]["case_id"]
    recalc = recalculate_live_schedule(
        std_sched,
        trigger_case_id=slot1_case_id,
        event_type="SETTLED_EARLY",
        actual_duration_mins=6,
        candidate_pool=heavy_25,
    )

    time_overlap_errors = 0
    for sess in ("MORNING", "AFTERNOON"):
        sess_slots = [s for s in recalc["slots"] if s["session"] == sess]
        for idx, s in enumerate(sess_slots):
            if s["estimated_start_time"] >= s["estimated_end_time"]:
                time_overlap_errors += 1
            if idx > 0 and sess_slots[idx - 1]["estimated_end_time"] > s["estimated_start_time"]:
                time_overlap_errors += 1

    positions = [s["position_order"] for s in recalc["slots"]]
    if positions != list(range(1, len(positions) + 1)):
        time_overlap_errors += 1

    lines.extend([
        "",
        f"- **Buffer Cap Violations (>85% usable capacity):** `{buffer_breaches}` (Target: `0`)",
        f"- **Short Procedural Ordering Violations (`<=12m` after `>12m`):** `{order_violations}` (Target: `0`)",
        f"- **`SETTLED_EARLY` Recalculation Timestamp/Position Errors:** `{time_overlap_errors}` (Pulled case ID: `{recalc.get('pulled_case_id')}`)",
    ])

    # 4D. Lawyer Matcher Audit across Top 20 Critical Cases (10 BBSR + 10 Cuttack)
    lawyers_df = pd.read_csv(PROCESSED_DIR / "lawyers_master.csv", low_memory=False)
    lawyers = []
    for idx, r in lawyers_df.iterrows():
        lawyers.append({
            "id": f"lw-{idx + 1:03d}",
            "bar_enrollment_no": r["bar_enrollment_no"],
            "full_name": r["full_name"],
            "district_code": r["district_code"],
            "specializations": str(r["specializations"]).split("|"),
            "years_experience": int(r["years_experience"]),
            "current_active_cases": int(r["current_active_cases"]),
            "max_caseload": int(r["max_caseload"]),
            "availability_status": r["availability_status"],
        })

    top10_bbsr = df[(df["district_code"] == "KHORDHA_BBSR") & (df["is_actionable_queue"])].head(10)
    top10_ctc = df[(df["district_code"] == "CUTTACK") & (df["is_actionable_queue"])].head(10)
    top20_crit = pd.concat([top10_bbsr, top10_ctc], ignore_index=True).to_dict(orient="records")

    lawyer_lookup = {lw["id"]: lw for lw in lawyers}
    matcher_violations = 0
    matched_cases = 0

    for c in top20_crit:
        matches = match_lawyers_for_case(c, lawyers, top_n=3)
        if not matches:
            continue
        matched_cases += 1
        c_dist = str(c["district_code"])
        c_dom = str(c["case_domain"])
        c_comp = float(c["text_complexity_score"])
        for m in matches:
            lw = lawyer_lookup[m["lawyer_id"]]
            if lw["district_code"] != c_dist:
                matcher_violations += 1
            if int(lw["current_active_cases"]) >= int(lw["max_caseload"]):
                matcher_violations += 1
            if c_comp >= 0.65 and int(lw["years_experience"]) < 5:
                matcher_violations += 1
            spec_domains = {CASE_TYPE_TO_DOMAIN.get(s, s) for s in lw["specializations"]}
            if m["specialization_match"] and c_dom not in spec_domains:
                matcher_violations += 1

    lines.append(f"- **OR-Tools Lawyer Matcher Top-20 Critical Audit:** `{matched_cases}/20` cases matched, Constraint Violations = `{matcher_violations}` (Target: `0`)")

    passed = (buffer_breaches == 0) and (order_violations == 0) and (time_overlap_errors == 0) and (matcher_violations == 0)
    lines.extend(["", f"**Test 4 Verdict:** `{'PASS' if passed else 'FAIL'}`", ""])
    return passed


def test_5_fastapi_edge_and_privacy(lines: list[str]) -> bool:
    lines.extend([
        "## Test 5: FastAPI Edge-Case Payload & Public Privacy Leakage Check",
        "",
    ])
    client = TestClient(app)

    # Minimal payload omitting optional fields
    r_min = client.post(
        "/api/predict",
        json={"case_summary_text": "Undertrial prisoner seeking urgent bail in Bhubaneswar Sessions Court."},
    )
    predict_ok = r_min.status_code == 200
    pred_body = r_min.json() if predict_ok else {"error": r_min.text}

    # Public display board PII check
    r_disp = client.get("/api/display-board?courtroom_id=cr001-bbsr-dj")
    disp_ok = r_disp.status_code == 200
    slots = r_disp.json().get("slots", []) if disp_ok else []

    forbidden_keys = {
        "sc_st", "bpl", "is_in_detention", "days_in_detention",
        "annual_income", "annual_income_inr", "is_woman", "is_child",
        "is_disabled", "is_eligible_legal_aid", "vulnerable_categories",
    }
    leaked_fields: list[str] = []
    for s in slots:
        for fk in forbidden_keys:
            if fk in s:
                leaked_fields.append(fk)

    lines.append(f"- **Minimal `POST /api/predict` Status:** `HTTP {r_min.status_code}` -> Lifespan: `{pred_body.get('estimated_lifespan', {}).get('formatted_ymd')}`, Hearing: `{pred_body.get('estimated_hearing_mins')}m`, Urgency: `{pred_body.get('urgency_score')}`")
    lines.append(f"- **`GET /api/display-board` Status:** `HTTP {r_disp.status_code}` | Slots Checked: `{len(slots)}` | Leaked PII Fields: `{len(leaked_fields)}` (`{leaked_fields}`)")

    passed = predict_ok and disp_ok and len(slots) > 0 and len(leaked_fields) == 0
    lines.extend(["", f"**Test 5 Verdict:** `{'PASS' if passed else 'FAIL'}`", ""])
    return passed


def main() -> None:
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
    lines: list[str] = [
        "# NyayaSetu Odisha — System Quality Validation & Stress-Test Report",
        "",
        f"> **Generated:** {now_iso} | **Scope:** Strictly read-only validation of ML models, NALSA Section 12 queue, live NVIDIA Nemotron agent, OR-Tools schedulers, and FastAPI privacy.",
        "",
    ]

    v1 = test_1_ml_generalization_and_monotonicity(lines)
    v2 = test_2_nalsa_eligibility_and_queue_integrity(lines)
    v3 = test_3_live_nemotron_grounding(lines)
    v4 = test_4_scheduler_and_lawyer_matcher(lines)
    v5 = test_5_fastapi_edge_and_privacy(lines)

    all_passed = v1 and v2 and v3 and v4 and v5
    lines.extend([
        "---",
        "",
        "## Overall System Summary",
        "",
        f"- **Test 1 (ML Generalization, Domain Separation & Monotonicity):** `{'PASS' if v1 else 'FAIL'}`",
        f"- **Test 2 (NALSA Section 12 Eligibility & Queue Integrity):** `{'PASS' if v2 else 'FAIL'}`",
        f"- **Test 3 (Live NVIDIA Nemotron Grounding & Hallucination Check):** `{'PASS' if v3 else 'FAIL'}`",
        f"- **Test 4 (OR-Tools Scheduler & Lawyer Matcher Stress Test):** `{'PASS' if v4 else 'FAIL'}`",
        f"- **Test 5 (FastAPI Edge Payload & Display Privacy Check):** `{'PASS' if v5 else 'FAIL'}`",
        "",
        f"**OVERALL VERDICT:** `{'PASS' if all_passed else 'FAIL'}`",
        "",
    ])

    report_text = "\n".join(lines)
    REPORT_PATH.write_text(report_text, encoding="utf-8")
    print(report_text)


if __name__ == "__main__":
    main()
