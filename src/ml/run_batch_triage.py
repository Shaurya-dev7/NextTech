"""Offline Batch Legal Aid Filter, ML Scoring, SHAP Attribution & Live Nemotron Shortlist Pipeline."""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
import shap
import xgboost as xgb

from src.agent.nemotron_agent import evaluate_top_cases
from src.ml.predictor import SHAP_HUMAN_LABELS, TRAINED_DIR, days_to_ymd

ROOT = Path(__file__).resolve().parents[2]
PROCESSED_DIR = ROOT / "data" / "processed"
REF_DIR = ROOT / "data" / "reference"
CASES_MASTER_PATH = PROCESSED_DIR / "cases_master.csv"
FULL_QUEUE_CSV = PROCESSED_DIR / "prioritized_queue_full.csv"
SHORTLIST_JSON = PROCESSED_DIR / "top_nemotron_shortlist.json"
NEMOTRON_RESULTS_JSON = PROCESSED_DIR / "nemotron_triage_results.json"


def _evaluate_nalsa_section12(row: pd.Series, income_ceiling: int) -> tuple[bool, str]:
    """Gate 1: Check Section 12 Legal Services Authorities Act (with Odisha income limit)."""
    reasons: list[str] = []
    sc_st = str(row.get("sc_st", "NONE")).upper()
    if sc_st in ("SC", "ST"):
        reasons.append(f"Section 12(a): {sc_st} Category")
    if int(row.get("is_in_detention", 0)) == 1:
        reasons.append(f"Section 12(g): Judicial Custody ({int(row.get('days_in_detention', 0))}d)")
    if int(row.get("is_woman", 0)) == 1:
        reasons.append("Section 12(c): Woman")
    if int(row.get("is_child", 0)) == 1:
        reasons.append("Section 12(c): Child/Juvenile")
    if int(row.get("is_disabled", 0)) == 1:
        reasons.append("Section 12(d): Person with Disability")

    summary_low = str(row.get("case_summary_text", "")).lower()
    if any(k in summary_low for k in ("victim", "trafficking", "atrocity", "domestic violence")):
        reasons.append("Section 12(b)/(e): Victim")
    if any(k in summary_low for k in ("industrial workman", "labourer", "factory worker")):
        reasons.append("Section 12(f): Industrial Workman")

    income = int(row.get("annual_income_inr", 999999))
    if int(row.get("bpl", 0)) == 1 or income <= income_ceiling:
        reasons.append(f"Section 12(h): Income <= INR {income_ceiling:,}")

    return len(reasons) > 0, "; ".join(reasons) if reasons else "Not Eligible"


def _prepare_batch_matrix(
    df: pd.DataFrame,
    features: list[str],
    cat_cols: list[str],
    encoder: Any,
) -> pd.DataFrame:
    mat = df[features].copy()
    if cat_cols:
        for c in cat_cols:
            mat[c] = mat[c].fillna("UNKNOWN").astype(str)
        mat[cat_cols] = encoder.transform(mat[cat_cols])
    for c in features:
        mat[c] = pd.to_numeric(mat[c], errors="coerce").fillna(0.0)
    return mat


def _tier_from_score(score: float, tiers: dict[str, Any]) -> str:
    if score >= tiers["CRITICAL"]["min"]:
        return "CRITICAL"
    if score >= tiers["HIGH"]["min"]:
        return "HIGH"
    if score >= tiers["MEDIUM"]["min"]:
        return "MEDIUM"
    return "ROUTINE"


def run_batch_triage() -> dict[str, Any]:
    nalsa_cfg = json.loads((REF_DIR / "nalsa_eligibility.json").read_text(encoding="utf-8"))
    income_ceiling = int(nalsa_cfg["income_ceiling_inr_odisha"])
    tiers = nalsa_cfg["priority_tiers"]

    df = pd.read_csv(CASES_MASTER_PATH, low_memory=False)
    total_scanned = len(df)

    # Derive Model 1 auxiliary columns deterministically from real case metadata
    enriched = df.copy()
    enriched["district_name"] = np.where(enriched["dist_code"] == 8, "Khurda", "Cuttack")
    enriched["is_pilot_district"] = 1
    enriched["is_sc_st_special_court"] = (
        enriched["judge_position"].astype(str).str.lower().str.contains("sc and st|poa").astype(int)
    )
    enriched["is_female_petitioner"] = enriched["is_woman"].astype(int)
    enriched["is_female_defendant"] = 0
    enriched["has_female_adv_pet"] = 0
    enriched["has_female_adv_def"] = 0
    enriched["is_gender_unknown"] = 0
    enriched["has_first_list_date"] = 1
    enriched["filing_dayofweek"] = 2
    enriched["filing_quarter"] = (((enriched["filing_month"].astype(int) - 1) // 3) + 1).clip(1, 4)

    # Load trained models & encoders
    bundle = joblib.load(TRAINED_DIR / "encoders.joblib")
    lifespan_model = xgb.XGBRegressor()
    lifespan_model.load_model(str(TRAINED_DIR / "lifespan_xgb.json"))

    duration_model = xgb.XGBRegressor()
    duration_model.load_model(str(TRAINED_DIR / "hearing_duration_xgb.json"))

    urgency_model = xgb.XGBRegressor()
    urgency_model.load_model(str(TRAINED_DIR / "urgency_xgb.json"))

    # Gate 1: NALSA Section 12 Statutory Filter
    gate1 = [
        _evaluate_nalsa_section12(row, income_ceiling)
        for _, row in enriched.iterrows()
    ]
    df["is_nalsa_eligible"] = [g[0] for g in gate1]
    df["eligibility_reasons"] = [g[1] for g in gate1]

    # Gate 2: Batched Inference across all 4,000 rows
    x_life = _prepare_batch_matrix(
        enriched, bundle["lifespan_features"], bundle["lifespan_cat_cols"], bundle["lifespan_encoder"]
    )
    pred_days = np.maximum(0.0, np.expm1(lifespan_model.predict(x_life)))
    q25_mult = float(bundle.get("lifespan_q25_mult", 0.631))
    q75_mult = float(bundle.get("lifespan_q75_mult", 1.577))

    lifespan_objs = [
        days_to_ymd(d, low_days=d * q25_mult, high_days=d * q75_mult)
        for d in pred_days
    ]
    df["predicted_lifespan_days"] = [obj["total_days"] for obj in lifespan_objs]
    df["predicted_lifespan_ymd"] = [obj["formatted_ymd"] for obj in lifespan_objs]
    df["predicted_lifespan_range"] = [obj["range_formatted"] for obj in lifespan_objs]

    x_dur = _prepare_batch_matrix(
        enriched, bundle["duration_features"], bundle["duration_cat_cols"], bundle["duration_encoder"]
    )
    df["predicted_hearing_mins"] = np.clip(np.round(duration_model.predict(x_dur)), 5, 180).astype(int)

    x_urg = _prepare_batch_matrix(
        enriched, bundle["urgency_features"], bundle["urgency_cat_cols"], bundle["urgency_encoder"]
    )
    df["ml_urgency_score"] = np.round(np.clip(urgency_model.predict(x_urg), 0.0, 100.0), 2)
    df["priority_tier"] = [ _tier_from_score(s, tiers) for s in df["ml_urgency_score"] ]

    # Batched SHAP Attribution for every case
    explainer = shap.TreeExplainer(urgency_model)
    shap_matrix = np.asarray(explainer.shap_values(x_urg))
    urg_features = bundle["urgency_features"]
    non_svd_indices = [(idx, col) for idx, col in enumerate(urg_features) if not col.startswith("bert_svd_")]
    svd_indices = [idx for idx, col in enumerate(urg_features) if col.startswith("bert_svd_")]

    top_shap_json: list[str] = []
    top_shap_headline: list[str] = []
    for row_i in range(len(df)):
        row_shap = shap_matrix[row_i]
        items = []
        for col_idx, col_name in non_svd_indices:
            val = float(row_shap[col_idx])
            items.append({
                "feature": col_name,
                "label": SHAP_HUMAN_LABELS.get(col_name, col_name),
                "value": round(abs(val), 2),
                "signed_value": round(val, 2),
                "direction": "positive" if val >= 0 else "negative",
            })
        svd_val = float(row_shap[svd_indices].sum())
        items.append({
            "feature": "inlegalbert_semantics",
            "label": "InLegalBERT Semantic Signal",
            "value": round(abs(svd_val), 2),
            "signed_value": round(svd_val, 2),
            "direction": "positive" if svd_val >= 0 else "negative",
        })
        items.sort(key=lambda x: abs(x["signed_value"]), reverse=True)
        top4 = items[:4]
        top_shap_json.append(json.dumps(top4))
        sign = "+" if top4[0]["signed_value"] >= 0 else ""
        top_shap_headline.append(f"{top4[0]['label']} ({sign}{top4[0]['signed_value']})")

    df["top_shap_reasons"] = top_shap_json
    df["top_shap_headline"] = top_shap_headline

    # Actionable Legal Aid Queue: is_nalsa_eligible == True AND has_lawyer == False
    actionable_mask = (df["is_nalsa_eligible"] == True) & (df["has_lawyer"] == 0)
    df["is_actionable_queue"] = actionable_mask
    df["district_ml_rank"] = np.nan

    # Sort & rank separately per district
    shortlist: dict[str, list[dict[str, Any]]] = {}
    for dist in ["KHORDHA_BBSR", "CUTTACK"]:
        sub_idx = df.index[actionable_mask & (df["district_code"] == dist)].tolist()
        sub_sorted = sorted(sub_idx, key=lambda i: float(df.at[i, "ml_urgency_score"]), reverse=True)
        for rank_num, row_idx in enumerate(sub_sorted, start=1):
            df.at[row_idx, "district_ml_rank"] = rank_num

        top15_df = df.loc[sub_sorted[:15]].copy()
        shortlist_rows = []
        for _, r in top15_df.iterrows():
            rec = r.to_dict()
            rec["id"] = str(rec["case_id"])
            rec["urgency_score"] = float(rec["ml_urgency_score"])
            shortlist_rows.append(rec)
        shortlist[dist] = shortlist_rows

    # Sort full file cleanly: actionable ranked cases first, then remaining cases by score
    df_out = df.sort_values(
        by=["is_actionable_queue", "ml_urgency_score"],
        ascending=[False, False],
    ).reset_index(drop=True)

    df_out.to_csv(FULL_QUEUE_CSV, index=False)
    SHORTLIST_JSON.write_text(json.dumps(shortlist, indent=2, default=str), encoding="utf-8")

    # Step 3: Hand off Top 15 per district to Live NVIDIA Nemotron
    nemotron_results: dict[str, Any] = {
        "generated_at": datetime.utcnow().isoformat() + "Z",
        "districts": {},
    }
    for dist in ["KHORDHA_BBSR", "CUTTACK"]:
        eval_res = evaluate_top_cases(shortlist[dist])
        nemotron_results["districts"][dist] = eval_res

    NEMOTRON_RESULTS_JSON.write_text(json.dumps(nemotron_results, indent=2), encoding="utf-8")

    # Print Clear Triage Funnel Report
    actionable_df = df[df["is_actionable_queue"]].copy()
    actionable_count = len(actionable_df)
    actionable_pct = (actionable_count / total_scanned * 100.0) if total_scanned else 0.0

    print("\n================ NYAYASETU ODISHA — BATCH ML + NEMOTRON TRIAGE REPORT ================")
    print(f"Total Cases Scanned:                    {total_scanned:,}")
    print(f"NALSA Sec.12 Eligible (All):            {int(df['is_nalsa_eligible'].sum()):,} ({df['is_nalsa_eligible'].mean() * 100:.1f}%)")
    print(f"Actionable Queue (Eligible & Unrep.):   {actionable_count:,} ({actionable_pct:.1f}%)")

    print("\n--- Priority Tier Breakdown (Actionable Queue by District) ---")
    for dist in ["KHORDHA_BBSR", "CUTTACK"]:
        sub = actionable_df[actionable_df["district_code"] == dist]
        counts = sub["priority_tier"].value_counts().to_dict()
        print(
            f"  {dist:<13} (Total={len(sub):,}): "
            f"CRITICAL={counts.get('CRITICAL', 0)}, "
            f"HIGH={counts.get('HIGH', 0)}, "
            f"MEDIUM={counts.get('MEDIUM', 0)}, "
            f"ROUTINE={counts.get('ROUTINE', 0)}"
        )

    for dist in ["KHORDHA_BBSR", "CUTTACK"]:
        print(f"\n--- Top 5 ML-Ranked Actionable Cases: {dist} ---")
        top5 = actionable_df[actionable_df["district_code"] == dist].sort_values("district_ml_rank").head(5)
        for _, r in top5.iterrows():
            print(
                f"  Rank #{int(r['district_ml_rank'])} | CNR={r['cnr_number']} | "
                f"Urgency={r['ml_urgency_score']:.2f} [{r['priority_tier']}] | "
                f"Lifespan={r['predicted_lifespan_ymd']} | Slot={int(r['predicted_hearing_mins'])}m | "
                f"Top SHAP={r['top_shap_headline']}"
            )

    print("\n--- Live NVIDIA Nemotron Escalation Summary ---")
    for dist in ["KHORDHA_BBSR", "CUTTACK"]:
        res = nemotron_results["districts"][dist]
        print(
            f"  [{dist}] #1 Escalated: {res['cnr_number']} ({res['recommended_case_id']}) | "
            f"ML Rank #{res['ml_rank_before_agent']} -> #1 (override={res['override_applied']}) | "
            f"Model={res['model_used']} | Latency={res['latency_ms']}ms"
        )
        print(f"     Triggers: {res['emergency_triggers']}")
        print(f"     Justification: {res['justification']}")

    print(f"\nSaved: {FULL_QUEUE_CSV}")
    print(f"Saved: {SHORTLIST_JSON}")
    print(f"Saved: {NEMOTRON_RESULTS_JSON}")
    print("=======================================================================================")
    return nemotron_results


if __name__ == "__main__":
    run_batch_triage()
