"""Shared Supabase <-> StateStore schema mappers and deterministic UUID helpers."""

from __future__ import annotations

import json
import uuid
from datetime import datetime
from typing import Any

import pandas as pd

NYAYA_UUID_NS = uuid.UUID("6f8c2a10-4b7d-4e92-9f41-0d157a000001")

ALLOWED_CASE_STATUSES = {"PENDING", "ASSIGNED", "SCHEDULED", "DISPOSED"}
ALLOWED_TIERS = {"CRITICAL", "HIGH", "MEDIUM", "ROUTINE"}
ALLOWED_SC_ST = {"NONE", "SC", "ST"}
ALLOWED_AVAILABILITY = {"AVAILABLE", "ON_LEAVE", "AT_CAPACITY"}
ALLOWED_SLOT_STATUSES = {"WAITING", "UP_NEXT", "HEARING_NOW", "COMPLETED", "ADJOURNED", "SPILLED_OVER"}


def is_valid_uuid(value: str | None) -> bool:
    if not value:
        return False
    try:
        uuid.UUID(str(value))
        return True
    except (ValueError, TypeError):
        return False


def to_db_uuid(prefix: str, natural_key: str) -> str:
    """Return a deterministic RFC-4122 UUID v5 for idempotent Supabase upserts."""
    raw = str(natural_key).strip()
    if is_valid_uuid(raw):
        return raw.lower()
    return str(uuid.uuid5(NYAYA_UUID_NS, f"{prefix}:{raw}"))


def _safe_int(val: Any, default: int = 0) -> int:
    try:
        if val is None or (isinstance(val, float) and pd.isna(val)):
            return default
        return int(round(float(val)))
    except Exception:
        return default


def _safe_float(val: Any, default: float = 0.0) -> float:
    try:
        if val is None or (isinstance(val, float) and pd.isna(val)):
            return default
        return float(val)
    except Exception:
        return default


def _clamp(val: float, low: float, high: float) -> float:
    return max(low, min(high, val))


def _ensure_hhmmss(hhmm: str, fallback: str = "11:00:00") -> str:
    s = str(hhmm or fallback).strip()
    parts = s.split(":")
    if len(parts) == 2:
        return f"{int(parts[0]):02d}:{int(parts[1]):02d}:00"
    if len(parts) >= 3:
        return f"{int(parts[0]):02d}:{int(parts[1]):02d}:{int(parts[2][:2]):02d}"
    return fallback


def build_tags(sc_st: str, bpl: int, is_woman: int, is_child: int, is_disabled: int, is_det: int) -> list[str]:
    tags: list[str] = []
    if sc_st in ("SC", "ST"):
        tags.append(sc_st)
    if bpl:
        tags.append("BPL")
    if is_woman:
        tags.append("WOMAN")
    if is_child:
        tags.append("CHILD")
    if is_disabled:
        tags.append("DISABLED")
    if is_det:
        tags.append("CUSTODY")
    return tags or ["NONE"]


def courtroom_to_db_row(room: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": room.get("db_id") or to_db_uuid("courtroom", room["court_code"]),
        "court_code": str(room["court_code"]),
        "court_name": str(room["court_name"]),
        "district_code": str(room["district_code"]),
        "sitting_mode": "SUMMER_MORNING" if str(room.get("sitting_mode", "")).upper() == "SUMMER_MORNING" else "STANDARD",
        "morning_start_time": _ensure_hhmmss(str(room.get("morning_start_time", "11:00")), "11:00:00"),
        "morning_capacity_mins": max(1, _safe_int(room.get("morning_capacity_mins"), 150)),
        "afternoon_start_time": _ensure_hhmmss(str(room.get("afternoon_start_time", "14:00")), "14:00:00"),
        "afternoon_capacity_mins": max(1, _safe_int(room.get("afternoon_capacity_mins"), 180)),
        "buffer_pct": round(_clamp(_safe_float(room.get("buffer_pct"), 0.15), 0.05, 0.30), 2),
    }


def lawyer_to_db_row(lw: dict[str, Any]) -> dict[str, Any]:
    bar_no = str(lw["bar_enrollment_no"]).strip()
    specs = lw.get("specializations")
    if isinstance(specs, str):
        specs = [s.strip() for s in specs.split("|") if s.strip()]
    elif not isinstance(specs, list) or not specs:
        specs = ["CRIMINAL"]

    max_cl = max(1, _safe_int(lw.get("max_caseload"), 15))
    cur_cl = max(0, min(max_cl + 2, _safe_int(lw.get("current_active_cases"), 0)))
    avail = str(lw.get("availability_status", "AVAILABLE")).upper()
    if avail not in ALLOWED_AVAILABILITY:
        avail = "AT_CAPACITY" if cur_cl >= max_cl else "AVAILABLE"

    return {
        "id": lw.get("db_id") or to_db_uuid("lawyer", bar_no),
        "bar_enrollment_no": bar_no,
        "full_name": str(lw["full_name"]).strip(),
        "district_code": str(lw["district_code"]).strip(),
        "specializations": [str(s) for s in specs],
        "years_experience": max(0, _safe_int(lw.get("years_experience"), 1)),
        "current_active_cases": cur_cl,
        "max_caseload": max_cl,
        "availability_status": avail,
        "version": max(1, _safe_int(lw.get("version"), 1)),
    }


def db_row_to_lawyer(row: dict[str, Any], local_id: str | None = None) -> dict[str, Any]:
    bar_no = str(row["bar_enrollment_no"])
    return {
        "id": local_id or str(row["id"]),
        "db_id": str(row["id"]),
        "bar_enrollment_no": bar_no,
        "full_name": str(row["full_name"]),
        "district_code": str(row["district_code"]),
        "specializations": list(row.get("specializations") or ["CRIMINAL"]),
        "years_experience": int(row.get("years_experience") or 0),
        "current_active_cases": int(row.get("current_active_cases") or 0),
        "max_caseload": int(row.get("max_caseload") or 15),
        "availability_status": str(row.get("availability_status") or "AVAILABLE"),
        "version": int(row.get("version") or 1),
        "created_at": str(row.get("created_at") or datetime.utcnow().isoformat() + "Z"),
    }


def case_to_db_row(c: dict[str, Any]) -> dict[str, Any]:
    cnr = str(c["cnr_number"]).strip()
    ddl_id = str(c.get("ddl_case_id") or c.get("case_id") or c.get("id") or cnr).strip()
    sc_st = str(c.get("sc_st", "NONE")).upper()
    if sc_st not in ALLOWED_SC_ST:
        sc_st = "NONE"

    tier = str(c.get("priority_tier", "ROUTINE")).upper()
    if tier not in ALLOWED_TIERS:
        tier = "ROUTINE"

    status = str(c.get("status", "PENDING")).upper()
    if status not in ALLOWED_CASE_STATUSES:
        status = "PENDING"

    bpl_b = bool(_safe_int(c.get("bpl"), 0))
    woman_b = bool(_safe_int(c.get("is_woman"), 0))
    child_b = bool(_safe_int(c.get("is_child"), 0))
    disabled_b = bool(_safe_int(c.get("is_disabled"), 0))
    det_b = bool(_safe_int(c.get("is_in_detention"), 0))
    has_law_b = bool(_safe_int(c.get("has_lawyer"), 0))
    elig_b = bool(c.get("is_eligible_legal_aid", True))

    tags = c.get("vulnerable_categories")
    if not isinstance(tags, list) or not tags:
        tags = build_tags(sc_st, int(bpl_b), int(woman_b), int(child_b), int(disabled_b), int(det_b))

    text_comp = round(_clamp(_safe_float(c.get("text_complexity_score"), 0.35), 0.0, 1.0), 4)
    comp_score = round(_clamp(_safe_float(c.get("complexity_score"), text_comp * 100.0), 0.0, 100.0), 2)
    urg_score = round(_clamp(_safe_float(c.get("urgency_score"), 25.0), 0.0, 100.0), 2)
    pred_dur = int(_clamp(_safe_float(c.get("predicted_duration_mins") or c.get("estimated_hearing_mins"), 15.0), 5.0, 180.0))

    lifespan_days = None
    est_ls = c.get("estimated_lifespan")
    if isinstance(est_ls, dict) and est_ls.get("total_days") is not None:
        lifespan_days = max(0, _safe_int(est_ls["total_days"], 0))
    elif c.get("predicted_lifespan_days") is not None:
        lifespan_days = max(0, _safe_int(c.get("predicted_lifespan_days"), 0))

    shap_val = c.get("shap_explanation")
    if isinstance(shap_val, str):
        try:
            shap_val = json.loads(shap_val)
        except Exception:
            shap_val = []

    return {
        "id": c.get("db_id") or to_db_uuid("case", cnr),
        "ddl_case_id": ddl_id,
        "cnr_number": cnr,
        "district_code": str(c["district_code"]).strip(),
        "court_establishment": str(c.get("court_establishment") or "District Court"),
        "court_no": _safe_int(c.get("court_no"), 1),
        "judge_position": str(c.get("judge_position") or "District Judge"),
        "case_type": str(c.get("case_type") or "CRIMINAL_SESSIONS"),
        "canonical_case_type": str(c.get("canonical_case_type") or "CRIMINAL_CASE"),
        "case_domain": str(c.get("case_domain") or "CRIMINAL"),
        "acts_sections": str(c.get("acts_sections") or ""),
        "hearing_stage": str(c.get("hearing_stage") or "ARGUMENTS"),
        "canonical_purpose": str(c.get("canonical_purpose") or "HEARING"),
        "case_summary_text": str(c.get("case_summary_text") or "")[:4000],
        "document_storage_path": c.get("document_storage_path"),
        "filing_date": str(c.get("filing_date") or "2018-06-15")[:10],
        "case_age_days": max(0, _safe_int(c.get("case_age_days"), 0)),
        "sc_st": sc_st,
        "bpl": bpl_b,
        "is_woman": woman_b,
        "is_child": child_b,
        "is_disabled": disabled_b,
        "is_in_detention": det_b,
        "days_in_detention": max(0, _safe_int(c.get("days_in_detention"), 0)),
        "has_lawyer": has_law_b,
        "days_unrepresented": max(0, _safe_int(c.get("days_unrepresented"), 0)),
        "vulnerable_categories": [str(t) for t in tags],
        "annual_income_inr": max(0, _safe_int(c.get("annual_income_inr"), 120000)),
        "is_eligible_legal_aid": elig_b,
        "adjournment_count": max(0, _safe_int(c.get("adjournment_count"), 0)),
        "num_witnesses": max(0, _safe_int(c.get("num_witnesses"), 0)),
        "num_parties": max(1, _safe_int(c.get("num_parties"), 2)),
        "text_complexity_score": text_comp,
        "complexity_score": comp_score,
        "urgency_score": urg_score,
        "priority_tier": tier,
        "predicted_duration_mins": pred_dur,
        "duration_confidence_mins": max(1, _safe_int(c.get("duration_confidence_mins"), 4)),
        "predicted_lifespan_days": lifespan_days,
        "shap_explanation": shap_val or [],
        "status": status,
        "version": max(1, _safe_int(c.get("version"), 1)),
    }


def db_row_to_case(
    row: dict[str, Any],
    days_to_ymd_fn: Any,
    bert_lookup: dict[str, dict[str, float]] | None = None,
) -> dict[str, Any]:
    cid = str(row.get("ddl_case_id") or row["id"])
    cnr = str(row["cnr_number"])
    dist_code_str = str(row["district_code"])
    dist_num = 8 if dist_code_str == "KHORDHA_BBSR" else 1
    est_days = _safe_int(row.get("predicted_lifespan_days"), max(12, _safe_int(row.get("case_age_days"), 30)))
    lifespan_info = days_to_ymd_fn(est_days, low_days=est_days * 0.631, high_days=est_days * 1.577)
    hear_mins = _safe_int(row.get("predicted_duration_mins"), 15)
    bert_feats = (bert_lookup or {}).get(cid) or {f"bert_svd_{k}": 0.0 for k in range(16)}

    return {
        "id": cid,
        "db_id": str(row["id"]),
        "case_id": cid,
        "ddl_case_id": cid,
        "cnr_number": cnr,
        "dist_code": dist_num,
        "district_code": dist_code_str,
        "court_no": _safe_int(row.get("court_no"), 1),
        "court_establishment": str(row.get("court_establishment") or ""),
        "judge_position": str(row.get("judge_position") or "District Judge"),
        "canonical_case_type": str(row.get("canonical_case_type") or "CRIMINAL_CASE"),
        "case_type": str(row.get("case_type") or "CRIMINAL_SESSIONS"),
        "case_domain": str(row.get("case_domain") or "CRIMINAL"),
        "canonical_purpose": str(row.get("canonical_purpose") or "HEARING"),
        "hearing_stage": str(row.get("hearing_stage") or "ARGUMENTS"),
        "acts_sections": str(row.get("acts_sections") or ""),
        "case_summary_text": str(row.get("case_summary_text") or ""),
        "document_storage_path": row.get("document_storage_path"),
        "filing_date": str(row.get("filing_date") or "2018-06-15"),
        "case_age_days": _safe_int(row.get("case_age_days"), 0),
        "sc_st": str(row.get("sc_st") or "NONE"),
        "bpl": int(bool(row.get("bpl", False))),
        "is_woman": int(bool(row.get("is_woman", False))),
        "is_child": int(bool(row.get("is_child", False))),
        "is_disabled": int(bool(row.get("is_disabled", False))),
        "is_in_detention": bool(row.get("is_in_detention", False)),
        "days_in_detention": _safe_int(row.get("days_in_detention"), 0),
        "has_lawyer": bool(row.get("has_lawyer", False)),
        "days_unrepresented": _safe_int(row.get("days_unrepresented"), 0),
        "vulnerable_categories": list(row.get("vulnerable_categories") or ["NONE"]),
        "annual_income_inr": _safe_int(row.get("annual_income_inr"), 120000),
        "is_eligible_legal_aid": bool(row.get("is_eligible_legal_aid", True)),
        "eligibility_reasons": "",
        "district_ml_rank": None,
        "adjournment_count": _safe_int(row.get("adjournment_count"), 0),
        "num_witnesses": _safe_int(row.get("num_witnesses"), 0),
        "num_parties": _safe_int(row.get("num_parties"), 2),
        "text_complexity_score": _safe_float(row.get("text_complexity_score"), 0.35),
        "complexity_score": round(_safe_float(row.get("complexity_score"), 35.0), 2),
        "urgency_score": round(_safe_float(row.get("urgency_score"), 25.0), 2),
        "priority_tier": str(row.get("priority_tier") or "ROUTINE"),
        "predicted_duration_mins": hear_mins,
        "estimated_hearing_mins": hear_mins,
        "duration_confidence_mins": _safe_int(row.get("duration_confidence_mins"), 4),
        "estimated_lifespan": lifespan_info,
        "shap_explanation": list(row.get("shap_explanation") or []),
        "status": str(row.get("status") or "PENDING"),
        "version": _safe_int(row.get("version"), 1),
        "created_at": str(row.get("created_at") or datetime.utcnow().isoformat() + "Z"),
        "updated_at": str(row.get("updated_at") or datetime.utcnow().isoformat() + "Z"),
        **bert_feats,
    }


def cause_list_slot_to_db_row(
    slot: dict[str, Any],
    cause_list_db_id: str,
    court_db_id: str,
    case_db_id: str,
) -> dict[str, Any]:
    live_status = str(slot.get("live_status", "WAITING")).upper()
    if live_status not in ALLOWED_SLOT_STATUSES:
        live_status = "WAITING"
    pos = max(1, _safe_int(slot.get("position_order") or slot.get("position"), 1))
    sched_date = str(slot.get("schedule_date") or datetime.utcnow().strftime("%Y-%m-%d"))[:10]
    slot_key = f"{court_db_id}:{sched_date}:{pos}:{case_db_id}"

    row: dict[str, Any] = {
        "id": slot.get("db_id") or to_db_uuid("slot", slot_key),
        "cause_list_id": cause_list_db_id,
        "court_id": court_db_id,
        "case_id": case_db_id,
        "hearing_date": sched_date,
        "session": "AFTERNOON" if str(slot.get("session", "")).upper() == "AFTERNOON" else "MORNING",
        "position": pos,
        "estimated_start_time": _ensure_hhmmss(str(slot.get("estimated_start_time", "11:00")), "11:00:00"),
        "estimated_end_time": _ensure_hhmmss(str(slot.get("estimated_end_time", "11:15")), "11:15:00"),
        "predicted_duration_mins": int(_clamp(_safe_float(slot.get("predicted_duration_mins"), 15.0), 5.0, 180.0)),
        "live_status": live_status,
        "version": max(1, _safe_int(slot.get("version"), 1)),
    }
    if slot.get("actual_duration_mins") is not None:
        row["actual_duration_mins"] = max(0, _safe_int(slot.get("actual_duration_mins"), 0))
    return row
