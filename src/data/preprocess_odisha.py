"""Phase 1 Preprocessing & Feature Pipeline for NyayaSetu Odisha.

Strictly treats data/raw/ and models/inlegalbert/ as read-only.
Prevents data leakage by excluding date_of_decision, date_last_list, date_next_list,
and disp_name from Case Lifespan features.
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from src.ml.inlegalbert_extractor import InLegalBertFeatureExtractor, SVD_ARTIFACT_PATH

ROOT = Path(__file__).resolve().parents[2]
RAW_DDL = ROOT / "data" / "raw" / "ddl_judicial" / "ddl_odisha_2018.csv"
KEYS_DIR = ROOT / "data" / "raw" / "ddl_judicial" / "keys"
RAW_LEGAL = ROOT / "data" / "raw" / "indian_legal" / "indian_legal_texts.csv"
REF_DIR = ROOT / "data" / "reference"
OUT_DIR = ROOT / "data" / "processed"
DESCRIPTOR_CACHE_PATH = ROOT / "models" / "trained" / "ddl_descriptor_bert_cache.joblib"


def normalize_token(val: object) -> str:
    if pd.isna(val):
        return ""
    return re.sub(r"[^a-z0-9]", "", str(val).lower())


def map_case_type(raw_label: object, rules: dict[str, str]) -> str:
    norm = normalize_token(raw_label)
    if norm in rules:
        return rules[norm]
    if "bail" in norm or norm.startswith("blapl"):
        return "BAIL_APPLICATION"
    if norm.startswith("gr") or "criminal" in norm or "crl" in norm:
        return "GR_CRIMINAL"
    if "session" in norm or norm == "st":
        return "SESSIONS_TRIAL"
    if "civil" in norm or norm.startswith("cs") or norm.startswith("ts"):
        return "CIVIL_SUIT"
    if "mac" in norm:
        return "MOTOR_ACCIDENT_CLAIM"
    if "excise" in norm or "2acc" in norm:
        return "EXCISE_COMPLAINT"
    if "1cc" in norm or "icc" in norm or "complaint" in norm:
        return "COMPLAINT_CASE"
    if "matrimon" in norm or "family" in norm or "dv" in norm:
        return "FAMILY_MATRIMONIAL"
    return "OTHER_CASE_TYPE"


def map_purpose(raw_label: object, rules: dict[str, str]) -> str:
    norm = normalize_token(raw_label)
    if not norm:
        return "MISSING_PURPOSE"
    if norm in rules:
        return rules[norm]
    if "appear" in norm or "ws" in norm:
        return "APPEARANCE"
    if "hear" in norm or "arg" in norm:
        return "HEARING"
    if "evid" in norm or "trial" in norm or "pw" in norm or "dw" in norm:
        return "EVIDENCE"
    if "judg" in norm:
        return "JUDGEMENT"
    if "charg" in norm or "finalform" in norm or "policepaper" in norm:
        return "CHARGESHEET_AWAITED" if "final" in norm or "wait" in norm or "police" in norm else "CHARGE"
    if "defect" in norm or "service" in norm or "summon" in norm or "notice" in norm:
        return "SUMMONS_DEFECTS"
    if "office" in norm or "report" in norm:
        return "OFFICE_SCRUTINY"
    if "order" in norm:
        return "ORDER"
    if "bail" in norm:
        return "BAIL"
    return "OTHER_PURPOSE"


def load_and_clean_ddl(canonical: dict) -> pd.DataFrame:
    print("[1/5] Loading ddl_odisha_2018.csv and year=2018 key tables...", flush=True)
    df = pd.read_csv(RAW_DDL, low_memory=False)

    # Filter lookup keys strictly to year == 2018 where year exists
    type_key = pd.read_csv(KEYS_DIR / "type_name_key.csv", low_memory=False)
    type_key = type_key[pd.to_numeric(type_key["year"], errors="coerce") == 2018][["type_name", "type_name_s"]].drop_duplicates("type_name")

    purpose_key = pd.read_csv(KEYS_DIR / "purpose_name_key.csv", low_memory=False)
    purpose_key = purpose_key[pd.to_numeric(purpose_key["year"], errors="coerce") == 2018][["purpose_name", "purpose_name_s"]].drop_duplicates("purpose_name")

    disp_key = pd.read_csv(KEYS_DIR / "disp_name_key.csv", low_memory=False)
    disp_key = disp_key[pd.to_numeric(disp_key["year"], errors="coerce") == 2018][["disp_name", "disp_name_s"]].drop_duplicates("disp_name")

    dist_key = pd.read_csv(KEYS_DIR / "cases_district_key.csv", low_memory=False)
    dist_key = dist_key[
        (pd.to_numeric(dist_key["year"], errors="coerce") == 2018)
        & (pd.to_numeric(dist_key["state_code"], errors="coerce") == 11)
    ][["dist_code", "district_name"]].drop_duplicates("dist_code")

    court_key = pd.read_csv(KEYS_DIR / "cases_court_key.csv", low_memory=False)
    court_key = court_key[
        (pd.to_numeric(court_key["year"], errors="coerce") == 2018)
        & (pd.to_numeric(court_key["state_code"], errors="coerce") == 11)
    ][["dist_code", "court_no", "court_name"]].drop_duplicates(["dist_code", "court_no"])

    df = df.merge(type_key, on="type_name", how="left")
    df = df.merge(purpose_key, on="purpose_name", how="left")
    df = df.merge(disp_key, on="disp_name", how="left")
    df = df.merge(dist_key, on="dist_code", how="left")
    df = df.merge(court_key, on=["dist_code", "court_no"], how="left")

    # Sentinel cleanup for gender & advocate columns
    fd = df["female_defendant"].astype(str).str.lower()
    fp = df["female_petitioner"].astype(str).str.lower()
    fad = pd.to_numeric(df["female_adv_def"], errors="coerce").fillna(-9999)
    fap = pd.to_numeric(df["female_adv_pet"], errors="coerce").fillna(-9999)

    df["is_female_defendant"] = fd.str.contains("1 female", regex=False).astype(int)
    df["is_female_petitioner"] = fp.str.contains("1 female", regex=False).astype(int)
    df["has_female_adv_def"] = (fad == 1).astype(int)
    df["has_female_adv_pet"] = (fap == 1).astype(int)
    df["is_gender_unknown"] = (
        fd.str.contains("-9998|-9999|unclear|missing")
        | fp.str.contains("-9998|-9999|unclear|missing")
    ).astype(int)

    # Replace disp_name == 27 ("disposition var missing") with NaN
    df.loc[pd.to_numeric(df["disp_name"], errors="coerce") == 27, ["disp_name", "disp_name_s"]] = np.nan

    # Canonical mappings
    type_rules = canonical["type_name_rules"]["exact_or_normalized"]
    domain_map = canonical["type_name_rules"]["canonical_to_domain"]
    purpose_rules = canonical["purpose_name_rules"]["exact_or_normalized"]

    df["canonical_case_type"] = df["type_name_s"].map(lambda x: map_case_type(x, type_rules))
    df["case_domain"] = df["canonical_case_type"].map(lambda x: domain_map.get(x, "FAMILY_MISC"))
    df["canonical_purpose"] = df["purpose_name_s"].map(lambda x: map_purpose(x, purpose_rules))

    # Clean dates & strict non-leakage features
    filing_dt = pd.to_datetime(df["date_of_filing"], errors="coerce")
    first_list_dt = pd.to_datetime(df["date_first_list"], errors="coerce")
    decision_dt = pd.to_datetime(df["date_of_decision"], errors="coerce")

    raw_lag = (first_list_dt - filing_dt).dt.days
    raw_lag = raw_lag.clip(lower=0)
    # Impute missing first listing lag cleanly using group medians
    group_med = raw_lag.groupby([df["court_no"], df["canonical_case_type"]]).transform("median")
    type_med = raw_lag.groupby(df["canonical_case_type"]).transform("median")
    df["first_listing_lag_days"] = raw_lag.fillna(group_med).fillna(type_med).fillna(raw_lag.median()).astype(float)
    df["has_first_list_date"] = first_list_dt.notna().astype(int)

    df["filing_month"] = filing_dt.dt.month.fillna(1).astype(int)
    df["filing_dayofweek"] = filing_dt.dt.dayofweek.fillna(0).astype(int)
    df["filing_quarter"] = filing_dt.dt.quarter.fillna(1).astype(int)
    df["is_pilot_district"] = df["dist_code"].isin([1, 8]).astype(int)
    df["is_sc_st_special_court"] = df["judge_position"].astype(str).str.lower().str.contains("sc and st|poa").astype(int)

    df["lifespan_days"] = (decision_dt - filing_dt).dt.days
    df["court_name"] = df["court_name"].fillna(df["judge_position"].astype(str).str.title())
    return df


def attach_descriptor_bert_features(
    df: pd.DataFrame,
    extractor: InLegalBertFeatureExtractor,
    use_cache: bool = True,
) -> pd.DataFrame:
    print("[3/5] Computing InLegalBERT features for canonical DDL court descriptors...", flush=True)
    triples = df[["judge_position", "canonical_case_type", "case_domain", "canonical_purpose"]].drop_duplicates().reset_index(drop=True)
    triples["descriptor_text"] = (
        "Odisha District Court proceeding before "
        + triples["judge_position"].astype(str)
        + ". Case type: "
        + triples["canonical_case_type"].astype(str)
        + " ("
        + triples["case_domain"].astype(str)
        + "). Hearing stage: "
        + triples["canonical_purpose"].astype(str)
        + "."
    )

    if use_cache and DESCRIPTOR_CACHE_PATH.exists():
        cached = joblib.load(DESCRIPTOR_CACHE_PATH)
        if len(cached) == len(triples) and (cached["descriptor_text"].values == triples["descriptor_text"].values).all():
            print(f"Loaded cached InLegalBERT features for {len(triples)} unique descriptors.", flush=True)
            return df.merge(
                cached.drop(columns=["descriptor_text", "case_domain"]),
                on=["judge_position", "canonical_case_type", "canonical_purpose"],
                how="left",
            )

    bert_df = extractor.transform_texts(triples["descriptor_text"].tolist(), verbose=True)
    desc_enriched = pd.concat([triples, bert_df], axis=1)
    DESCRIPTOR_CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(desc_enriched, DESCRIPTOR_CACHE_PATH)

    return df.merge(
        desc_enriched.drop(columns=["descriptor_text", "case_domain"]),
        on=["judge_position", "canonical_case_type", "canonical_purpose"],
        how="left",
    )


def build_lifespan_dataset(df: pd.DataFrame) -> pd.DataFrame:
    disposed = df[df["lifespan_days"].notna()].copy()
    corrupt_count = int((disposed["lifespan_days"] < 0).sum())
    clean = disposed[disposed["lifespan_days"] >= 0].copy().reset_index(drop=True)
    print(f"[4/5] Disposed rows: {len(disposed):,} | Dropped corrupt negative lifespan (<0): {corrupt_count:,} | Clean train rows: {len(clean):,}", flush=True)

    # STRICT DATA LEAKAGE REMOVAL: explicitly exclude decision/listing outcome dates & disp_name
    leakage_cols = [
        "date_of_decision",
        "date_last_list",
        "date_next_list",
        "disp_name",
        "disp_name_s",
    ]
    keep_cols = [
        "ddl_case_id",
        "cino",
        "year",
        "state_code",
        "dist_code",
        "district_name",
        "court_no",
        "court_name",
        "judge_position",
        "is_pilot_district",
        "is_sc_st_special_court",
        "canonical_case_type",
        "case_domain",
        "canonical_purpose",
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
        "detected_domain",
        *[f"bert_svd_{k}" for k in range(16)],
        "lifespan_days",
    ]
    assert not any(c in keep_cols for c in leakage_cols), "Leakage column detected!"
    out_df = clean[keep_cols].copy()
    out_path = OUT_DIR / "odisha_lifespan_train.csv"
    out_df.to_csv(out_path, index=False)
    print(f"Saved {out_path} ({len(out_df):,} rows, {len(out_df.columns)} cols)", flush=True)
    return out_df


def build_pilot_cases_and_lawyers(
    df: pd.DataFrame,
    legal_scored_df: pd.DataFrame,
    nalsa_cfg: dict,
    timings_cfg: dict,
    n_pilot: int = 4000,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    rng = np.random.default_rng(42)
    pilot_pool = df[df["dist_code"].isin([1, 8])].copy()

    # Stratified sample across Khordha (8) and Cuttack (1) preserving district proportions
    parts = []
    for d_code in [8, 1]:
        sub_pool = pilot_pool[pilot_pool["dist_code"] == d_code]
        n_take = max(1, int(round(n_pilot * len(sub_pool) / len(pilot_pool))))
        parts.append(sub_pool.sample(n=min(len(sub_pool), n_take), random_state=42))
    sampled = pd.concat(parts, ignore_index=True)
    if len(sampled) > n_pilot:
        sampled = sampled.iloc[:n_pilot].copy()

    # Group scored Indian legal texts by detected_domain for realistic narrative & BERT enrichment
    domain_pools: dict[str, pd.DataFrame] = {}
    for dom in ["BAIL", "CRIMINAL", "CIVIL", "COMPLAINT_NI", "FAMILY_MISC"]:
        sub = legal_scored_df[legal_scored_df["detected_domain"] == dom]
        domain_pools[dom] = sub if len(sub) > 0 else legal_scored_df

    stage_baselines = timings_cfg["stage_baseline_durations_mins"]
    caps = nalsa_cfg["urgency_formula_caps"]
    tiers = nalsa_cfg["priority_tiers"]

    records = []
    for idx, row in sampled.iterrows():
        dom = str(row["case_domain"])
        pool = domain_pools.get(dom, legal_scored_df)
        lit = pool.iloc[idx % len(pool)]

        raw_narrative = str(lit["effective_text"]).replace("\n", " ").strip()
        narrative_excerpt = raw_narrative[:450] + ("..." if len(raw_narrative) > 450 else "")
        text_summary = (
            f"[{row['court_name']}] {row['canonical_case_type']} at {row['canonical_purpose']} stage. "
            f"Summary context: {narrative_excerpt}"
        )

        # Realistic Section 12 DLSA attributes calibrated to Odisha district demographics
        is_special_sc_st = int(row["is_sc_st_special_court"]) == 1
        sc_st = (
            rng.choice(["SC", "ST"], p=[0.6, 0.4])
            if is_special_sc_st
            else rng.choice(["NONE", "SC", "ST"], p=[0.68, 0.18, 0.14])
        )
        bpl = int(rng.random() < 0.36)
        annual_income_inr = int(rng.integers(36000, 260000)) if bpl else int(rng.integers(280000, 650000))
        is_woman = int(row["is_female_petitioner"] == 1 or (row["is_gender_unknown"] == 1 and rng.random() < 0.28))
        is_child = int(dom in ["FAMILY_MISC", "CRIMINAL"] and rng.random() < 0.06)
        is_disabled = int(rng.random() < 0.04)

        det_prob = 0.72 if dom == "BAIL" else (0.38 if dom == "CRIMINAL" else 0.02)
        is_in_detention = int(rng.random() < det_prob)
        days_in_detention = int(rng.integers(7, 280)) if is_in_detention else 0

        is_eligible_legal_aid = int(
            sc_st != "NONE"
            or bpl == 1
            or is_woman == 1
            or is_child == 1
            or is_disabled == 1
            or is_in_detention == 1
            or annual_income_inr <= nalsa_cfg["income_ceiling_inr_odisha"]
        )

        has_lawyer = int(rng.random() < (0.58 if is_eligible_legal_aid else 0.85))
        case_age_days = int(
            row["lifespan_days"]
            if pd.notna(row["lifespan_days"]) and row["lifespan_days"] >= 0
            else rng.integers(15, 540)
        )
        days_unrepresented = int(min(case_age_days, rng.integers(10, max(12, case_age_days + 1)))) if not has_lawyer else 0
        adjournment_count = int(np.clip(int(case_age_days / 45) + rng.integers(0, 4), 0, 14))

        purpose = str(row["canonical_purpose"])
        num_witnesses = int(
            rng.integers(2, 9) if purpose in ["EVIDENCE", "CRIMINAL_TRIAL", "CHARGE"] else rng.integers(0, 4)
        )
        num_parties = int(rng.integers(2, 7))

        # Combine DDL descriptor complexity with matched Indian legal narrative complexity
        complexity = float(np.clip(0.6 * float(lit["text_complexity_score"]) + 0.4 * float(row["text_complexity_score"]), 0.0, 1.0))

        # Ground-truth Hearing Duration (5 to 90 mins) for Model 2
        base_dur = float(stage_baselines.get(purpose, stage_baselines["OTHER"]))
        dom_mult = {"BAIL": 1.15, "CRIMINAL": 1.18, "CIVIL": 1.0, "COMPLAINT_NI": 0.90, "FAMILY_MISC": 1.05}.get(dom, 1.0)
        dur = (
            base_dur * dom_mult
            + num_witnesses * 3.1
            + max(0, num_parties - 2) * 1.6
            + complexity * 14.0
            + (4.0 if not has_lawyer else 0.0)
            + float(rng.normal(0.0, 2.5))
        )
        actual_hearing_mins = int(np.clip(round(dur), 5, 90))

        # Ground-truth Legal Aid Urgency Score (0 to 100) for Model 3
        s_det = min(caps["detention_max"], (days_in_detention / 120.0) * caps["detention_max"]) if is_in_detention else 0.0
        s_unrep = min(caps["unrepresented_max"], (days_unrepresented / 90.0) * caps["unrepresented_max"]) if not has_lawyer else 0.0
        vuln_pts = 0.0
        if sc_st != "NONE":
            vuln_pts += 8.0
        if bpl:
            vuln_pts += 5.0
        if is_woman:
            vuln_pts += 4.0
        if is_child:
            vuln_pts += 6.0
        if is_disabled:
            vuln_pts += 5.0
        s_vuln = min(caps["vulnerability_max"], vuln_pts)
        s_adj = min(caps["adjournments_max"], (adjournment_count / 8.0) * caps["adjournments_max"])
        s_age = min(caps["case_age_max"], (case_age_days / 365.0) * caps["case_age_max"])
        s_bert = complexity * caps["bert_severity_max"]

        raw_urgency = s_det + s_unrep + s_vuln + s_adj + s_age + s_bert + float(rng.normal(0.0, 1.2))
        if not is_eligible_legal_aid:
            raw_urgency *= 0.45
        urgency_score = round(float(np.clip(raw_urgency, 0.0, 100.0)), 2)

        if urgency_score >= tiers["CRITICAL"]["min"]:
            tier = "CRITICAL"
        elif urgency_score >= tiers["HIGH"]["min"]:
            tier = "HIGH"
        elif urgency_score >= tiers["MEDIUM"]["min"]:
            tier = "MEDIUM"
        else:
            tier = "ROUTINE"

        rec = {
            "case_id": row["ddl_case_id"],
            "cnr_number": row["cino"],
            "dist_code": int(row["dist_code"]),
            "district_code": "KHORDHA_BBSR" if int(row["dist_code"]) == 8 else "CUTTACK",
            "court_no": int(row["court_no"]),
            "court_establishment": row["court_name"],
            "judge_position": row["judge_position"],
            "canonical_case_type": row["canonical_case_type"],
            "case_domain": dom,
            "canonical_purpose": purpose,
            "case_summary_text": text_summary,
            "first_listing_lag_days": float(row["first_listing_lag_days"]),
            "filing_month": int(row["filing_month"]),
            "case_age_days": case_age_days,
            "sc_st": sc_st,
            "bpl": bpl,
            "annual_income_inr": annual_income_inr,
            "is_woman": is_woman,
            "is_child": is_child,
            "is_disabled": is_disabled,
            "is_in_detention": is_in_detention,
            "days_in_detention": days_in_detention,
            "has_lawyer": has_lawyer,
            "days_unrepresented": days_unrepresented,
            "is_eligible_legal_aid": is_eligible_legal_aid,
            "adjournment_count": adjournment_count,
            "num_witnesses": num_witnesses,
            "num_parties": num_parties,
            "text_complexity_score": round(complexity, 4),
            "actual_hearing_mins": actual_hearing_mins,
            "urgency_score": urgency_score,
            "priority_tier": tier,
        }
        for k in range(16):
            rec[f"bert_svd_{k}"] = float(lit[f"bert_svd_{k}"])
        records.append(rec)

    cases_master = pd.DataFrame(records)
    cases_path = OUT_DIR / "cases_master.csv"
    cases_master.to_csv(cases_path, index=False)
    print(f"Saved {cases_path} ({len(cases_master):,} rows)", flush=True)

    # Realistic DLSA Panel Advocates Roster (Bhubaneswar & Cuttack)
    lawyers_rows = [
        ("OR/BBR/2015/04821", "Adv. Sanjay Kumar Jena", "KHORDHA_BBSR", "BAIL|CRIMINAL", 11, 8, 15, "AVAILABLE"),
        ("OR/BBR/2018/07234", "Adv. Priyanka Mohapatra", "KHORDHA_BBSR", "FAMILY_MISC|CIVIL", 8, 6, 12, "AVAILABLE"),
        ("OR/BBR/2020/09876", "Adv. Debasis Sahoo", "KHORDHA_BBSR", "BAIL|CRIMINAL", 6, 4, 12, "AVAILABLE"),
        ("OR/BBR/2017/06543", "Adv. Manoj Kumar Pradhan", "KHORDHA_BBSR", "CIVIL|COMPLAINT_NI", 9, 7, 12, "AVAILABLE"),
        ("OR/BBR/2013/03419", "Adv. Ipsita Tripathy", "KHORDHA_BBSR", "CRIMINAL|FAMILY_MISC", 13, 10, 15, "AVAILABLE"),
        ("OR/BBR/2019/08411", "Adv. Bikash Ranjan Behera", "KHORDHA_BBSR", "CIVIL|BAIL", 7, 5, 12, "AVAILABLE"),
        ("OR/BBR/2011/02109", "Adv. Narayan Chandra Nayak", "KHORDHA_BBSR", "CRIMINAL|BAIL", 15, 14, 15, "AT_CAPACITY"),
        ("OR/BBR/2021/10234", "Adv. Subhashree Parida", "KHORDHA_BBSR", "FAMILY_MISC|BAIL", 5, 3, 10, "AVAILABLE"),
        ("OR/BBR/2016/05102", "Adv. Asish Kumar Panda", "KHORDHA_BBSR", "COMPLAINT_NI|CIVIL", 10, 8, 14, "AVAILABLE"),
        ("OR/BBR/2014/04198", "Adv. Rashmita Mohanty", "KHORDHA_BBSR", "CRIMINAL|FAMILY_MISC", 12, 9, 15, "AVAILABLE"),
        ("OR/CTC/2012/03156", "Adv. Rabindra Nath Pattnaik", "CUTTACK", "CRIMINAL|BAIL", 14, 12, 15, "AVAILABLE"),
        ("OR/CTC/2016/05890", "Adv. Lipsa Nanda", "CUTTACK", "CIVIL|FAMILY_MISC", 10, 9, 15, "AVAILABLE"),
        ("OR/CTC/2014/04312", "Adv. Anupama Mishra", "CUTTACK", "CRIMINAL|BAIL", 12, 14, 15, "AT_CAPACITY"),
        ("OR/CTC/2019/08127", "Adv. Swapna Kumari Das", "CUTTACK", "FAMILY_MISC|CIVIL", 7, 5, 12, "AVAILABLE"),
        ("OR/CTC/2015/05011", "Adv. Biswajit Swain", "CUTTACK", "BAIL|CRIMINAL", 11, 7, 15, "AVAILABLE"),
        ("OR/CTC/2018/07442", "Adv. Truptirekha Kar", "CUTTACK", "COMPLAINT_NI|CIVIL", 8, 4, 12, "AVAILABLE"),
        ("OR/CTC/2010/01988", "Adv. Prafulla Kumar Rout", "CUTTACK", "CRIMINAL|BAIL", 16, 11, 15, "AVAILABLE"),
        ("OR/CTC/2020/09614", "Adv. Soumya Ranjan Lenka", "CUTTACK", "BAIL|COMPLAINT_NI", 6, 3, 12, "AVAILABLE"),
        ("OR/CTC/2017/06321", "Adv. Madhusmita Satpathy", "CUTTACK", "FAMILY_MISC|CRIMINAL", 9, 6, 12, "AVAILABLE"),
        ("OR/CTC/2013/03892", "Adv. Niranjan Barik", "CUTTACK", "CIVIL|COMPLAINT_NI", 13, 8, 14, "AVAILABLE"),
    ]
    lawyers_df = pd.DataFrame(
        lawyers_rows,
        columns=[
            "bar_enrollment_no",
            "full_name",
            "district_code",
            "specializations",
            "years_experience",
            "current_active_cases",
            "max_caseload",
            "availability_status",
        ],
    )
    lawyers_path = OUT_DIR / "lawyers_master.csv"
    lawyers_df.to_csv(lawyers_path, index=False)
    print(f"Saved {lawyers_path} ({len(lawyers_df)} panel advocates)", flush=True)
    return cases_master, lawyers_df


def run_preprocessing(max_legal_rows: int = 160) -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    canonical = json.loads((REF_DIR / "canonical_mappings.json").read_text(encoding="utf-8"))
    nalsa_cfg = json.loads((REF_DIR / "nalsa_eligibility.json").read_text(encoding="utf-8"))
    timings_cfg = json.loads((REF_DIR / "court_timings.json").read_text(encoding="utf-8"))

    ddl_df = load_and_clean_ddl(canonical)

    print(f"[2/5] Running InLegalBERT extraction on Indian legal corpus (sample={max_legal_rows}, batch_size=32)...", flush=True)
    extractor = InLegalBertFeatureExtractor(batch_size=32)
    legal_scored_df, _ = extractor.fit_svd_on_legal_corpus(
        RAW_LEGAL,
        save_path=SVD_ARTIFACT_PATH,
        n_components=16,
        max_rows=max_legal_rows,
    )

    ddl_df = attach_descriptor_bert_features(ddl_df, extractor, use_cache=True)
    build_lifespan_dataset(ddl_df)

    print("[5/5] Building pilot cases_master.csv (4,000 rows) and lawyers_master.csv...", flush=True)
    build_pilot_cases_and_lawyers(ddl_df, legal_scored_df, nalsa_cfg, timings_cfg, n_pilot=4000)
    print("Phase 1 preprocessing complete.", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="NyayaSetu Odisha Phase 1 Preprocessing")
    parser.add_argument("--max-legal-rows", type=int, default=160, help="Indian legal rows for SVD fit (default 160 for CPU)")
    args = parser.parse_args()
    run_preprocessing(max_legal_rows=args.max_legal_rows)
