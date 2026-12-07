"""Deterministic invariant tests for NyayaSetu Odisha (CI & local verification)."""

from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

from src.app.main import app
from src.ml.predictor import days_to_ymd
from src.scheduler.cause_list_optimizer import optimize_daily_cause_list, recalculate_live_schedule
from src.scheduler.lawyer_matcher import match_lawyers_for_case

ROOT = Path(__file__).resolve().parents[1]


def test_days_to_ymd_formatting() -> None:
    res = days_to_ymd(400, low_days=365, high_days=430)
    assert res["years"] == 1
    assert res["months"] == 1
    assert res["days"] == 5
    assert "1 Year" in res["formatted_ymd"]
    assert "365–430 days (1y to 1y 2m 5d)" == res["range_formatted"]

    zero = days_to_ymd(0)
    assert zero["formatted_ymd"] == "0 Days"


def test_reference_configs_valid() -> None:
    nalsa = json.loads((ROOT / "data" / "reference" / "nalsa_eligibility.json").read_text(encoding="utf-8"))
    assert nalsa["income_ceiling_inr_odisha"] == 300000
    assert "SC" in nalsa["vulnerable_categories"]
    assert "CUSTODY" in nalsa["vulnerable_categories"]

    timings = json.loads((ROOT / "data" / "reference" / "court_timings.json").read_text(encoding="utf-8"))
    assert timings["default_buffer_pct"] == 0.15
    assert "STANDARD" in timings["sitting_modes"]
    assert "SUMMER_MORNING" in timings["sitting_modes"]


def test_cause_list_optimizer_respects_buffer_and_modes() -> None:
    sample_cases = [
        {
            "id": f"case-{i}",
            "case_id": f"case-{i}",
            "cnr_number": f"ODKH010000{i:02d}2026",
            "case_type": "BAIL" if i % 2 == 0 else "CRIMINAL_SESSIONS",
            "hearing_stage": "APPEARANCE" if i < 4 else "BAIL_HEARING",
            "urgency_score": 90.0 - i * 3.0,
            "priority_tier": "CRITICAL" if i < 3 else "HIGH",
            "estimated_hearing_mins": 10 if i < 4 else 25,
            "case_age_days": 120 + i * 10,
            "adjournment_count": i % 5,
            "is_in_detention": i < 3,
        }
        for i in range(14)
    ]

    for mode in ("STANDARD", "SUMMER_MORNING"):
        result = optimize_daily_cause_list(
            sample_cases,
            courtroom_id="cr001-bbsr-dj",
            district_code="KHORDHA_BBSR",
            schedule_date="2026-12-08",
            sitting_mode=mode,
            buffer_pct=0.15,
        )
        metrics = result["metrics"]
        assert metrics["morning_utilization_pct"] <= 85.5
        assert metrics["afternoon_utilization_pct"] <= 85.5
        assert len(result["slots"]) > 0

        morning_slots = [s for s in result["slots"] if s["session"] == "MORNING"]
        # Short procedural items (<=12m) must precede longer items in the morning session
        seen_long = False
        for slot in morning_slots:
            if slot["predicted_duration_mins"] > 12:
                seen_long = True
            else:
                assert not seen_long, "Short procedural slot scheduled after >12m hearing"

    recalc = recalculate_live_schedule(
        result,
        trigger_case_id=result["slots"][0]["case_id"],
        event_type="SETTLED_EARLY",
        actual_duration_mins=5,
    )
    assert recalc["slots"][0]["live_status"] == "COMPLETED"


def test_lawyer_matcher_enforces_district_cap_and_seniority() -> None:
    complex_case = {
        "id": "case-complex",
        "district_code": "KHORDHA_BBSR",
        "case_type": "CRIMINAL_SESSIONS",
        "case_domain": "CRIMINAL",
        "text_complexity_score": 0.78,
    }
    lawyers = [
        {
            "id": "lw-wrong-dist",
            "bar_enrollment_no": "OD/CTC/001",
            "full_name": "Wrong District Adv",
            "district_code": "CUTTACK",
            "specializations": ["CRIMINAL"],
            "years_experience": 10,
            "current_active_cases": 2,
            "max_caseload": 15,
            "availability_status": "AVAILABLE",
        },
        {
            "id": "lw-at-cap",
            "bar_enrollment_no": "OD/BBSR/002",
            "full_name": "Full Cap Adv",
            "district_code": "KHORDHA_BBSR",
            "specializations": ["CRIMINAL"],
            "years_experience": 9,
            "current_active_cases": 15,
            "max_caseload": 15,
            "availability_status": "AVAILABLE",
        },
        {
            "id": "lw-junior",
            "bar_enrollment_no": "OD/BBSR/003",
            "full_name": "Junior Adv",
            "district_code": "KHORDHA_BBSR",
            "specializations": ["CRIMINAL"],
            "years_experience": 3,
            "current_active_cases": 1,
            "max_caseload": 15,
            "availability_status": "AVAILABLE",
        },
        {
            "id": "lw-valid",
            "bar_enrollment_no": "OD/BBSR/004",
            "full_name": "Senior Eligible Adv",
            "district_code": "KHORDHA_BBSR",
            "specializations": ["CRIMINAL", "BAIL"],
            "years_experience": 8,
            "current_active_cases": 4,
            "max_caseload": 15,
            "availability_status": "AVAILABLE",
        },
    ]

    matches = match_lawyers_for_case(complex_case, lawyers, top_n=3)
    assert [m["lawyer_id"] for m in matches] == ["lw-valid"]


def test_fastapi_health_and_zero_pii_public_display() -> None:
    client = TestClient(app)

    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    rooms = client.get("/api/v1/courtrooms")
    assert rooms.status_code == 200
    assert rooms.json()["success"] is True

    display = client.get("/api/display-board?courtroom_id=cr001-bbsr-dj")
    assert display.status_code == 200
    for slot in display.json().get("slots", []):
        assert "sc_st" not in slot
        assert "bpl" not in slot
        assert "annual_income_inr" not in slot
        assert "is_in_detention" not in slot
        assert "days_in_detention" not in slot
