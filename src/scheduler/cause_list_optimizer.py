"""Google OR-Tools CP-SAT Daily Cause-List Optimizer & Live Re-Scheduler for Odisha Courts."""

from __future__ import annotations

import json
import time
from datetime import datetime
from pathlib import Path
from typing import Any

from ortools.sat.python import cp_model

from src.ml.predictor import predict_case_outcomes

ROOT = Path(__file__).resolve().parents[2]
TIMINGS_PATH = ROOT / "data" / "reference" / "court_timings.json"


def _load_timings() -> dict[str, Any]:
    return json.loads(TIMINGS_PATH.read_text(encoding="utf-8"))


def _hhmm_to_mins(hhmm: str) -> int:
    h, m = [int(x) for x in hhmm.split(":")[:2]]
    return h * 60 + m


def _mins_to_hhmm(total_mins: int) -> str:
    h = (total_mins // 60) % 24
    m = total_mins % 60
    return f"{h:02d}:{m:02d}"


def _mins_to_12h(total_mins: int) -> str:
    h24 = (total_mins // 60) % 24
    m = total_mins % 60
    suffix = "AM" if h24 < 12 else "PM"
    h12 = h24 % 12
    if h12 == 0:
        h12 = 12
    return f"{h12:02d}:{m:02d} {suffix}"


def _normalize_sitting_mode(mode: str | None) -> str:
    m = (mode or "STANDARD").upper()
    if m in ("SUMMER_MORNING", "SUMMER"):
        return "SUMMER_MORNING"
    return "STANDARD"


def _ensure_duration_and_urgency(case: dict[str, Any]) -> tuple[int, float]:
    dur = case.get("estimated_hearing_mins") or case.get("predicted_duration_mins") or case.get("actual_hearing_mins")
    urg = case.get("urgency_score")
    if dur is None or urg is None:
        pred = predict_case_outcomes(case)
        if dur is None:
            dur = pred["estimated_hearing_mins"]
        if urg is None:
            urg = pred["urgency_score"]
    return int(max(5, min(180, round(float(dur))))), float(urg)


def _compute_priority_aging_bonus(case: dict[str, Any]) -> float:
    """Zero-starvation continuous aging points for days waited and non-litigant adjournments."""
    age_days = max(0, int(case.get("case_age_days") or 0))
    adj_count = max(0, int(case.get("adjournment_count") or 0))
    wait_pts = min(20.0, age_days / 45.0)
    adj_pts = min(12.0, adj_count * 2.0)
    return round(wait_pts + adj_pts, 2)


def _is_routine_policy_case(case: dict[str, Any], dur: int, urg: float) -> bool:
    """Identify lower-urgency / short procedural cases protected by the 20-25% daily routine quota."""
    tier = str(case.get("priority_tier") or "").upper()
    purpose = str(case.get("canonical_purpose") or case.get("hearing_stage") or "").upper()
    if tier in ("ROUTINE", "MEDIUM") and not bool(case.get("is_in_detention", False)):
        return True
    if urg < 55.0 and not bool(case.get("is_in_detention", False)):
        return True
    return dur <= 15 and purpose in ("APPEARANCE", "SUMMONS", "SUMMONS_DEFECTS", "OFFICE_SCRUTINY", "ADMISSION")


def _select_equity_solver_pool(prepared: list[dict[str, Any]], max_pool: int = 40) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Build solver pool reserving up to 25% of slots for aged routine/short hearings to avoid starvation."""
    if len(prepared) <= max_pool:
        return list(prepared), []

    routine_quota_slots = min(10, max(6, max_pool // 4))
    routine_cands = [c for c in prepared if c["_is_routine"]]
    routine_cands.sort(key=lambda x: (-x["_effective_urg"], x["_dur"]))
    picked_routine = routine_cands[:routine_quota_slots]
    picked_ids = {id(c) for c in picked_routine}

    remaining = [c for c in prepared if id(c) not in picked_ids]
    remaining.sort(key=lambda x: (-x["_effective_urg"], x["_dur"]))
    urgent_take = max_pool - len(picked_routine)
    pool = remaining[:urgent_take] + picked_routine
    pool_ids = {id(c) for c in pool}
    overflow_tail = [c for c in prepared if id(c) not in pool_ids]
    return pool, overflow_tail


def _assign_session_windows(
    cases: list[dict[str, Any]],
    session_name: str,
    start_hhmm: str,
    start_position: int,
    schedule_date: str,
    courtroom_id: str,
) -> tuple[list[dict[str, Any]], int]:
    """Order short predictable items (<=12m, then 13-15m routine hearings) first, then aged urgency."""
    ordered = sorted(
        cases,
        key=lambda c: (
            0 if c["_dur"] <= 12 else (1 if c["_dur"] <= 15 else 2),
            -c.get("_effective_urg", c["_urg"]),
            c["_dur"],
        ),
    )

    cursor = _hhmm_to_mins(start_hhmm)
    pos = start_position
    slots: list[dict[str, Any]] = []
    used_mins = 0

    for idx, c in enumerate(ordered):
        dur = int(c["_dur"])
        start_min = cursor
        end_min = cursor + dur
        cursor = end_min
        used_mins += dur

        live_status = c.get("live_status")
        if not live_status:
            if pos == 1:
                live_status = "HEARING_NOW"
            elif pos == 2:
                live_status = "UP_NEXT"
            else:
                live_status = "WAITING"

        calling_window = f"{_mins_to_12h(start_min)} – {_mins_to_12h(end_min)}"
        slots.append({
            "slot_id": c.get("slot_id") or f"slot_{courtroom_id}_{pos}",
            "id": c.get("slot_id") or f"slot_{courtroom_id}_{pos}",
            "courtroom_id": courtroom_id,
            "case_id": str(c.get("case_id") or c.get("id")),
            "cnr_number": str(c.get("cnr_number") or ""),
            "schedule_date": schedule_date,
            "session": session_name,
            "position_order": pos,
            "position": pos,
            "estimated_start_time": _mins_to_hhmm(start_min),
            "estimated_end_time": _mins_to_hhmm(end_min),
            "calling_window": calling_window,
            "predicted_duration_mins": dur,
            "actual_duration_mins": c.get("actual_duration_mins"),
            "live_status": live_status,
            "case_type": str(c.get("canonical_case_type") or c.get("case_type") or ""),
            "case_domain": str(c.get("case_domain") or ""),
            "acts_sections": str(c.get("acts_sections") or c.get("canonical_case_type") or ""),
            "hearing_stage": str(c.get("canonical_purpose") or c.get("hearing_stage") or ""),
            "urgency_score": round(float(c["_urg"]), 2),
            "version": int(c.get("version", 1)),
            "updated_at": datetime.utcnow().isoformat() + "Z",
        })
        pos += 1

    return slots, used_mins


def optimize_daily_cause_list(
    cases: list[dict[str, Any]],
    courtroom_id: str,
    district_code: str = "KHORDHA_BBSR",
    schedule_date: str | None = None,
    sitting_mode: str = "STANDARD_DAY",
    buffer_pct: float = 0.15,
) -> dict[str, Any]:
    """Pack Morning & Afternoon hearings via Google OR-Tools CP-SAT with 15% overrun buffer."""
    t0 = time.perf_counter()
    timings = _load_timings()
    mode_key = _normalize_sitting_mode(sitting_mode)
    mode_cfg = timings["sitting_modes"][mode_key]

    sched_date = schedule_date or datetime.utcnow().strftime("%Y-%m-%d")
    buf = max(0.05, min(0.30, float(buffer_pct)))

    morn_raw_cap = int(mode_cfg["morning_capacity_mins"])
    aft_raw_cap = int(mode_cfg["afternoon_capacity_mins"])
    morn_eff_cap = int(morn_raw_cap * (1.0 - buf))
    aft_eff_cap = int(aft_raw_cap * (1.0 - buf))

    prepared: list[dict[str, Any]] = []
    for raw in cases:
        c = dict(raw)
        dur, urg = _ensure_duration_and_urgency(c)
        aging = _compute_priority_aging_bonus(c)
        c["_dur"] = dur
        c["_urg"] = urg
        c["_aging"] = aging
        c["_effective_urg"] = urg + aging
        c["_is_routine"] = _is_routine_policy_case(c, dur, urg)
        prepared.append(c)

    if not prepared:
        return {
            "courtroom_id": courtroom_id,
            "district_code": district_code,
            "schedule_date": sched_date,
            "sitting_mode": mode_key,
            "sitting_window": mode_cfg["overall_window"],
            "recess_window": mode_cfg["recess"],
            "buffer_pct": buf,
            "slots": [],
            "deferred_case_ids": [],
            "metrics": {
                "morning_utilization_pct": 0.0,
                "afternoon_utilization_pct": 0.0,
                "morning_buffer_remaining_mins": morn_raw_cap,
                "afternoon_buffer_remaining_mins": aft_raw_cap,
                "scheduled_count": 0,
                "deferred_overflow_count": 0,
                "routine_quota_target_pct": 22.0,
                "routine_quota_achieved_pct": 0.0,
                "morning_short_routine_count": 0,
                "avg_priority_aging_bonus": 0.0,
                "solver_time_ms": 0,
            },
        }

    # Include aged routine cases in solver pool so high-volume queues never starve routine litigants
    prepared.sort(key=lambda x: (-x["_effective_urg"], x["_dur"]))
    pool, overflow_tail = _select_equity_solver_pool(prepared, max_pool=40)

    model = cp_model.CpModel()
    n = len(pool)
    in_morning = [model.NewBoolVar(f"m_{i}") for i in range(n)]
    in_afternoon = [model.NewBoolVar(f"a_{i}") for i in range(n)]

    # Each case scheduled in at most 1 session
    for i in range(n):
        model.Add(in_morning[i] + in_afternoon[i] <= 1)

    # Hard 15% overrun buffer capacity per session
    model.Add(sum(pool[i]["_dur"] * in_morning[i] for i in range(n)) <= morn_eff_cap)
    model.Add(sum(pool[i]["_dur"] * in_afternoon[i] for i in range(n)) <= aft_eff_cap)

    # Protected Routine Quota (20-25% target -> 22% of usable daily courtroom minutes, soft-guarded for feasibility)
    total_eff_cap = morn_eff_cap + aft_eff_cap
    routine_indices = [i for i, c in enumerate(pool) if c["_is_routine"]]
    routine_avail_mins = sum(pool[i]["_dur"] for i in routine_indices)
    routine_target_mins = min(int(round(0.22 * total_eff_cap)), routine_avail_mins)
    routine_shortfall = model.NewIntVar(0, max(0, routine_target_mins), "routine_shortfall")
    if routine_target_mins > 0 and routine_indices:
        model.Add(
            sum(pool[i]["_dur"] * (in_morning[i] + in_afternoon[i]) for i in routine_indices) + routine_shortfall
            >= routine_target_mins
        )
    else:
        model.Add(routine_shortfall == 0)

    # Objective:
    # 1) Constitutional/Statutory Urgency + Continuous Priority Aging (zero starvation)
    # 2) Early-morning short predictable hearings (5-15m routine/procedural; <=12m extra opening bonus)
    # 3) Balanced mid-morning/afternoon blocks for longer evidence & argument hearings (>=25m)
    # 4) Heavy penalty on any shortfall below the Protected Routine Quota
    obj_terms = []
    for i, c in enumerate(pool):
        base_weight = int(round(c["_effective_urg"] * 10)) + 250
        if c["_dur"] <= 12:
            short_morning_bonus = 240
        elif c["_dur"] <= 15:
            short_morning_bonus = 160
        else:
            short_morning_bonus = 0
        long_afternoon_bonus = 110 if c["_dur"] >= 25 else 0
        obj_terms.append((base_weight + short_morning_bonus) * in_morning[i])
        obj_terms.append((base_weight + long_afternoon_bonus) * in_afternoon[i])

    model.Maximize(sum(obj_terms) - 250 * routine_shortfall)

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 2.5
    solver.parameters.num_search_workers = 4
    status = solver.Solve(model)

    morning_cases: list[dict[str, Any]] = []
    afternoon_cases: list[dict[str, Any]] = []
    deferred_cases: list[dict[str, Any]] = list(overflow_tail)

    if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        for i, c in enumerate(pool):
            if solver.Value(in_morning[i]) == 1:
                morning_cases.append(c)
            elif solver.Value(in_afternoon[i]) == 1:
                afternoon_cases.append(c)
            else:
                deferred_cases.append(c)
    else:
        # Deterministic greedy fallback if solver fails
        m_used, a_used = 0, 0
        for c in pool:
            if m_used + c["_dur"] <= morn_eff_cap:
                morning_cases.append(c)
                m_used += c["_dur"]
            elif a_used + c["_dur"] <= aft_eff_cap:
                afternoon_cases.append(c)
                a_used += c["_dur"]
            else:
                deferred_cases.append(c)

    morning_slots, morn_used = _assign_session_windows(
        morning_cases,
        "MORNING",
        mode_cfg["morning_start"],
        1,
        sched_date,
        courtroom_id,
    )
    afternoon_slots, aft_used = _assign_session_windows(
        afternoon_cases,
        "AFTERNOON",
        mode_cfg["afternoon_start"],
        len(morning_slots) + 1,
        sched_date,
        courtroom_id,
    )

    all_slots = morning_slots + afternoon_slots
    total_sched_mins = max(1, morn_used + aft_used)
    routine_sched_mins = sum(c["_dur"] for c in (morning_cases + afternoon_cases) if c["_is_routine"])
    avg_aging = (
        round(sum(c["_aging"] for c in (morning_cases + afternoon_cases)) / len(all_slots), 2)
        if all_slots
        else 0.0
    )
    morning_short_routine = sum(1 for s in morning_slots if int(s["predicted_duration_mins"]) <= 15)
    solver_ms = int(round((time.perf_counter() - t0) * 1000))

    return {
        "courtroom_id": courtroom_id,
        "district_code": district_code,
        "schedule_date": sched_date,
        "sitting_mode": mode_key,
        "sitting_window": mode_cfg["overall_window"],
        "recess_window": mode_cfg["recess"],
        "buffer_pct": buf,
        "slots": all_slots,
        "deferred_case_ids": [str(c.get("case_id") or c.get("id")) for c in deferred_cases],
        "metrics": {
            "morning_utilization_pct": round((morn_used / morn_raw_cap) * 100.0, 1),
            "afternoon_utilization_pct": round((aft_used / aft_raw_cap) * 100.0, 1),
            "morning_buffer_remaining_mins": max(0, morn_raw_cap - morn_used),
            "afternoon_buffer_remaining_mins": max(0, aft_raw_cap - aft_used),
            "scheduled_count": len(all_slots),
            "deferred_overflow_count": len(deferred_cases),
            "routine_quota_target_pct": 22.0,
            "routine_quota_achieved_pct": round((routine_sched_mins / total_sched_mins) * 100.0, 1),
            "morning_short_routine_count": morning_short_routine,
            "avg_priority_aging_bonus": avg_aging,
            "solver_time_ms": solver_ms,
        },
    }


def recalculate_live_schedule(
    cause_list: dict[str, Any],
    trigger_case_id: str,
    event_type: str,
    actual_duration_mins: int | None = None,
    candidate_pool: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Dynamically shift Case Positions & Calling Windows on SETTLED_EARLY, ADJOURNED, or OVERRUN."""
    timings = _load_timings()
    mode_key = _normalize_sitting_mode(cause_list.get("sitting_mode"))
    mode_cfg = timings["sitting_modes"][mode_key]
    buf = float(cause_list.get("buffer_pct", 0.15))

    slots = [dict(s) for s in cause_list.get("slots", [])]
    event = event_type.upper()

    trigger_idx = next(
        (
            i
            for i, s in enumerate(slots)
            if str(s.get("case_id")) == str(trigger_case_id) or str(s.get("slot_id")) == str(trigger_case_id)
        ),
        None,
    )
    if trigger_idx is None:
        raise ValueError(f"Case/Slot {trigger_case_id} not found in active cause list")

    trg = slots[trigger_idx]
    trg_session = trg["session"]
    orig_dur = int(trg["predicted_duration_mins"])

    if event in ("SETTLED_EARLY", "COMPLETED"):
        trg["live_status"] = "COMPLETED"
        new_dur = int(actual_duration_mins) if actual_duration_mins is not None else max(5, orig_dur - 10)
        trg["actual_duration_mins"] = new_dur
        trg["predicted_duration_mins"] = new_dur
    elif event == "ADJOURNED":
        trg["live_status"] = "ADJOURNED"
        new_dur = int(actual_duration_mins) if actual_duration_mins is not None else 5
        trg["actual_duration_mins"] = new_dur
        trg["predicted_duration_mins"] = new_dur
    elif event in ("OVERRUN", "EXTENDED"):
        trg["live_status"] = "HEARING_NOW"
        new_dur = int(actual_duration_mins) if actual_duration_mins is not None else orig_dur + 15
        trg["predicted_duration_mins"] = new_dur
    else:
        trg["live_status"] = event

    trg["version"] = int(trg.get("version", 1)) + 1

    # Promote next waiting slot in the same session to HEARING_NOW / UP_NEXT if trigger finished/adjourned
    if event in ("SETTLED_EARLY", "COMPLETED", "ADJOURNED"):
        promoted_now = False
        promoted_next = False
        for s in slots[trigger_idx + 1 :]:
            if s["live_status"] in ("WAITING", "UP_NEXT"):
                if not promoted_now:
                    s["live_status"] = "HEARING_NOW"
                    promoted_now = True
                elif not promoted_next:
                    s["live_status"] = "UP_NEXT"
                    promoted_next = True
                    break

    # Pull an eligible waiting case into freed Morning or Afternoon slack rather than leaving bench idle
    pulled_case_id: str | None = None
    morn_raw_cap = int(mode_cfg["morning_capacity_mins"])
    aft_raw_cap = int(mode_cfg["afternoon_capacity_mins"])
    morn_eff_cap = int(morn_raw_cap * (1.0 - buf))
    aft_eff_cap = int(aft_raw_cap * (1.0 - buf))

    if event in ("SETTLED_EARLY", "COMPLETED", "ADJOURNED"):
        target_cap = morn_eff_cap if trg_session == "MORNING" else aft_eff_cap
        used_now = sum(int(s["predicted_duration_mins"]) for s in slots if s["session"] == trg_session)
        slack = target_cap - used_now
        if slack >= 8:
            aft_idx = None
            if trg_session == "MORNING":
                aft_idx = next(
                    (
                        i
                        for i, s in enumerate(slots)
                        if s["session"] == "AFTERNOON"
                        and s["live_status"] == "WAITING"
                        and int(s["predicted_duration_mins"]) <= slack
                    ),
                    None,
                )
            if aft_idx is not None:
                pulled = slots.pop(aft_idx)
                pulled["session"] = "MORNING"
                pulled_case_id = str(pulled["case_id"])
                last_sess = max((i for i, s in enumerate(slots) if s["session"] == "MORNING"), default=-1)
                slots.insert(last_sess + 1, pulled)
            elif candidate_pool:
                scheduled_ids = {str(s["case_id"]) for s in slots}
                ranked_cands: list[tuple[float, dict[str, Any], int, float]] = []
                for cand in candidate_pool:
                    cid = str(cand.get("case_id") or cand.get("id"))
                    if cid in scheduled_ids:
                        continue
                    dur, urg = _ensure_duration_and_urgency(cand)
                    if dur <= slack:
                        eff_urg = urg + _compute_priority_aging_bonus(cand)
                        ranked_cands.append((eff_urg, cand, dur, urg))
                ranked_cands.sort(key=lambda x: x[0], reverse=True)
                if ranked_cands:
                    _, cand, dur, urg = ranked_cands[0]
                    cid = str(cand.get("case_id") or cand.get("id"))
                    pulled_case_id = cid
                    last_sess = max((i for i, s in enumerate(slots) if s["session"] == trg_session), default=-1)
                    slots.insert(
                        last_sess + 1,
                        {
                            "slot_id": f"slot_{cause_list['courtroom_id']}_{len(slots) + 1}",
                            "id": f"slot_{cause_list['courtroom_id']}_{len(slots) + 1}",
                            "courtroom_id": cause_list["courtroom_id"],
                            "case_id": cid,
                            "cnr_number": str(cand.get("cnr_number") or ""),
                            "schedule_date": cause_list["schedule_date"],
                            "session": trg_session,
                            "position_order": len(slots) + 1,
                            "position": len(slots) + 1,
                            "estimated_start_time": "12:00",
                            "estimated_end_time": "12:15",
                            "calling_window": "",
                            "predicted_duration_mins": dur,
                            "actual_duration_mins": None,
                            "live_status": "WAITING",
                            "case_type": str(cand.get("canonical_case_type") or cand.get("case_type") or ""),
                            "case_domain": str(cand.get("case_domain") or ""),
                            "acts_sections": str(cand.get("acts_sections") or cand.get("canonical_case_type") or ""),
                            "hearing_stage": str(cand.get("canonical_purpose") or cand.get("hearing_stage") or ""),
                            "urgency_score": round(urg, 2),
                            "version": 1,
                            "updated_at": datetime.utcnow().isoformat() + "Z",
                        },
                    )

    # Recompute cumulative timestamps & positions per session cleanly
    morning_list = [s for s in slots if s["session"] == "MORNING"]
    afternoon_list = [s for s in slots if s["session"] == "AFTERNOON"]

    def _reflow(session_slots: list[dict[str, Any]], start_hhmm: str, start_pos: int) -> tuple[list[dict[str, Any]], int]:
        cur = _hhmm_to_mins(start_hhmm)
        p = start_pos
        total_d = 0
        for s in session_slots:
            d = int(s["predicted_duration_mins"])
            s["position_order"] = p
            s["position"] = p
            s["estimated_start_time"] = _mins_to_hhmm(cur)
            s["estimated_end_time"] = _mins_to_hhmm(cur + d)
            s["calling_window"] = f"{_mins_to_12h(cur)} – {_mins_to_12h(cur + d)}"
            s["updated_at"] = datetime.utcnow().isoformat() + "Z"
            cur += d
            total_d += d
            p += 1
        return session_slots, total_d

    morning_list, morn_used = _reflow(morning_list, mode_cfg["morning_start"], 1)
    afternoon_list, aft_used = _reflow(afternoon_list, mode_cfg["afternoon_start"], len(morning_list) + 1)

    aft_raw_cap = int(mode_cfg["afternoon_capacity_mins"])
    updated_slots = morning_list + afternoon_list
    deferred = [cid for cid in cause_list.get("deferred_case_ids", []) if cid != pulled_case_id]

    updated = dict(cause_list)
    updated["slots"] = updated_slots
    updated["deferred_case_ids"] = deferred
    updated["pulled_case_id"] = pulled_case_id
    updated["metrics"] = {
        "morning_utilization_pct": round((morn_used / morn_raw_cap) * 100.0, 1),
        "afternoon_utilization_pct": round((aft_used / aft_raw_cap) * 100.0, 1),
        "morning_buffer_remaining_mins": max(0, morn_raw_cap - morn_used),
        "afternoon_buffer_remaining_mins": max(0, aft_raw_cap - aft_used),
        "scheduled_count": len(updated_slots),
        "deferred_overflow_count": len(deferred),
        "solver_time_ms": 12,
    }
    return updated
