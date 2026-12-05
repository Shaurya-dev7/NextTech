"""Phase 2 Model Training & Evaluation for NyayaSetu Odisha.

Trains 3 XGBRegressor models:
1. Case Lifespan Predictor (models/trained/lifespan_xgb.json)
2. Next Hearing Slot Duration Predictor (models/trained/hearing_duration_xgb.json)
3. Legal Aid Urgency Scorer + SHAP TreeExplainer (models/trained/urgency_xgb.json)
"""

from __future__ import annotations

import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import shap
import xgboost as xgb
from sklearn.metrics import mean_absolute_error, median_absolute_error, r2_score, root_mean_squared_error
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import OrdinalEncoder

from src.ml.predictor import TRAINED_DIR, predict_case_outcomes

ROOT = Path(__file__).resolve().parents[2]
PROCESSED_DIR = ROOT / "data" / "processed"


def _build_safe_strata(series: pd.Series, min_count: int = 5) -> pd.Series:
    vc = series.value_counts()
    rare = set(vc[vc < min_count].index)
    return series.where(~series.isin(rare), "RARE_STRATUM")


def _encode_split(
    df: pd.DataFrame,
    features: list[str],
    cat_cols: list[str],
    train_idx: np.ndarray,
    test_idx: np.ndarray,
) -> tuple[pd.DataFrame, pd.DataFrame, OrdinalEncoder]:
    x_train = df.iloc[train_idx][features].copy()
    x_test = df.iloc[test_idx][features].copy()

    encoder = OrdinalEncoder(handle_unknown="use_encoded_value", unknown_value=-1, encoded_missing_value=-1)
    if cat_cols:
        for c in cat_cols:
            x_train[c] = x_train[c].fillna("UNKNOWN").astype(str)
            x_test[c] = x_test[c].fillna("UNKNOWN").astype(str)
        x_train[cat_cols] = encoder.fit_transform(x_train[cat_cols])
        x_test[cat_cols] = encoder.transform(x_test[cat_cols])

    for c in features:
        x_train[c] = pd.to_numeric(x_train[c], errors="coerce").fillna(0.0)
        x_test[c] = pd.to_numeric(x_test[c], errors="coerce").fillna(0.0)

    return x_train, x_test, encoder


def _eval_regression(y_true: np.ndarray, y_pred: np.ndarray) -> dict[str, float]:
    return {
        "mae": round(float(mean_absolute_error(y_true, y_pred)), 4),
        "rmse": round(float(root_mean_squared_error(y_true, y_pred)), 4),
        "median_ae": round(float(median_absolute_error(y_true, y_pred)), 4),
        "r2": round(float(r2_score(y_true, y_pred)), 4),
    }


def train_all_models() -> dict:
    TRAINED_DIR.mkdir(parents=True, exist_ok=True)

    # ═══════════════════════════════════════════════════
    # MODEL 1: Case Lifespan Predictor (odisha_lifespan_train.csv)
    # ═══════════════════════════════════════════════════
    print("\n=== Training Model 1: Case Lifespan Predictor (XGBRegressor) ===", flush=True)
    life_df = pd.read_csv(PROCESSED_DIR / "odisha_lifespan_train.csv", low_memory=False)
    life_cat_cols = ["district_name", "judge_position", "canonical_case_type", "case_domain", "canonical_purpose"]
    life_num_cols = [
        "dist_code",
        "court_no",
        "is_pilot_district",
        "is_sc_st_special_court",
        "is_female_petitioner",
        "is_female_defendant",
        "has_female_adv_pet",
        "has_female_adv_def",
        "is_gender_unknown",
        "first_listing_lag_days",
        "has_first_list_date",
        "filing_month",
        "filing_dayofweek",
        "filing_quarter",
        "text_complexity_score",
        *[f"bert_svd_{k}" for k in range(16)],
    ]
    life_features = life_cat_cols + life_num_cols

    strata_life = _build_safe_strata(life_df["dist_code"].astype(str) + "_" + life_df["canonical_case_type"].astype(str))
    idx_all = np.arange(len(life_df))
    train_idx_1, test_idx_1 = train_test_split(idx_all, test_size=0.20, random_state=42, stratify=strata_life)

    x1_train, x1_test, life_encoder = _encode_split(life_df, life_features, life_cat_cols, train_idx_1, test_idx_1)
    y1_train_days = life_df.iloc[train_idx_1]["lifespan_days"].to_numpy(dtype=np.float64)
    y1_test_days = life_df.iloc[test_idx_1]["lifespan_days"].to_numpy(dtype=np.float64)
    y1_train_log = np.log1p(y1_train_days)
    y1_test_log = np.log1p(y1_test_days)

    # Give 2x sample weight to Pilot Districts (Khordha=8, Cuttack=1)
    sample_weights_1 = np.where(life_df.iloc[train_idx_1]["dist_code"].isin([1, 8]), 2.0, 1.0)

    lifespan_model = xgb.XGBRegressor(
        n_estimators=450,
        max_depth=6,
        learning_rate=0.05,
        subsample=0.85,
        colsample_bytree=0.85,
        reg_lambda=2.0,
        random_state=42,
        n_jobs=4,
    )
    lifespan_model.fit(x1_train, y1_train_log, sample_weight=sample_weights_1)
    lifespan_model.save_model(str(TRAINED_DIR / "lifespan_xgb.json"))

    y1_pred_log = lifespan_model.predict(x1_test)
    y1_pred_days = np.maximum(0.0, np.expm1(y1_pred_log))

    # Empirical IQR ratio band on positive predictions for uncertainty ranges
    valid_pos = y1_pred_days > 1.0
    ratios = np.clip(y1_test_days[valid_pos] / y1_pred_days[valid_pos], 0.2, 4.0)
    q25_mult = float(np.quantile(ratios, 0.25))
    q75_mult = float(np.quantile(ratios, 0.75))

    pilot_test_mask = life_df.iloc[test_idx_1]["dist_code"].isin([1, 8]).to_numpy()
    life_metrics = {
        "train_rows": int(len(train_idx_1)),
        "test_rows": int(len(test_idx_1)),
        "all_odisha_days": _eval_regression(y1_test_days, y1_pred_days),
        "all_odisha_log_space": _eval_regression(y1_test_log, y1_pred_log),
        "pilot_districts_days": _eval_regression(y1_test_days[pilot_test_mask], y1_pred_days[pilot_test_mask]),
        "iqr_multiplier_band": [round(q25_mult, 3), round(q75_mult, 3)],
    }
    print("Model 1 Metrics (Days):", json.dumps(life_metrics, indent=2), flush=True)

    # ═══════════════════════════════════════════════════
    # Load cases_master.csv for Models 2 & 3
    # ═══════════════════════════════════════════════════
    cases_df = pd.read_csv(PROCESSED_DIR / "cases_master.csv", low_memory=False)
    strata_cases = _build_safe_strata(cases_df["dist_code"].astype(str) + "_" + cases_df["case_domain"].astype(str))
    c_idx = np.arange(len(cases_df))
    c_train_idx, c_test_idx = train_test_split(c_idx, test_size=0.20, random_state=42, stratify=strata_cases)

    # ═══════════════════════════════════════════════════
    # MODEL 2: Next Hearing Slot Duration Predictor
    # ═══════════════════════════════════════════════════
    print("\n=== Training Model 2: Next Hearing Slot Duration Predictor (XGBRegressor) ===", flush=True)
    dur_cat_cols = ["judge_position", "canonical_case_type", "case_domain", "canonical_purpose"]
    dur_num_cols = [
        "dist_code",
        "court_no",
        "num_witnesses",
        "num_parties",
        "has_lawyer",
        "adjournment_count",
        "case_age_days",
        "text_complexity_score",
        *[f"bert_svd_{k}" for k in range(16)],
    ]
    dur_features = dur_cat_cols + dur_num_cols
    x2_train, x2_test, dur_encoder = _encode_split(cases_df, dur_features, dur_cat_cols, c_train_idx, c_test_idx)
    y2_train = cases_df.iloc[c_train_idx]["actual_hearing_mins"].to_numpy(dtype=np.float64)
    y2_test = cases_df.iloc[c_test_idx]["actual_hearing_mins"].to_numpy(dtype=np.float64)

    duration_model = xgb.XGBRegressor(
        n_estimators=300,
        max_depth=5,
        learning_rate=0.05,
        subsample=0.85,
        colsample_bytree=0.85,
        random_state=42,
        n_jobs=4,
    )
    duration_model.fit(x2_train, y2_train)
    duration_model.save_model(str(TRAINED_DIR / "hearing_duration_xgb.json"))

    y2_pred = np.clip(duration_model.predict(x2_test), 5.0, 90.0)
    dur_metrics = {
        "train_rows": int(len(c_train_idx)),
        "test_rows": int(len(c_test_idx)),
        "minutes": _eval_regression(y2_test, y2_pred),
    }
    print("Model 2 Metrics (Minutes):", json.dumps(dur_metrics, indent=2), flush=True)

    # ═══════════════════════════════════════════════════
    # MODEL 3: Legal Aid Urgency Scorer + SHAP
    # ═══════════════════════════════════════════════════
    print("\n=== Training Model 3: Legal Aid Urgency Scorer (XGBRegressor + SHAP) ===", flush=True)
    urg_cat_cols = ["canonical_case_type", "case_domain", "canonical_purpose", "sc_st"]
    urg_num_cols = [
        "dist_code",
        "bpl",
        "annual_income_inr",
        "is_woman",
        "is_child",
        "is_disabled",
        "is_in_detention",
        "days_in_detention",
        "has_lawyer",
        "days_unrepresented",
        "is_eligible_legal_aid",
        "adjournment_count",
        "case_age_days",
        "text_complexity_score",
        *[f"bert_svd_{k}" for k in range(16)],
    ]
    urg_features = urg_cat_cols + urg_num_cols
    x3_train, x3_test, urg_encoder = _encode_split(cases_df, urg_features, urg_cat_cols, c_train_idx, c_test_idx)
    y3_train = cases_df.iloc[c_train_idx]["urgency_score"].to_numpy(dtype=np.float64)
    y3_test = cases_df.iloc[c_test_idx]["urgency_score"].to_numpy(dtype=np.float64)

    urgency_model = xgb.XGBRegressor(
        n_estimators=350,
        max_depth=5,
        learning_rate=0.05,
        subsample=0.85,
        colsample_bytree=0.85,
        random_state=42,
        n_jobs=4,
    )
    urgency_model.fit(x3_train, y3_train)
    urgency_model.save_model(str(TRAINED_DIR / "urgency_xgb.json"))

    y3_pred = np.clip(urgency_model.predict(x3_test), 0.0, 100.0)
    explainer = shap.TreeExplainer(urgency_model)
    shap_sample = explainer.shap_values(x3_test.iloc[:25])

    urg_metrics = {
        "train_rows": int(len(c_train_idx)),
        "test_rows": int(len(c_test_idx)),
        "score_0_100": _eval_regression(y3_test, y3_pred),
        "shap_verified_shape": list(np.asarray(shap_sample).shape),
    }
    print("Model 3 Metrics (Urgency 0-100):", json.dumps(urg_metrics, indent=2), flush=True)

    # Save encoders & metadata bundle
    encoders_bundle = {
        "lifespan_features": life_features,
        "lifespan_cat_cols": life_cat_cols,
        "lifespan_encoder": life_encoder,
        "lifespan_q25_mult": q25_mult,
        "lifespan_q75_mult": q75_mult,
        "duration_features": dur_features,
        "duration_cat_cols": dur_cat_cols,
        "duration_encoder": dur_encoder,
        "urgency_features": urg_features,
        "urgency_cat_cols": urg_cat_cols,
        "urgency_encoder": urg_encoder,
    }
    joblib.dump(encoders_bundle, TRAINED_DIR / "encoders.joblib")

    metrics_payload = {
        "model_1_case_lifespan": life_metrics,
        "model_2_hearing_duration": dur_metrics,
        "model_3_legal_aid_urgency": urg_metrics,
    }
    (TRAINED_DIR / "training_metrics.json").write_text(json.dumps(metrics_payload, indent=2), encoding="utf-8")

    # ═══════════════════════════════════════════════════
    # Run 5 Real Sample Inference Tests (Bhubaneswar & Cuttack)
    # ═══════════════════════════════════════════════════
    print("\n=== 5 Real Pilot Sample Predictions (predictor.py) ===", flush=True)
    bbsr_rows = cases_df[cases_df["dist_code"] == 8].head(3)
    ctc_rows = cases_df[cases_df["dist_code"] == 1].head(2)
    sample_rows = pd.concat([bbsr_rows, ctc_rows], ignore_index=True)

    for _, row in sample_rows.iterrows():
        payload = row.to_dict()
        # Add defaults needed by Model 1 lifespan (from real DDL metadata)
        payload["district_name"] = "Khurda" if int(row["dist_code"]) == 8 else "Cuttack"
        payload["is_pilot_district"] = 1
        payload["is_sc_st_special_court"] = 1 if "sc and st" in str(row["judge_position"]).lower() else 0
        payload["is_female_petitioner"] = int(row["is_woman"])
        payload["is_female_defendant"] = 0
        payload["has_female_adv_pet"] = 0
        payload["has_female_adv_def"] = 0
        payload["is_gender_unknown"] = 0
        payload["has_first_list_date"] = 1
        payload["filing_dayofweek"] = 2
        payload["filing_quarter"] = ((int(row["filing_month"]) - 1) // 3) + 1

        pred = predict_case_outcomes(payload)
        print(
            f"\n[{row['district_code']}] CNR={row['cnr_number']} | {row['court_establishment']} | "
            f"{row['canonical_case_type']} ({row['canonical_purpose']})"
        )
        print(f"  Predicted Lifespan: {pred['estimated_lifespan']['formatted_ymd']} "
              f"(Range: {pred['estimated_lifespan']['range_formatted']})")
        print(f"  Next Hearing Slot:  {pred['estimated_hearing_mins']} mins (actual fixture: {row['actual_hearing_mins']} mins)")
        print(f"  Urgency Score:      {pred['urgency_score']}/100 [{pred['priority_tier']}] (target: {row['urgency_score']})")
        print("  Top SHAP Reasons:")
        for reason in pred["top_shap_reasons"]:
            sign = "+" if reason["shap_value"] >= 0 else ""
            print(f"    - {reason['label']}: {sign}{reason['shap_value']} (raw={reason['raw_value']})")

    return metrics_payload


if __name__ == "__main__":
    train_all_models()
