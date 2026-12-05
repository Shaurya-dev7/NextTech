"""Verify live Supabase Postgres persistence + FastAPI /api/health & POST /api/assignments."""

from __future__ import annotations

import json
import os
import sys

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from supabase import create_client

from src.app.main import app, store
from src.app.state_store import _is_usable_secret
from src.app.supabase_mapper import to_db_uuid

load_dotenv()


def verify_supabase_integration() -> None:
    url = os.getenv("SUPABASE_URL", "").strip()
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not url or not _is_usable_secret(key):
        raise RuntimeError("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not configured cleanly in .env.")

    client = TestClient(app)

    # 1. Health Check
    r_health = client.get("/api/health")
    assert r_health.status_code == 200, r_health.text
    health = r_health.json()
    print("1) GET /api/health ->", json.dumps(health, indent=2))
    assert health["state_store_mode"] == "supabase", f"Expected supabase, got {health['state_store_mode']}"
    assert health["nemotron_mode"] == "nvidia_nim", f"Expected nvidia_nim, got {health['nemotron_mode']}"

    # 2. Pick top unrepresented case & best matching lawyer
    r_cases = client.get("/api/cases?district_code=KHORDHA_BBSR&unrepresented_only=true&limit=1")
    assert r_cases.status_code == 200, r_cases.text
    items = r_cases.json()["items"]
    assert items, "No unrepresented KHORDHA_BBSR cases found in Supabase."
    case_item = items[0]
    case_id = case_item["id"]
    case_db_id = case_item.get("db_id") or to_db_uuid("case", case_item["cnr_number"])

    r_match = client.get(f"/api/lawyers/match/{case_id}")
    assert r_match.status_code == 200, r_match.text
    matches = r_match.json()["matches"]
    assert matches, f"No matching lawyers found for {case_id}."
    lawyer_id = matches[0]["lawyer_id"]

    # 3. Execute POST /api/assignments
    r_assign = client.post(
        "/api/assignments",
        headers={"X-Demo-Role": "dlsa_officer"},
        json={"case_id": case_id, "lawyer_id": lawyer_id},
    )
    assert r_assign.status_code == 200, r_assign.text
    asgn = r_assign.json()
    print("2) POST /api/assignments ->", json.dumps(asgn, indent=2))

    # 4. Query Supabase Postgres directly to verify persistence
    sb = create_client(url, key)
    db_asgn = (
        sb.table("assignments")
        .select("id,case_id,lawyer_id,status,match_score")
        .eq("case_id", case_db_id)
        .eq("status", "ACTIVE")
        .execute()
    )
    db_case = (
        sb.table("cases")
        .select("id,cnr_number,has_lawyer,status,version")
        .eq("id", case_db_id)
        .execute()
    )
    assert db_asgn.data, f"Assignment not persisted in Postgres for case_id={case_db_id}"
    assert db_case.data and db_case.data[0]["has_lawyer"] is True and db_case.data[0]["status"] == "ASSIGNED", (
        f"Case state not updated in Postgres: {db_case.data}"
    )
    print("3) Supabase Postgres verification -> assignment:", db_asgn.data[0])
    print("   Supabase Postgres verification -> updated case:", db_case.data[0])
    print("VERDICT: PASS — FastAPI + Supabase Postgres persistence verified.")


if __name__ == "__main__":
    try:
        verify_supabase_integration()
    except Exception as exc:
        print(f"VERDICT: FAIL — {exc}", file=sys.stderr)
        sys.exit(1)
