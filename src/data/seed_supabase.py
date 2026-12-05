"""Idempotent Supabase Postgres Seeder for NyayaSetu Odisha.

Upserts:
- 4 Odisha pilot courtrooms (Khordha/BBSR & Cuttack)
- 20 DLSA panel advocates from data/processed/lawyers_master.csv
- Balanced 250-case batch (125 KHORDHA_BBSR + 125 CUTTACK) from data/processed/prioritized_queue_full.csv in batches of 50
- Initial disjoint OR-Tools cause_lists & cause_list_slots for today
"""

from __future__ import annotations

import json
import os
import sys
from datetime import datetime
from pathlib import Path
from typing import Any

import pandas as pd
from dotenv import load_dotenv
from supabase import create_client

from src.app.state_store import (
    DEFAULT_COURTROOMS,
    DOMAIN_TO_FRONTEND_CASE_TYPE,
    LAWYERS_CSV,
    PRIORITIZED_CSV,
    PURPOSE_TO_FRONTEND_STAGE,
    _is_usable_secret,
    select_disjoint_courtroom_cases,
)
from src.app.supabase_mapper import (
    build_tags,
    case_to_db_row,
    cause_list_slot_to_db_row,
    courtroom_to_db_row,
    lawyer_to_db_row,
    to_db_uuid,
)
from src.scheduler.cause_list_optimizer import optimize_daily_cause_list

load_dotenv()


def _build_case_dict(row: pd.Series) -> dict[str, Any]:
    cid = str(row["case_id"])
    cnr = str(row["cnr_number"])
    score_col = "ml_urgency_score" if "ml_urgency_score" in row.index else "urgency_score"
    tags = build_tags(
        str(row["sc_st"]),
        int(row["bpl"]),
        int(row["is_woman"]),
        int(row["is_child"]),
        int(row["is_disabled"]),
        int(row["is_in_detention"]),
    )

    shap_factors: list[dict[str, Any]] = []
    if "top_shap_reasons" in row.index and pd.notna(row["top_shap_reasons"]):
        try:
            shap_factors = json.loads(str(row["top_shap_reasons"]))
        except Exception:
            shap_factors = []

    est_days = (
        int(row["predicted_lifespan_days"])
        if "predicted_lifespan_days" in row.index and pd.notna(row["predicted_lifespan_days"])
        else max(12, int(row["case_age_days"]))
    )
    hear_mins = (
        int(row["predicted_hearing_mins"])
        if "predicted_hearing_mins" in row.index and pd.notna(row["predicted_hearing_mins"])
        else int(row["actual_hearing_mins"])
    )
    is_elig = (
        bool(row["is_nalsa_eligible"])
        if "is_nalsa_eligible" in row.index and pd.notna(row["is_nalsa_eligible"])
        else bool(int(row["is_eligible_legal_aid"]))
    )

    return {
        "id": cid,
        "db_id": to_db_uuid("case", cnr),
        "case_id": cid,
        "ddl_case_id": cid,
        "cnr_number": cnr,
        "district_code": str(row["district_code"]),
        "court_no": int(row["court_no"]),
        "court_establishment": str(row["court_establishment"]),
        "judge_position": str(row["judge_position"]),
        "canonical_case_type": str(row["canonical_case_type"]),
        "case_type": DOMAIN_TO_FRONTEND_CASE_TYPE.get(str(row["case_domain"]), "CRIMINAL_SESSIONS"),
        "case_domain": str(row["case_domain"]),
        "canonical_purpose": str(row["canonical_purpose"]),
        "hearing_stage": PURPOSE_TO_FRONTEND_STAGE.get(str(row["canonical_purpose"]), "ARGUMENTS"),
        "acts_sections": f"{row['canonical_case_type']} ({row['case_domain']})",
        "case_summary_text": str(row["case_summary_text"]),
        "filing_date": "2018-06-15",
        "case_age_days": int(row["case_age_days"]),
        "sc_st": str(row["sc_st"]),
        "bpl": int(row["bpl"]),
        "is_woman": int(row["is_woman"]),
        "is_child": int(row["is_child"]),
        "is_disabled": int(row["is_disabled"]),
        "is_in_detention": bool(int(row["is_in_detention"])),
        "days_in_detention": int(row["days_in_detention"]),
        "has_lawyer": bool(int(row["has_lawyer"])),
        "days_unrepresented": int(row["days_unrepresented"]),
        "vulnerable_categories": tags,
        "annual_income_inr": int(row["annual_income_inr"]),
        "is_eligible_legal_aid": is_elig,
        "adjournment_count": int(row["adjournment_count"]),
        "num_witnesses": int(row["num_witnesses"]),
        "num_parties": int(row["num_parties"]),
        "text_complexity_score": float(row["text_complexity_score"]),
        "complexity_score": round(float(row["text_complexity_score"]) * 100.0, 2),
        "urgency_score": round(float(row[score_col]), 2),
        "priority_tier": str(row["priority_tier"]),
        "predicted_duration_mins": hear_mins,
        "estimated_hearing_mins": hear_mins,
        "duration_confidence_mins": 4,
        "predicted_lifespan_days": est_days,
        "shap_explanation": shap_factors,
        "status": "ASSIGNED" if int(row["has_lawyer"]) else "PENDING",
        "version": 1,
    }


def seed_supabase(per_district: int = 125, batch_size: int = 50) -> dict[str, int]:
    supabase_url = os.getenv("SUPABASE_URL", "").strip()
    supabase_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not supabase_url or not _is_usable_secret(supabase_key):
        raise RuntimeError(
            "SUPABASE_URL and a valid SUPABASE_SERVICE_ROLE_KEY must be set in root .env before running seed_supabase.py."
        )
    if not LAWYERS_CSV.exists() or not PRIORITIZED_CSV.exists():
        raise FileNotFoundError(f"Missing processed CSV inputs: {LAWYERS_CSV} or {PRIORITIZED_CSV}")

    client = create_client(supabase_url, supabase_key)

    # 1. Upsert 4 courtrooms
    room_rows = [courtroom_to_db_row(r) for r in DEFAULT_COURTROOMS]
    client.table("courtrooms").upsert(room_rows, on_conflict="court_code").execute()
    print(f"[seed_supabase] Upserted {len(room_rows)} courtrooms.")

    # 2. Upsert 20 DLSA panel advocates
    ldf = pd.read_csv(LAWYERS_CSV, low_memory=False)
    lawyer_rows = [lawyer_to_db_row(row.to_dict()) for _, row in ldf.iterrows()]
    client.table("lawyers").upsert(lawyer_rows, on_conflict="bar_enrollment_no").execute()
    print(f"[seed_supabase] Upserted {len(lawyer_rows)} DLSA panel advocates.")

    # 3. Balanced 250-case batch (125 KHORDHA_BBSR + 125 CUTTACK), batched by 50
    cdf = pd.read_csv(PRIORITIZED_CSV, low_memory=False)
    score_col = "ml_urgency_score" if "ml_urgency_score" in cdf.columns else "urgency_score"
    sort_cols = ["is_actionable_queue", score_col] if "is_actionable_queue" in cdf.columns else [score_col]
    asc_flags = [False, False] if "is_actionable_queue" in cdf.columns else [False]
    cdf_sorted = cdf.sort_values(sort_cols, ascending=asc_flags)

    bbsr_df = cdf_sorted[cdf_sorted["district_code"] == "KHORDHA_BBSR"].head(per_district)
    ctc_df = cdf_sorted[cdf_sorted["district_code"] == "CUTTACK"].head(per_district)
    seed_df = pd.concat([bbsr_df, ctc_df], ignore_index=True)

    case_dicts = [_build_case_dict(row) for _, row in seed_df.iterrows()]
    case_db_rows = [case_to_db_row(c) for c in case_dicts]

    for start in range(0, len(case_db_rows), batch_size):
        chunk = case_db_rows[start : start + batch_size]
        client.table("cases").upsert(chunk, on_conflict="cnr_number").execute()
        print(f"[seed_supabase] Upserted cases batch {start + 1}-{start + len(chunk)} / {len(case_db_rows)}")

    # 4. Seed today's initial disjoint OR-Tools cause_lists & cause_list_slots
    today = datetime.utcnow().strftime("%Y-%m-%d")
    room_cases_map = select_disjoint_courtroom_cases(case_dicts, DEFAULT_COURTROOMS, per_room=12)
    total_slots = 0
    for room in DEFAULT_COURTROOMS:
        room_db = courtroom_to_db_row(room)
        court_db_id = room_db["id"]
        sched = optimize_daily_cause_list(
            room_cases_map.get(room["id"], []),
            courtroom_id=room["id"],
            district_code=room["district_code"],
            schedule_date=today,
            sitting_mode=room["sitting_mode"],
            buffer_pct=room["buffer_pct"],
        )
        metrics = sched["metrics"]
        cl_db_id = to_db_uuid("cause_list", f"{court_db_id}:{today}")
        cl_row = {
            "id": cl_db_id,
            "court_id": court_db_id,
            "hearing_date": today,
            "sitting_mode": "STANDARD",
            "buffer_pct": float(sched["buffer_pct"]),
            "morning_utilization_pct": float(metrics["morning_utilization_pct"]),
            "afternoon_utilization_pct": float(metrics["afternoon_utilization_pct"]),
            "scheduled_count": int(metrics["scheduled_count"]),
            "deferred_overflow_count": int(metrics["deferred_overflow_count"]),
        }
        cl_res = client.table("cause_lists").upsert(cl_row, on_conflict="court_id,hearing_date").execute()
        if cl_res.data:
            cl_db_id = str(cl_res.data[0]["id"])

        client.table("cause_list_slots").delete().eq("court_id", court_db_id).eq("hearing_date", today).execute()
        slot_rows: list[dict[str, Any]] = []
        case_by_local = {c["id"]: c for c in case_dicts}
        for s in sched["slots"]:
            c_obj = case_by_local.get(str(s["case_id"]))
            if not c_obj:
                continue
            slot_rows.append(cause_list_slot_to_db_row(s, cl_db_id, court_db_id, c_obj["db_id"]))

        if slot_rows:
            client.table("cause_list_slots").insert(slot_rows).execute()
            total_slots += len(slot_rows)

    counts = {
        "courtrooms": len(room_rows),
        "lawyers": len(lawyer_rows),
        "cases": len(case_db_rows),
        "cause_lists": len(DEFAULT_COURTROOMS),
        "cause_list_slots": total_slots,
    }
    print("[seed_supabase] Summary:", counts)
    return counts


if __name__ == "__main__":
    try:
        seed_supabase()
    except Exception as exc:
        print(f"[seed_supabase] ERROR: {exc}", file=sys.stderr)
        sys.exit(1)
