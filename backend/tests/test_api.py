"""Tests for FastAPI endpoints and WebSocket telemetry stream."""

from __future__ import annotations

from fastapi.testclient import TestClient

from src.api.app import app


def test_api_endpoints_and_websocket():
    with TestClient(app) as client:
        r_health = client.get("/api/health")
        assert r_health.status_code == 200
        assert r_health.json()["status"] == "ok"

        r_topo = client.get("/api/topology")
        assert r_topo.status_code == 200
        topo = r_topo.json()
        assert len(topo["buses"]) == 11
        assert len(topo["lines"]) == 10

        r_brk = client.post(
            "/api/sim/breaker",
            json={
                "breaker_id": "CB_FA",
                "command": "OPEN",
                "maintenance_authorized": False,
                "operator_id": "attacker",
                "source_host": "rogue-host",
            },
        )
        assert r_brk.status_code == 200
        st = r_brk.json()
        assert st["lines"]["L_FA_HEAD"]["true_closed"] is True
        assert st["kpis"]["blocked_commands_total"] >= 1
        assert st["alerts"][0]["tick"] == st["tick"]
        assert st["history"][-1]["tick"] == st["tick"]

        # Unknown breaker returns 400 instead of 500
        r_bad = client.post(
            "/api/sim/breaker",
            json={"breaker_id": "CB_DOES_NOT_EXIST", "command": "OPEN"},
        )
        assert r_bad.status_code == 400

        # Speed & restore controls reflect immediately
        r_spd = client.post("/api/sim/control", json={"action": "set_speed", "speed_hz": 2.0})
        assert r_spd.status_code == 200
        assert r_spd.json()["speed_hz"] == 2.0

        r_rst = client.post("/api/sim/control", json={"action": "restore_breakers"})
        assert r_rst.status_code == 200
        assert r_rst.json()["lines"]["L_FA_HEAD"]["true_closed"] is True

        # Cyber action updates cyber state immediately even when paused
        client.post("/api/sim/control", json={"action": "pause"})
        r_cyb = client.post("/api/cyber/action", json={"action": "start_intrusion"})
        assert r_cyb.status_code == 200
        assert r_cyb.json()["cyber"]["intrusion_active"] is True

        with client.websocket_connect("/ws/telemetry") as ws:
            msg = ws.receive_json()
            assert msg["type"] == "tick"
            assert "kpis" in msg["data"]
            assert "bus_kcl_mw" in msg["data"]["detection"]


def test_only_one_benchmark_runs_at_a_time():
    import src.api.app as api

    with TestClient(app) as client:
        assert client.get("/api/benchmark/latest").json()["running"] is None

        # Simulate a sealed run in progress (a real one takes ~8 min)
        api.runtime.benchmark_running = "sealed"
        try:
            for path in ("/api/benchmark/run", "/api/benchmark/ablation"):
                r = client.post(path, json={"seed": 2026})
                assert r.status_code == 409
                assert "already running" in r.json()["detail"]
            assert client.get("/api/benchmark/latest").json()["running"] == "sealed"
        finally:
            api.runtime.benchmark_running = None
        # The rejected requests must not have released or stolen the slot
        assert client.get("/api/benchmark/latest").json()["running"] is None
