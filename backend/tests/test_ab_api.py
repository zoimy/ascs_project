"""Tests for side-by-side A/B live split comparison endpoint and runner."""

from __future__ import annotations

from fastapi.testclient import TestClient

from src.api.app import app


def test_ab_split_endpoint_contrasts_unprotected_vs_protected():
    with TestClient(app) as client:
        res = client.post(
            "/api/ab/run",
            json={"kind": "COORDINATED_BLIND_TRIP", "seed": 2026, "ticks": 18},
        )
        assert res.status_code == 200
        data = res.json()
        assert data["ticks"] == 18
        assert len(data["frames"]) == 18

        summary = data["summary"]
        assert summary["mwh_shed_unprotected"] > 5.0
        assert summary["mwh_shed_protected"] == 0.0
        assert summary["mwh_saved"] > 5.0
        assert summary["hospital_blackout_ticks_unprotected"] > 0
        assert summary["hospital_blackout_ticks_protected"] == 0
        assert summary["blocked_commands"] >= 1
