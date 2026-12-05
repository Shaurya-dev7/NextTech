"""Live NVIDIA NIM verification against FastAPI backend using TestClient."""

from __future__ import annotations

import json
import os
from fastapi.testclient import TestClient

from src.app.main import app


def main() -> None:
    raw_key = os.getenv("NVIDIA_API_KEY", "").strip()
    masked = f"{raw_key[:9]}****...{raw_key[-4:]}" if len(raw_key) > 13 else "***"
    print(f"Configured NVIDIA_API_KEY: {masked}")

    client = TestClient(app)

    # a) GET /api/health
    r_health = client.get("/api/health")
    assert r_health.status_code == 200, r_health.text
    health = r_health.json()
    print("\nGET /api/health ->")
    print(json.dumps(health, indent=2))
    assert health["nemotron_mode"] == "nvidia_nim", f"Expected nvidia_nim, got {health['nemotron_mode']}"
    assert health["state_store_mode"] == "local_csv", f"Expected local_csv, got {health['state_store_mode']}"

    # b) POST /api/triage/nemotron-evaluate (Live NVIDIA NIM call)
    r_eval = client.post(
        "/api/triage/nemotron-evaluate",
        json={"district_code": "KHORDHA_BBSR", "top_k": 15},
    )
    assert r_eval.status_code == 200, r_eval.text
    rec = r_eval.json()
    print("\nPOST /api/triage/nemotron-evaluate ->")
    print(json.dumps(rec, indent=2))

    assert rec["model_used"] != "deterministic-emergency-fallback", (
        f"Fallback triggered instead of live NVIDIA NIM! Justification: {rec.get('justification')}"
    )
    assert rec.get("recommended_case_id"), "Missing recommended_case_id"
    assert isinstance(rec.get("emergency_triggers"), list) and len(rec["emergency_triggers"]) > 0, "Missing emergency_triggers"
    assert rec.get("justification"), "Missing justification"
    print("\nNVIDIA NEMOTRON CONNECTED & VERIFIED — DONE")


if __name__ == "__main__":
    main()
