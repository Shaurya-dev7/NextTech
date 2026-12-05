"""FastAPI Application for NyayaSetu Odisha (Phases 3 & 4).

Supports both:
- `/api/v1/*` routes (exact camelCase ApiResponse<T> contracts for frontend/src/services/api.ts)
- `/api/*` REST endpoints (/api/health, /api/cases, /api/predict, /api/triage/*, /api/scheduler/*, etc.)
"""

from __future__ import annotations

import os
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from src.agent.nemotron_agent import evaluate_top_15_with_nemotron, generate_bilingual_alert
from src.app.auth import AuthContext, get_current_user
from src.app.state_store import DOMAIN_TO_FRONTEND_CASE_TYPE, StateStore
from src.ml.predictor import TRAINED_DIR, predict_case_outcomes
from src.scheduler.cause_list_optimizer import optimize_daily_cause_list, recalculate_live_schedule
from src.scheduler.lawyer_matcher import match_lawyers_for_case

load_dotenv()

app = FastAPI(
    title="NyayaSetu Odisha API",
    description="Legal Aid Case Triage & Dynamic Cause-List Scheduling API for Odisha District Courts",
    version="1.0.0",
)

_extra_origins = [o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
        "http://localhost:3000",
        *_extra_origins,
    ],
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

store = StateStore()


# ─── Envelope & Frontend Serializers ───
def _envelope(data: Any) -> dict[str, Any]:
    return {
        "success": True,
        "data": data,
        "error": None,
        "meta": {
            "requestId": f"req_{uuid.uuid4().hex[:8]}",
            "timestamp": datetime.utcnow().isoformat() + "Z",
        },
    }


def _to_fe_case(c: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": c["id"],
        "cnrNumber": c["cnr_number"],
        "districtCode": c["district_code"],
        "courtEstablishment": c["court_establishment"],
        "caseType": c["case_type"],
        "actsSections": c["acts_sections"],
        "hearingStage": c["hearing_stage"],
        "caseSummaryText": c["case_summary_text"],
        "documentStoragePath": c.get("document_storage_path"),
        "filingDate": c.get("filing_date", "2018-06-15"),
        "caseAgeDays": int(c.get("case_age_days", 0)),
        "isInDetention": bool(c.get("is_in_detention", False)),
        "daysInDetention": int(c.get("days_in_detention", 0)),
        "hasLawyer": bool(c.get("has_lawyer", False)),
        "daysUnrepresented": int(c.get("days_unrepresented", 0)),
        "vulnerableCategories": c.get("vulnerable_categories", ["NONE"]),
        "annualIncomeInr": c.get("annual_income_inr"),
        "isEligibleLegalAid": bool(c.get("is_eligible_legal_aid", False)),
        "adjournmentCount": int(c.get("adjournment_count", 0)),
        "numWitnesses": int(c.get("num_witnesses", 0)),
        "numParties": int(c.get("num_parties", 2)),
        "complexityScore": c.get("complexity_score"),
        "urgencyScore": c.get("urgency_score"),
        "priorityTier": c.get("priority_tier"),
        "predictedDurationMins": c.get("predicted_duration_mins"),
        "durationConfidenceMins": c.get("duration_confidence_mins", 4),
        "shapExplanation": c.get("shap_explanation", []),
        "status": c.get("status", "PENDING"),
        "version": int(c.get("version", 1)),
        "createdAt": c.get("created_at"),
        "updatedAt": c.get("updated_at"),
    }


def _to_fe_slot(s: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": s["id"],
        "courtroomId": s["courtroom_id"],
        "caseId": s["case_id"],
        "scheduleDate": s["schedule_date"],
        "session": s["session"],
        "positionOrder": s["position_order"],
        "estimatedStartTime": s["estimated_start_time"],
        "estimatedEndTime": s["estimated_end_time"],
        "predictedDurationMins": s["predicted_duration_mins"],
        "actualDurationMins": s.get("actual_duration_mins"),
        "liveStatus": s["live_status"],
        "version": int(s.get("version", 1)),
        "updatedAt": s.get("updated_at"),
        "cnrNumber": s.get("cnr_number"),
        "caseType": s.get("case_type"),
        "actsSections": s.get("acts_sections"),
        "hearingStage": s.get("hearing_stage"),
    }


def _find_case_slot_info(case_id: str) -> tuple[int | None, str | None]:
    for cl in store.cause_lists.values():
        for s in cl.get("slots", []):
            if str(s["case_id"]) == str(case_id):
                return int(s["position_order"]), str(s.get("calling_window") or f"{s['estimated_start_time']} - {s['estimated_end_time']}")
    return None, None


# ─── Request Schemas ───
class PredictPayload(BaseModel):
    cnr_number: str = "ODKH010099122026"
    district_code: str = "KHORDHA_BBSR"
    dist_code: int | None = None
    court_no: int = 2
    judge_position: str = "chief judicial magistrate"
    canonical_case_type: str = "BAIL_APPLICATION"
    case_domain: str = "BAIL"
    canonical_purpose: str = "BAIL"
    case_summary_text: str = Field(..., min_length=10)
    sc_st: str = "SC"
    bpl: int = 1
    annual_income_inr: int = 90000
    is_woman: int = 0
    is_child: int = 0
    is_disabled: int = 0
    is_in_detention: int = 1
    days_in_detention: int = 74
    has_lawyer: int = 0
    days_unrepresented: int = 74
    is_eligible_legal_aid: int = 1
    adjournment_count: int = 3
    num_witnesses: int = 2
    num_parties: int = 2
    case_age_days: int = 74
    first_listing_lag_days: float = 4.0
    filing_month: int = 9
    filing_dayofweek: int = 2
    filing_quarter: int = 3
    district_name: str | None = None


class SuggestNextPayload(BaseModel):
    district_code: str = "KHORDHA_BBSR"
    top_k: int = 15
    force_refresh: bool = False


class MatchLawyersPayload(BaseModel):
    case_id: str
    top_n: int = 3


class AssignmentPayload(BaseModel):
    case_id: str
    lawyer_id: str
    recommendation_id: str | None = None
    override_reason: str | None = None
    expected_case_version: int = 1


class ScheduleGeneratePayload(BaseModel):
    courtroom_id: str
    schedule_date: str | None = None
    sitting_mode: str = "STANDARD"
    case_ids: list[str] = Field(default_factory=list)
    buffer_pct: float = 0.15


class SlotStatusPayload(BaseModel):
    live_status: str
    actual_duration_mins: int | None = None
    auto_reoptimize_session: bool = True
    expected_version: int = 1


class RecalculatePayload(BaseModel):
    courtroom_id: str = "cr001-bbsr-dj"
    trigger_case_id: str
    event_type: str
    actual_duration_mins: int | None = None


class NotificationPreviewPayload(BaseModel):
    case_id: str
    language: str = "BOTH"
    dispatch_fcm: bool = False


# ═══════════════════════════════════════════════════════════════════════
# CORE /api/* ENDPOINTS (Step 4 Spec)
# ═══════════════════════════════════════════════════════════════════════

@app.get("/api/health")
def api_health() -> dict[str, Any]:
    trained_files = {
        "inlegalbert_svd": (TRAINED_DIR / "inlegalbert_svd.joblib").exists(),
        "lifespan_xgb": (TRAINED_DIR / "lifespan_xgb.json").exists(),
        "hearing_duration_xgb": (TRAINED_DIR / "hearing_duration_xgb.json").exists(),
        "urgency_xgb": (TRAINED_DIR / "urgency_xgb.json").exists(),
    }
    return {
        "status": "ok",
        "models_ready": all(trained_files.values()),
        "models": trained_files,
        "state_store_mode": store.mode,
        "firebase_mode": "live" if os.getenv("FIREBASE_PROJECT_ID", "").strip() else "sandbox_demo",
        "nemotron_mode": "nvidia_nim" if os.getenv("NVIDIA_API_KEY", "").strip() else "deterministic_fallback",
        "cases_loaded": len(store.cases),
        "lawyers_loaded": len(store.lawyers),
    }


@app.get("/api/courtrooms")
def api_courtrooms(district_code: str | None = None) -> dict[str, Any]:
    rooms = [r for r in store.courtrooms if not district_code or r["district_code"] == district_code]
    return {"courtrooms": rooms}


@app.get("/api/cases")
def api_list_cases(
    district_code: str | None = None,
    priority_tier: str | None = None,
    case_type: str | None = None,
    search: str | None = None,
    unrepresented_only: bool = False,
    limit: int = Query(default=25, ge=1, le=200),
    page: int = Query(default=1, ge=1),
) -> dict[str, Any]:
    items = list(store.cases.values())
    if district_code:
        items = [c for c in items if c["district_code"] == district_code]
    if priority_tier:
        items = [c for c in items if c["priority_tier"] == priority_tier]
    if case_type:
        ct_up = case_type.upper()
        items = [
            c for c in items
            if str(c.get("case_type", "")).upper() == ct_up
            or str(c.get("canonical_case_type", "")).upper() == ct_up
        ]
    if unrepresented_only:
        items = [c for c in items if not c["has_lawyer"]]
    if search and search.strip():
        q = search.strip().lower()
        items = [
            c for c in items
            if q in str(c.get("cnr_number", "")).lower()
            or q in str(c.get("court_establishment", "")).lower()
            or q in str(c.get("canonical_case_type", "")).lower()
            or q in str(c.get("acts_sections", "")).lower()
            or q in str(c.get("case_summary_text", "")).lower()
        ]
    items.sort(key=lambda x: float(x.get("urgency_score") or 0), reverse=True)
    start = (page - 1) * limit
    sliced = items[start : start + limit]
    return {"items": sliced, "total": len(items), "page": page, "limit": limit}


@app.get("/api/cases/{case_id}")
def api_get_case(case_id: str) -> dict[str, Any]:
    c = store.resolve_case(case_id)
    if not c:
        raise HTTPException(status_code=404, detail="Case not found")
    pos, window = _find_case_slot_info(case_id)
    alert = generate_bilingual_alert(c, position=pos or 1, calling_window=window or "11:00 AM – 11:25 AM")

    assigned_lawyer = c.get("assigned_lawyer")
    if assigned_lawyer is None and c.get("has_lawyer"):
        # Check recorded assignments or match an available district panel advocate for display continuity
        asgn = next((a for a in reversed(store.assignments) if str(a["case_id"]) == str(case_id)), None)
        if asgn and asgn["lawyer_id"] in store.lawyers:
            lw = store.lawyers[asgn["lawyer_id"]]
            assigned_lawyer = {
                "lawyer_id": lw["id"],
                "full_name": lw["full_name"],
                "bar_enrollment_no": lw["bar_enrollment_no"],
                "specializations": lw["specializations"],
                "years_experience": lw["years_experience"],
            }

    return {
        **c,
        "top_shap_reasons": c.get("shap_explanation", []),
        "assigned_lawyer": assigned_lawyer,
        "live_position": pos,
        "calling_window": window,
        "bilingual_alert": alert,
    }


@app.post("/api/predict")
def api_predict(payload: PredictPayload) -> dict[str, Any]:
    data = payload.model_dump()
    if data["dist_code"] is None:
        data["dist_code"] = 8 if data["district_code"] == "KHORDHA_BBSR" else 1
    if data["district_name"] is None:
        data["district_name"] = "Khurda" if data["dist_code"] == 8 else "Cuttack"
    data["is_pilot_district"] = 1 if data["dist_code"] in (1, 8) else 0
    data["is_sc_st_special_court"] = 1 if "sc and st" in data["judge_position"].lower() else 0
    data["is_female_petitioner"] = data["is_woman"]
    data["is_female_defendant"] = 0
    data["has_female_adv_pet"] = 0
    data["has_female_adv_def"] = 0
    data["is_gender_unknown"] = 0
    data["has_first_list_date"] = 1
    result = predict_case_outcomes(data)
    return {
        "cnr_number": payload.cnr_number,
        **result,
    }


@app.post("/api/cases", status_code=201)
def api_create_case(
    payload: PredictPayload,
    user: AuthContext = Depends(get_current_user),
) -> dict[str, Any]:
    """Register a newly filed petition into the live DLSA triage queue with InLegalBERT + XGBoost + SHAP scoring."""
    from src.app.state_store import PURPOSE_TO_FRONTEND_STAGE
    from src.app.supabase_mapper import build_tags, case_to_db_row, to_db_uuid

    data = payload.model_dump()
    if data["dist_code"] is None:
        data["dist_code"] = 8 if data["district_code"] == "KHORDHA_BBSR" else 1
    if data["district_name"] is None:
        data["district_name"] = "Khurda" if data["dist_code"] == 8 else "Cuttack"
    data["is_pilot_district"] = 1 if data["dist_code"] in (1, 8) else 0
    data["is_sc_st_special_court"] = 1 if "sc and st" in data["judge_position"].lower() else 0
    data["is_female_petitioner"] = data["is_woman"]
    data["is_female_defendant"] = 0
    data["has_female_adv_pet"] = 0
    data["has_female_adv_def"] = 0
    data["is_gender_unknown"] = 0
    data["has_first_list_date"] = 1

    result = predict_case_outcomes(data)
    cid = f"intake-{uuid.uuid4().hex[:10]}"
    now_iso = datetime.utcnow().isoformat() + "Z"
    db_id = to_db_uuid("case", payload.cnr_number)
    tags = build_tags(
        payload.sc_st,
        payload.bpl,
        payload.is_woman,
        payload.is_child,
        payload.is_disabled,
        payload.is_in_detention,
    )

    new_case: dict[str, Any] = {
        "id": cid,
        "db_id": db_id,
        "case_id": cid,
        "ddl_case_id": cid,
        "cnr_number": payload.cnr_number,
        "dist_code": data["dist_code"],
        "district_code": payload.district_code,
        "court_no": payload.court_no,
        "court_establishment": (
            "District & Sessions Court, Khurda, BBSR"
            if payload.district_code == "KHORDHA_BBSR"
            else "District and Sessions Court, Cuttack"
        ),
        "judge_position": payload.judge_position,
        "canonical_case_type": payload.canonical_case_type,
        "case_type": DOMAIN_TO_FRONTEND_CASE_TYPE.get(payload.case_domain, "CRIMINAL_SESSIONS"),
        "case_domain": payload.case_domain,
        "canonical_purpose": payload.canonical_purpose,
        "hearing_stage": PURPOSE_TO_FRONTEND_STAGE.get(payload.canonical_purpose, "ARGUMENTS"),
        "acts_sections": f"{payload.canonical_case_type} ({payload.case_domain})",
        "case_summary_text": payload.case_summary_text,
        "document_storage_path": None,
        "filing_date": datetime.utcnow().strftime("%Y-%m-%d"),
        "case_age_days": payload.case_age_days,
        "sc_st": payload.sc_st,
        "bpl": payload.bpl,
        "is_woman": payload.is_woman,
        "is_child": payload.is_child,
        "is_disabled": payload.is_disabled,
        "is_in_detention": bool(payload.is_in_detention),
        "days_in_detention": payload.days_in_detention,
        "has_lawyer": bool(payload.has_lawyer),
        "days_unrepresented": payload.days_unrepresented,
        "vulnerable_categories": tags,
        "annual_income_inr": payload.annual_income_inr,
        "is_eligible_legal_aid": bool(payload.is_eligible_legal_aid),
        "eligibility_reasons": "Live Section 12 DLSA Intake",
        "district_ml_rank": None,
        "adjournment_count": payload.adjournment_count,
        "num_witnesses": payload.num_witnesses,
        "num_parties": payload.num_parties,
        "text_complexity_score": 0.68,
        "complexity_score": 68.0,
        "urgency_score": result["urgency_score"],
        "priority_tier": result["priority_tier"],
        "predicted_duration_mins": result["estimated_hearing_mins"],
        "estimated_hearing_mins": result["estimated_hearing_mins"],
        "duration_confidence_mins": 4,
        "estimated_lifespan": result["estimated_lifespan"],
        "shap_explanation": result["top_shap_reasons"],
        "status": "ASSIGNED" if payload.has_lawyer else "PENDING",
        "version": 1,
        "created_at": now_iso,
        "updated_at": now_iso,
    }
    store.cases[cid] = new_case
    store._case_db_to_local[db_id] = cid
    if store.supabase:
        try:
            store.supabase.table("cases").upsert(case_to_db_row(new_case), on_conflict="cnr_number").execute()
        except Exception:
            pass
    store.log_audit(
        user.user_id,
        user.role,
        "INTAKE_CASE",
        "case",
        cid,
        {"cnr_number": payload.cnr_number, "urgency_score": result["urgency_score"], "priority_tier": result["priority_tier"]},
    )
    return new_case


@app.get("/api/triage/queue")
def api_triage_queue(
    district_code: str | None = None,
    priority_tier: str | None = None,
    unrepresented_only: bool = True,
    limit: int = Query(default=50, ge=1, le=200),
) -> dict[str, Any]:
    items = [c for c in store.cases.values() if c.get("is_eligible_legal_aid", True)]
    if district_code:
        items = [c for c in items if c["district_code"] == district_code]
    if priority_tier:
        items = [c for c in items if c["priority_tier"] == priority_tier]
    if unrepresented_only:
        items = [c for c in items if not c["has_lawyer"]]
    items.sort(key=lambda x: float(x.get("urgency_score") or 0), reverse=True)
    return {"items": items[:limit], "total": len(items), "page": 1, "limit": limit}


@app.post("/api/triage/nemotron-evaluate")
def api_nemotron_evaluate(payload: SuggestNextPayload) -> dict[str, Any]:
    if not payload.force_refresh and payload.district_code in store.latest_agent_rec:
        cached = store.latest_agent_rec[payload.district_code]
        rec_case = store.cases.get(str(cached.get("recommended_case_id")))
        if rec_case is None or not rec_case.get("has_lawyer", False):
            return cached

    candidates = [
        c for c in store.cases.values()
        if (not payload.district_code or c["district_code"] == payload.district_code)
        and c.get("is_eligible_legal_aid", True)
        and not c["has_lawyer"]
    ]
    if not candidates:
        candidates = [c for c in store.cases.values() if not payload.district_code or c["district_code"] == payload.district_code]
    candidates.sort(key=lambda x: float(x.get("urgency_score") or 0), reverse=True)
    top_candidates = candidates[: min(15, payload.top_k)]
    rec = evaluate_top_15_with_nemotron(top_candidates)
    store.latest_agent_rec[payload.district_code] = rec
    store.persist_agent_recommendation(
        payload.district_code,
        rec,
        [str(c["id"]) for c in top_candidates],
    )
    return rec


@app.get("/api/lawyers/match/{case_id}")
def api_match_lawyers_get(case_id: str, top_n: int = 3) -> dict[str, Any]:
    c = store.resolve_case(case_id)
    if not c:
        raise HTTPException(status_code=404, detail="Case not found")
    matches = match_lawyers_for_case(c, list(store.lawyers.values()), top_n=top_n)
    return {"case_id": case_id, "matches": matches}


@app.post("/api/assignments")
def api_create_assignment(
    payload: AssignmentPayload,
    user: AuthContext = Depends(get_current_user),
) -> dict[str, Any]:
    c = store.resolve_case(payload.case_id)
    lw = store.resolve_lawyer(payload.lawyer_id)
    if not c or not lw:
        raise HTTPException(status_code=404, detail="Case or Lawyer not found")
    if int(c.get("version", 1)) != int(payload.expected_case_version) and c.get("has_lawyer"):
        raise HTTPException(status_code=409, detail="OPTIMISTIC_LOCK_CONFLICT (case was already updated)")
    if lw["current_active_cases"] >= lw["max_caseload"] and not payload.override_reason:
        raise HTTPException(status_code=409, detail="LAWYER_AT_CAPACITY (provide override_reason)")
    if lw["current_active_cases"] >= lw["max_caseload"] + 2:
        raise HTTPException(status_code=409, detail="LAWYER_HARD_CAP_REACHED")

    # Compute genuine OR-Tools/heuristic match score rather than hardcoding
    ranked_matches = match_lawyers_for_case(c, list(store.lawyers.values()), top_n=len(store.lawyers))
    matched_entry = next((m for m in ranked_matches if str(m["lawyer_id"]) == str(lw["id"])), None)
    computed_score = float(matched_entry["match_score"]) if matched_entry else 75.0
    spec_match = bool(matched_entry["specialization_match"]) if matched_entry else False

    lw["current_active_cases"] += 1
    lw["version"] = int(lw.get("version", 1)) + 1
    if lw["current_active_cases"] >= lw["max_caseload"]:
        lw["availability_status"] = "AT_CAPACITY"
    c["has_lawyer"] = True
    c["status"] = "ASSIGNED"
    c["version"] += 1
    c["updated_at"] = datetime.utcnow().isoformat() + "Z"
    c["assigned_lawyer"] = {
        "lawyer_id": lw["id"],
        "full_name": lw["full_name"],
        "bar_enrollment_no": lw["bar_enrollment_no"],
        "specializations": lw["specializations"],
        "years_experience": lw["years_experience"],
    }

    assignment = {
        "id": str(uuid.uuid4()),
        "case_id": c["id"],
        "lawyer_id": lw["id"],
        "assigned_by": user.user_id,
        "match_score": round(computed_score, 2),
        "assignment_rationale": {
            "district_match": lw["district_code"] == c["district_code"],
            "specialization_match": spec_match,
            "specialization": lw["specializations"],
        },
        "was_ai_recommended": bool(payload.recommendation_id),
        "override_reason": payload.override_reason,
        "status": "ACTIVE",
        "days_to_assign": int(c.get("days_unrepresented", 0)),
        "assigned_at": datetime.utcnow().isoformat() + "Z",
        "completed_at": None,
    }
    store.assignments.append(assignment)
    store.persist_assignment(assignment, c, lw)
    store.log_audit(user.user_id, user.role, "ASSIGN_LAWYER", "case", c["id"], assignment)
    return assignment


@app.get("/api/scheduler/cause-list")
def api_get_cause_list(courtroom_id: str = "cr001-bbsr-dj") -> dict[str, Any]:
    cl = store.cause_lists.get(courtroom_id)
    if not cl:
        raise HTTPException(status_code=404, detail="Cause list not found for courtroom")
    return cl


@app.post("/api/scheduler/optimize")
def api_optimize_schedule(
    payload: ScheduleGeneratePayload,
    user: AuthContext = Depends(get_current_user),
) -> dict[str, Any]:
    room = store.resolve_courtroom(payload.courtroom_id) or store.courtrooms[0]
    dist = room["district_code"]
    dist_pool = [c for c in store.cases.values() if c["district_code"] == dist]

    if payload.case_ids:
        selected = [c for cid in payload.case_ids if (c := store.resolve_case(cid)) is not None]
    else:
        selected = []

    if not selected:
        # Build balanced 40-case solver window mixing high-urgency + aged routine cases
        dist_rooms = [r["id"] for r in store.courtrooms if r["district_code"] == dist]
        room_idx = dist_rooms.index(room["id"]) if room["id"] in dist_rooms else 0
        urgent_cases = sorted(
            [c for c in dist_pool if c.get("priority_tier") in ("CRITICAL", "HIGH") or c.get("is_in_detention")],
            key=lambda x: float(x.get("urgency_score") or 0),
            reverse=True,
        )
        routine_cases = sorted(
            [c for c in dist_pool if not (c.get("priority_tier") in ("CRITICAL", "HIGH") or c.get("is_in_detention"))],
            key=lambda x: (int(x.get("case_age_days") or 0), float(x.get("urgency_score") or 0)),
            reverse=True,
        )
        u_slice = urgent_cases[room_idx * 24 : (room_idx + 1) * 24] or urgent_cases[:24]
        r_slice = routine_cases[room_idx * 16 : (room_idx + 1) * 16] or routine_cases[:16]
        seen = set()
        selected = []
        for item in u_slice + r_slice + dist_pool:
            if item["id"] not in seen:
                seen.add(item["id"])
                selected.append(item)
            if len(selected) >= 40:
                break

    sched = optimize_daily_cause_list(
        selected,
        courtroom_id=room["id"],
        district_code=dist,
        schedule_date=payload.schedule_date,
        sitting_mode=payload.sitting_mode,
        buffer_pct=payload.buffer_pct,
    )
    store.cause_lists[room["id"]] = sched
    store.persist_cause_list(room["id"], sched)
    store.sync_public_display_board(room["id"], sched)
    store.log_audit(
        user.user_id,
        user.role,
        "OPTIMIZE_CAUSE_LIST",
        "cause_list",
        room["id"],
        {"sitting_mode": sched["sitting_mode"], "scheduled_count": sched["metrics"]["scheduled_count"]},
    )
    return sched


@app.post("/api/scheduler/recalculate")
def api_recalculate_schedule(
    payload: RecalculatePayload,
    user: AuthContext = Depends(get_current_user),
) -> dict[str, Any]:
    cl = store.cause_lists.get(payload.courtroom_id)
    if not cl:
        raise HTTPException(status_code=404, detail="Courtroom schedule not found")
    dist = cl["district_code"]
    pool = sorted(
        [c for c in store.cases.values() if c["district_code"] == dist],
        key=lambda x: float(x.get("urgency_score") or 0) + min(20.0, float(x.get("case_age_days") or 0) / 45.0),
        reverse=True,
    )
    try:
        updated = recalculate_live_schedule(
            cl,
            trigger_case_id=payload.trigger_case_id,
            event_type=payload.event_type,
            actual_duration_mins=payload.actual_duration_mins,
            candidate_pool=pool,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    store.cause_lists[payload.courtroom_id] = updated
    store.persist_cause_list(payload.courtroom_id, updated)
    store.sync_public_display_board(payload.courtroom_id, updated)
    store.log_audit(
        user.user_id,
        user.role,
        f"LIVE_SLOT_{payload.event_type.upper()}",
        "cause_list",
        payload.courtroom_id,
        {"trigger_case_id": payload.trigger_case_id, "pulled_case_id": updated.get("pulled_case_id")},
    )
    return updated


@app.get("/api/display-board")
def api_display_board(courtroom_id: str = "cr001-bbsr-dj") -> dict[str, Any]:
    slots = store.public_display_boards.get(courtroom_id)
    if slots is None:
        raise HTTPException(status_code=404, detail="Courtroom board not found")
    return {"courtroom_id": courtroom_id, "slots": slots}


@app.get("/api/analytics/impact")
def api_analytics_impact(district_code: str | None = None) -> dict[str, Any]:
    return store.get_analytics_impact(district_code)


@app.get("/api/audit-logs")
def api_audit_logs(limit: int = Query(default=25, ge=1, le=100)) -> dict[str, Any]:
    items = list(reversed(store.audit_logs[-limit:]))
    return {"items": items, "total": len(store.audit_logs)}


# ═══════════════════════════════════════════════════════════════════════
# /api/v1/* ENDPOINTS (Frontend React Contract Alignment)
# ═══════════════════════════════════════════════════════════════════════

@app.get("/api/v1/cases/triage-queue")
def v1_triage_queue(
    district_code: str | None = None,
    priority_tier: str | None = None,
    unrepresented_only: bool = False,
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=25, ge=1, le=100),
) -> dict[str, Any]:
    res = api_list_cases(
        district_code=district_code,
        priority_tier=priority_tier,
        unrepresented_only=unrepresented_only,
        limit=limit,
        page=page,
    )
    return _envelope({
        "items": [_to_fe_case(c) for c in res["items"]],
        "total": res["total"],
        "page": res["page"],
        "limit": res["limit"],
    })


@app.get("/api/v1/cases/{case_id}")
def v1_get_case(case_id: str) -> dict[str, Any]:
    c = store.resolve_case(case_id)
    if not c:
        raise HTTPException(status_code=404, detail="Case not found")
    return _envelope(_to_fe_case(c))


@app.post("/api/v1/agent/suggest-next")
def v1_suggest_next(payload: SuggestNextPayload) -> dict[str, Any]:
    rec = api_nemotron_evaluate(payload)
    return _envelope({
        "recommendationId": f"rec_{uuid.uuid4().hex[:8]}",
        "recommendedCaseId": rec["recommended_case_id"],
        "cnrNumber": rec["cnr_number"],
        "mlRankBeforeAgent": rec["ml_rank_before_agent"],
        "emergencyFlags": rec["emergency_triggers"],
        "justification": rec["justification"],
        "modelUsed": rec["model_used"],
        "wasFallback": rec["was_fallback"],
        "latencyMs": rec["latency_ms"],
    })


@app.post("/api/v1/lawyers/match")
def v1_match_lawyers(payload: MatchLawyersPayload) -> dict[str, Any]:
    res = api_match_lawyers_get(payload.case_id, top_n=payload.top_n)
    formatted = [
        {
            "lawyerId": m["lawyer_id"],
            "fullName": m["full_name"],
            "barEnrollmentNo": m["bar_enrollment_no"],
            "specializations": [DOMAIN_TO_FRONTEND_CASE_TYPE.get(sp, "CRIMINAL_SESSIONS") for sp in m["specializations"]],
            "yearsExperience": m["years_experience"],
            "currentActiveCases": m["current_active_cases"],
            "maxCaseload": m["max_caseload"],
            "matchScore": m["match_score"],
            "specializationMatch": m["specialization_match"],
            "experienceMargin": m["experience_margin"],
        }
        for m in res["matches"]
    ]
    return _envelope(formatted)


@app.post("/api/v1/assignments", status_code=201)
def v1_create_assignment(
    payload: AssignmentPayload,
    user: AuthContext = Depends(get_current_user),
) -> dict[str, Any]:
    a = api_create_assignment(payload, user)
    return _envelope({
        "id": a["id"],
        "caseId": a["case_id"],
        "lawyerId": a["lawyer_id"],
        "assignedBy": a["assigned_by"],
        "matchScore": a["match_score"],
        "assignmentRationale": a["assignment_rationale"],
        "wasAiRecommended": a["was_ai_recommended"],
        "overrideReason": a["override_reason"],
        "status": a["status"],
        "daysToAssign": a["days_to_assign"],
        "assignedAt": a["assigned_at"],
        "completedAt": a["completed_at"],
    })


@app.get("/api/v1/courtrooms")
def v1_courtrooms(district_code: str | None = None) -> dict[str, Any]:
    rooms = [r for r in store.courtrooms if not district_code or r["district_code"] == district_code]
    return _envelope([
        {
            "id": r["id"],
            "courtCode": r["court_code"],
            "courtName": r["court_name"],
            "districtCode": r["district_code"],
            "sittingMode": r["sitting_mode"],
            "morningStartTime": r["morning_start_time"],
            "morningCapacityMins": r["morning_capacity_mins"],
            "afternoonStartTime": r["afternoon_start_time"],
            "afternoonCapacityMins": r["afternoon_capacity_mins"],
            "bufferPct": r["buffer_pct"],
        }
        for r in rooms
    ])


@app.post("/api/v1/schedule/generate", status_code=201)
def v1_schedule_generate(
    payload: ScheduleGeneratePayload,
    user: AuthContext = Depends(get_current_user),
) -> dict[str, Any]:
    sched = api_optimize_schedule(payload, user=user)
    m = sched["metrics"]
    return _envelope({
        "metrics": {
            "morningUtilizationPct": m["morning_utilization_pct"],
            "afternoonUtilizationPct": m["afternoon_utilization_pct"],
            "scheduledCount": m["scheduled_count"],
            "deferredOverflowCount": m["deferred_overflow_count"],
            "routineQuotaTargetPct": m.get("routine_quota_target_pct", 22.0),
            "routineQuotaAchievedPct": m.get("routine_quota_achieved_pct", 0.0),
            "morningShortRoutineCount": m.get("morning_short_routine_count", 0),
            "avgPriorityAgingBonus": m.get("avg_priority_aging_bonus", 0.0),
            "solverTimeMs": m["solver_time_ms"],
        },
        "slots": [_to_fe_slot(s) for s in sched["slots"]],
        "deferredCaseIds": sched["deferred_case_ids"],
    })


@app.patch("/api/v1/schedule/slots/{slot_id}/status")
def v1_update_slot_status(
    slot_id: str,
    payload: SlotStatusPayload,
    user: AuthContext = Depends(get_current_user),
) -> dict[str, Any]:
    target_room = None
    target_slot = None
    for rid, cl in store.cause_lists.items():
        for s in cl.get("slots", []):
            if str(s["id"]) == str(slot_id) or str(s["slot_id"]) == str(slot_id):
                target_room = rid
                target_slot = s
                break
        if target_slot:
            break

    if not target_room or not target_slot:
        raise HTTPException(status_code=404, detail="Slot not found")

    event = payload.live_status.upper()
    if event == "COMPLETED":
        event = "SETTLED_EARLY"
    elif event == "HEARING_NOW":
        event = "OVERRUN"

    updated = api_recalculate_schedule(
        RecalculatePayload(
            courtroom_id=target_room,
            trigger_case_id=str(target_slot["case_id"]),
            event_type=event,
            actual_duration_mins=payload.actual_duration_mins,
        ),
        user=user,
    )
    refreshed = next((s for s in updated["slots"] if str(s["id"]) == str(slot_id)), updated["slots"][0])
    return _envelope(_to_fe_slot(refreshed))


@app.get("/api/v1/public/display/{courtroom_id}")
def v1_public_display(courtroom_id: str) -> dict[str, Any]:
    slots = store.public_display_boards.get(courtroom_id)
    if slots is None:
        raise HTTPException(status_code=404, detail="Courtroom board not found")
    return _envelope([
        {
            "cnrNumber": s["cnr_number"],
            "courtName": s["court_name"],
            "positionOrder": s["position_order"],
            "session": s["session"],
            "liveStatus": s["live_status"],
            "estimatedStartTime": s["estimated_start_time"],
            "estimatedEndTime": s["estimated_end_time"],
            "callingWindow": s.get("calling_window"),
            "casesAhead": s["cases_ahead"],
        }
        for s in slots
    ])


@app.get("/api/v1/public/track/{cnr_number}")
def v1_public_track(cnr_number: str) -> dict[str, Any]:
    target = cnr_number.strip().upper()
    for rid, slots in store.public_display_boards.items():
        cl = store.cause_lists.get(rid, {})
        for s in slots:
            if s["cnr_number"].upper() == target:
                return _envelope({
                    "cnrNumber": s["cnr_number"],
                    "courtName": s["court_name"],
                    "positionOrder": s["position_order"],
                    "session": s["session"],
                    "liveStatus": s["live_status"],
                    "estimatedStartTime": s["estimated_start_time"],
                    "estimatedEndTime": s["estimated_end_time"],
                    "callingWindow": s.get("calling_window"),
                    "casesAhead": s["cases_ahead"],
                    "scheduleDate": cl.get("schedule_date", datetime.utcnow().strftime("%Y-%m-%d")),
                })
    raise HTTPException(status_code=404, detail="Case not listed on today's board.")


@app.get("/api/v1/analytics/impact")
def v1_analytics_impact(district_code: str | None = None) -> dict[str, Any]:
    imp = store.get_analytics_impact(district_code)
    b = imp["manual_fifo_baseline"]
    n = imp["nyayasetu_optimized"]
    return _envelope({
        "manualFifoBaseline": {
            "avgDaysToLegalAidScSt": b["avg_days_to_legal_aid_sc_st"],
            "avgDaysToLegalAidBpl": b["avg_days_to_legal_aid_bpl"],
            "avgDaysToLegalAidGeneral": b["avg_days_to_legal_aid_general"],
            "morningUtilizationPct": b["morning_utilization_pct"],
            "afternoonSpilloverPct": b["afternoon_spillover_pct"],
            "durationMaeMinutes": b["duration_mae_minutes"],
        },
        "nyayasetuOptimized": {
            "avgDaysToLegalAidScSt": n["avg_days_to_legal_aid_sc_st"],
            "avgDaysToLegalAidBpl": n["avg_days_to_legal_aid_bpl"],
            "avgDaysToLegalAidGeneral": n["avg_days_to_legal_aid_general"],
            "morningUtilizationPct": n["morning_utilization_pct"],
            "afternoonSpilloverPct": n["afternoon_spillover_pct"],
            "durationMaeMinutes": n["duration_mae_minutes"],
        },
    })


@app.post("/api/v1/notifications/preview")
def v1_notifications_preview(payload: NotificationPreviewPayload) -> dict[str, Any]:
    c = store.cases.get(payload.case_id)
    if not c:
        raise HTTPException(status_code=404, detail="Case not found")
    pos, window = _find_case_slot_info(payload.case_id)
    alert = generate_bilingual_alert(c, position=pos or 1, calling_window=window or "11:00 AM – 11:25 AM")
    return _envelope({
        "caseId": payload.case_id,
        "english": alert["english"],
        "odia": alert["odia"],
        "dispatchStatus": "PREVIEWED",
    })
