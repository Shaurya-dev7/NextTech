"""End-to-end FastAPI TestClient verification script for NyayaSetu Odisha."""

from __future__ import annotations

import json
from fastapi.testclient import TestClient

from src.app.main import app


def main() -> None:
    client = TestClient(app)

    # 1. Health
    r_health = client.get("/api/health")
    assert r_health.status_code == 200, r_health.text
    health = r_health.json()
    print("\n1) GET /api/health ->", json.dumps(health, indent=2))
    assert health["models_ready"] is True

    # 2. List Cases & Single Case Detail
    r_cases = client.get("/api/cases?district_code=KHORDHA_BBSR&unrepresented_only=true&limit=3")
    assert r_cases.status_code == 200, r_cases.text
    cases_data = r_cases.json()
    assert len(cases_data["items"]) > 0
    first_case_id = cases_data["items"][0]["id"]
    print(f"\n2) GET /api/cases -> total={cases_data['total']}, first_id={first_case_id}")

    r_case = client.get(f"/api/cases/{first_case_id}")
    assert r_case.status_code == 200, r_case.text
    case_detail = r_case.json()
    print(
        f"   GET /api/cases/{first_case_id} -> lifespan={case_detail['estimated_lifespan']['formatted_ymd']}, "
        f"hearing={case_detail['estimated_hearing_mins']}m, urgency={case_detail['urgency_score']}"
    )
    assert "english" in case_detail["bilingual_alert"] and "odia" in case_detail["bilingual_alert"]

    # 3. Live InLegalBERT + XGBoost Predict
    r_pred = client.post(
        "/api/predict",
        json={
            "cnr_number": "ODKH010099992026",
            "district_code": "KHORDHA_BBSR",
            "canonical_case_type": "BAIL_APPLICATION",
            "case_domain": "BAIL",
            "canonical_purpose": "BAIL",
            "case_summary_text": "Undertrial SC prisoner in Jharpada Jail for 86 days under BNS 303(2); sole caregiver of minor child with asthma medical distress.",
            "days_in_detention": 86,
            "is_in_detention": 1,
            "has_lawyer": 0,
            "days_unrepresented": 86,
            "sc_st": "SC",
            "bpl": 1,
            "adjournment_count": 4,
        },
    )
    assert r_pred.status_code == 200, r_pred.text
    print("\n3) POST /api/predict ->", json.dumps(r_pred.json(), indent=2))

    # 4. Nemotron Top-15 Triage Evaluation
    r_agent = client.post("/api/triage/nemotron-evaluate", json={"district_code": "KHORDHA_BBSR", "top_k": 15})
    assert r_agent.status_code == 200, r_agent.text
    print("\n4) POST /api/triage/nemotron-evaluate ->", json.dumps(r_agent.json(), indent=2))

    # 5. OR-Tools Lawyer Match + Assignment
    r_match = client.get(f"/api/lawyers/match/{first_case_id}")
    assert r_match.status_code == 200, r_match.text
    match_data = r_match.json()
    print("\n5) GET /api/lawyers/match/{id} ->", json.dumps(match_data, indent=2))
    assert len(match_data["matches"]) > 0

    top_lawyer_id = match_data["matches"][0]["lawyer_id"]
    r_assign = client.post(
        "/api/assignments",
        headers={"X-Demo-Role": "dlsa_officer"},
        json={"case_id": first_case_id, "lawyer_id": top_lawyer_id},
    )
    assert r_assign.status_code == 200, r_assign.text
    print("   POST /api/assignments ->", json.dumps(r_assign.json(), indent=2))

    # 6. OR-Tools Scheduler Optimize + Live Recalculate
    r_opt = client.post(
        "/api/scheduler/optimize",
        json={"courtroom_id": "cr001-bbsr-dj", "sitting_mode": "SUMMER_MORNING", "buffer_pct": 0.15},
    )
    assert r_opt.status_code == 200, r_opt.text
    opt_data = r_opt.json()
    print("\n6) POST /api/scheduler/optimize (SUMMER_MORNING) metrics ->", json.dumps(opt_data["metrics"], indent=2))
    assert len(opt_data["slots"]) >= 2

    trigger_cid = opt_data["slots"][0]["case_id"]
    r_recalc = client.post(
        "/api/scheduler/recalculate",
        json={"courtroom_id": "cr001-bbsr-dj", "trigger_case_id": trigger_cid, "event_type": "SETTLED_EARLY", "actual_duration_mins": 6},
    )
    assert r_recalc.status_code == 200, r_recalc.text
    recalc_data = r_recalc.json()
    print("   POST /api/scheduler/recalculate (SETTLED_EARLY) metrics ->", json.dumps(recalc_data["metrics"], indent=2))

    # 7. Public Display Board (Privacy check: no sc_st/bpl/detention PII)
    r_disp = client.get("/api/display-board?courtroom_id=cr001-bbsr-dj")
    assert r_disp.status_code == 200, r_disp.text
    disp_data = r_disp.json()
    print(f"\n7) GET /api/display-board -> {len(disp_data['slots'])} slots; sample[0]={json.dumps(disp_data['slots'][0])}")
    for s in disp_data["slots"]:
        assert "sc_st" not in s and "bpl" not in s and "is_in_detention" not in s

    # 8. Analytics Impact
    r_ana = client.get("/api/analytics/impact?district_code=KHORDHA_BBSR")
    assert r_ana.status_code == 200, r_ana.text
    print("\n8) GET /api/analytics/impact ->", json.dumps(r_ana.json(), indent=2))

    # 9. Verify /api/v1/* Frontend Contract Routes
    assert client.get("/api/v1/cases/triage-queue?district_code=KHORDHA_BBSR").status_code == 200
    assert client.get("/api/v1/courtrooms?district_code=KHORDHA_BBSR").status_code == 200
    assert client.get("/api/v1/public/display/cr001-bbsr-dj").status_code == 200
    assert client.get("/api/v1/analytics/impact?district_code=KHORDHA_BBSR").status_code == 200
    print("\n9) Verified all /api/v1/* React frontend contract endpoints return 200 OK!")


if __name__ == "__main__":
    main()
