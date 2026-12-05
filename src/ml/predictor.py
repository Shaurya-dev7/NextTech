"""Reusable inference engine for NyayaSetu Odisha (Lifespan, Hearing Duration, Urgency + SHAP)."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
import shap
import xgboost as xgb

from src.ml.inlegalbert_extractor import InLegalBertFeatureExtractor, SVD_ARTIFACT_PATH

ROOT = Path(__file__).resolve().parents[2]
TRAINED_DIR = ROOT / "models" / "trained"
REF_DIR = ROOT / "data" / "reference"

SHAP_HUMAN_LABELS = {
    "days_in_detention": "Days in Judicial Custody",
    "is_in_detention": "Undertrial Detention Status",
    "days_unrepresented": "Days Without Legal Aid Counsel",
    "has_lawyer": "Legal Representation Assigned",
    "adjournment_count": "Prior Adjournments",
    "case_age_days": "Total Case Age (Days)",
    "sc_st": "SC/ST Category (Section 12(a))",
    "bpl": "BPL Economic Eligibility",
    "annual_income_inr": "Annual Income (Odisha Limit)",
    "is_woman": "Woman Petitioner (Section 12(c))",
    "is_child": "Juvenile / Minor (Section 12(c))",
    "is_disabled": "Disability Status (Section 12(d))",
    "is_eligible_legal_aid": "Section 12 Legal Aid Eligibility",
    "text_complexity_score": "InLegalBERT Statutory Complexity",
    "case_domain": "Case Statutory Domain",
    "canonical_case_type": "Case Type Classification",
    "canonical_purpose": "Current Hearing Stage",
    "dist_code": "District Jurisdiction",
}


def days_to_ymd(days: float, low_days: float | None = None, high_days: float | None = None) -> dict[str, Any]:
    """Convert numeric days into exact years, 30-day judicial months, days, and formatted text."""
    total_days = max(0, int(round(float(days))))
    years = total_days // 365
    rem = total_days % 365
    months = rem // 30
    rem_days = rem % 30

    parts: list[str] = []
    if years > 0:
        parts.append(f"{years} Year" if years == 1 else f"{years} Years")
    if months > 0:
        parts.append(f"{months} Month" if months == 1 else f"{months} Months")
    if rem_days > 0 or not parts:
        parts.append(f"{rem_days} Day" if rem_days == 1 else f"{rem_days} Days")
    formatted_ymd = ", ".join(parts)

    def _compact_ymd(d: float) -> str:
        td = max(0, int(round(float(d))))
        y = td // 365
        m = (td % 365) // 30
        dd = (td % 365) % 30
        bits = []
        if y:
            bits.append(f"{y}y")
        if m:
            bits.append(f"{m}m")
        if dd or not bits:
            bits.append(f"{dd}d")
        return " ".join(bits)

    if low_days is not None and high_days is not None:
        lo = max(0, int(round(float(low_days))))
        hi = max(lo, int(round(float(high_days))))
        range_formatted = f"{lo:,}–{hi:,} days ({_compact_ymd(lo)} to {_compact_ymd(hi)})"
    else:
        range_formatted = f"{total_days:,} days ({_compact_ymd(total_days)})"

    return {
        "total_days": total_days,
        "years": years,
        "months": months,
        "days": rem_days,
        "formatted_ymd": formatted_ymd,
        "range_formatted": range_formatted,
    }


def _priority_tier(score: float, tiers: dict) -> str:
    if score >= tiers["CRITICAL"]["min"]:
        return "CRITICAL"
    if score >= tiers["HIGH"]["min"]:
        return "HIGH"
    if score >= tiers["MEDIUM"]["min"]:
        return "MEDIUM"
    return "ROUTINE"


@lru_cache(maxsize=1)
def _load_artifacts() -> dict[str, Any]:
    encoders_bundle = joblib.load(TRAINED_DIR / "encoders.joblib")
    nalsa_cfg = json.loads((REF_DIR / "nalsa_eligibility.json").read_text(encoding="utf-8"))

    lifespan_model = xgb.XGBRegressor()
    lifespan_model.load_model(str(TRAINED_DIR / "lifespan_xgb.json"))

    duration_model = xgb.XGBRegressor()
    duration_model.load_model(str(TRAINED_DIR / "hearing_duration_xgb.json"))

    urgency_model = xgb.XGBRegressor()
    urgency_model.load_model(str(TRAINED_DIR / "urgency_xgb.json"))

    explainer = shap.TreeExplainer(urgency_model)
    extractor = InLegalBertFeatureExtractor(batch_size=32)
    extractor.load_svd(SVD_ARTIFACT_PATH)

    return {
        "bundle": encoders_bundle,
        "nalsa_cfg": nalsa_cfg,
        "lifespan_model": lifespan_model,
        "duration_model": duration_model,
        "urgency_model": urgency_model,
        "explainer": explainer,
        "extractor": extractor,
    }


def _prepare_feature_row(
    payload: dict[str, Any],
    features: list[str],
    cat_cols: list[str],
    encoder: Any,
) -> pd.DataFrame:
    row_dict = {col: payload.get(col, 0) for col in features}
    df = pd.DataFrame([row_dict])
    for col in cat_cols:
        if col in df.columns:
            df[col] = df[col].fillna("UNKNOWN").astype(str)
    if cat_cols:
        df[cat_cols] = encoder.transform(df[cat_cols])
    for col in features:
        df[col] = pd.to_numeric(df[col], errors="coerce").fillna(0.0)
    return df[features]


def predict_case_outcomes(case_payload: dict[str, Any]) -> dict[str, Any]:
    """Predict lifespan (Y/M/D), hearing slot duration (mins), and urgency score + SHAP reasons."""
    art = _load_artifacts()
    bundle = art["bundle"]
    extractor: InLegalBertFeatureExtractor = art["extractor"]

    enriched = dict(case_payload)

    # Extract InLegalBERT SVD + complexity if not already provided
    if "bert_svd_0" not in enriched or "text_complexity_score" not in enriched:
        text = str(enriched.get("case_summary_text") or "").strip()
        if not text:
            text = (
                f"Odisha District Court proceeding before {enriched.get('judge_position', 'chief judicial magistrate')}. "
                f"Case type: {enriched.get('canonical_case_type', 'GR_CRIMINAL')} ({enriched.get('case_domain', 'CRIMINAL')}). "
                f"Hearing stage: {enriched.get('canonical_purpose', 'HEARING')}."
            )
        bert_df = extractor.transform_texts([text], verbose=False)
        for col in bert_df.columns:
            if col != "detected_domain":
                enriched[col] = float(bert_df.iloc[0][col])
            elif "case_domain" not in enriched:
                enriched["case_domain"] = str(bert_df.iloc[0][col])

    # 1. Case Lifespan Prediction
    x_life = _prepare_feature_row(
        enriched,
        bundle["lifespan_features"],
        bundle["lifespan_cat_cols"],
        bundle["lifespan_encoder"],
    )
    log_pred = float(art["lifespan_model"].predict(x_life)[0])
    pred_days = float(np.maximum(0.0, np.expm1(log_pred)))
    q25_mult = float(bundle.get("lifespan_q25_mult", 0.55))
    q75_mult = float(bundle.get("lifespan_q75_mult", 1.65))
    lifespan_info = days_to_ymd(pred_days, low_days=pred_days * q25_mult, high_days=pred_days * q75_mult)

    # 2. Next Hearing Slot Duration Prediction
    x_dur = _prepare_feature_row(
        enriched,
        bundle["duration_features"],
        bundle["duration_cat_cols"],
        bundle["duration_encoder"],
    )
    dur_pred = int(np.clip(round(float(art["duration_model"].predict(x_dur)[0])), 5, 180))

    # 3. Urgency Score + SHAP Explanations
    x_urg = _prepare_feature_row(
        enriched,
        bundle["urgency_features"],
        bundle["urgency_cat_cols"],
        bundle["urgency_encoder"],
    )
    urg_pred = round(float(np.clip(art["urgency_model"].predict(x_urg)[0], 0.0, 100.0)), 2)
    tier = _priority_tier(urg_pred, art["nalsa_cfg"]["priority_tiers"])

    shap_vals = np.asarray(art["explainer"].shap_values(x_urg))[0]
    shap_items = []
    for col, val in zip(bundle["urgency_features"], shap_vals):
        if col.startswith("bert_svd_"):
            continue
        shap_items.append({
            "feature": col,
            "label": SHAP_HUMAN_LABELS.get(col, col.replace("_", " ").title()),
            "shap_value": round(float(val), 2),
            "direction": "positive" if val >= 0 else "negative",
            "raw_value": enriched.get(col),
        })
    # Aggregate all 16 InLegalBERT SVD SHAP contributions into one auditable NLP signal
    svd_sum = float(sum(v for c, v in zip(bundle["urgency_features"], shap_vals) if c.startswith("bert_svd_")))
    shap_items.append({
        "feature": "inlegalbert_semantics",
        "label": "InLegalBERT Semantic Signal",
        "shap_value": round(svd_sum, 2),
        "direction": "positive" if svd_sum >= 0 else "negative",
        "raw_value": round(float(enriched.get("text_complexity_score", 0.0)), 3),
    })
    shap_items.sort(key=lambda item: abs(item["shap_value"]), reverse=True)

    return {
        "estimated_lifespan": lifespan_info,
        "estimated_hearing_mins": dur_pred,
        "urgency_score": urg_pred,
        "priority_tier": tier,
        "top_shap_reasons": shap_items[:5],
    }
