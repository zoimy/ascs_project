"""Tests for automated FLISR load restoration via normally-open ring tie (CB_TIE_AB)."""

from __future__ import annotations

from fastapi.testclient import TestClient

from src.api.app import app
from src.evaluation.benchmark import run_flisr_comparison
from src.sim.engine import DigitalTwinEngine
from src.telemetry.bus import TelemetryBus


def test_flisr_closes_ring_tie_and_restores_deenergized_load():
    bus = TelemetryBus(enable_mqtt_probe=False)
    eng = DigitalTwinEngine(seed=42, start_hour=8.0, telemetry_bus=bus, flisr_enabled=True)
    eng.step_once()

    # Open CB_TELECOM via authorized switching so B7_10kV_Moldtelecom_POP loses supply
    eng.queue_manual_breaker("CB_TELECOM", "OPEN", maintenance_authorized=True)
    state = eng.step_once()

    assert state["lines"]["L_FB_TELECOM"]["true_closed"] is False
    assert state["lines"]["L_TIE_AB"]["true_closed"] is True
    assert state["buses"]["B7_10kV_Moldtelecom_POP"]["energized"] is True
    assert state["kpis"]["unsupplied_mw"] == 0.0
    assert state["kpis"]["flisr_restorations_total"] == 1
    assert state["kpis"]["flisr_mwh_saved"] > 0.0
    assert state["flisr_events"][0]["action"] == "RESTORED"
    assert any(
        c["breaker_id"] == "CB_TIE_AB"
        and c["command"] == "CLOSE"
        and c["operator_id"] == "flisr-auto-restore"
        and c["maintenance_authorized"] is True
        for c in state["recent_commands"]
    )


def test_flisr_inhibits_tie_close_during_active_physical_fault():
    bus = TelemetryBus(enable_mqtt_probe=False)
    eng = DigitalTwinEngine(seed=42, start_hour=8.0, telemetry_bus=bus, flisr_enabled=True)
    eng.step_once()

    # Induce a physical overload fault on Feeder B while opening CB_TELECOM
    eng.feeder.set_overload_fault("B5_10kV_Riscani_Nord", 2.5)
    eng.feeder.set_breaker("CB_TELECOM", False)
    eng.feeder.step(tick=2, sim_hour=8.1)

    safe, reason, restored_mw, buses = eng.feeder.simulate_tie_close_safety("CB_TIE_AB")
    assert safe is False
    assert "Active physical overload fault" in reason
    assert restored_mw == 0.0
    assert buses == []


def test_flisr_inhibits_tie_close_when_thermal_limit_exceeded():
    bus = TelemetryBus(enable_mqtt_probe=False)
    eng = DigitalTwinEngine(seed=42, start_hour=19.0, telemetry_bus=bus, flisr_enabled=True)
    eng.step_once()

    # Open entire Feeder A at evening peak; transferring all 5.4+ MW onto Feeder B exceeds 100% thermal limit
    eng.feeder.set_breaker("CB_FA", False)
    eng.feeder.step(tick=2, sim_hour=19.1)

    safe, reason, restored_mw, _ = eng.feeder.simulate_tie_close_safety("CB_TIE_AB", max_loading_pct=100.0)
    assert safe is False
    assert "Thermal limit exceeded" in reason
    assert restored_mw == 0.0


def test_flisr_benchmark_reduces_mwh_shed():
    res = run_flisr_comparison(master_seed=2026)
    assert res["mwh_shed_without_flisr"] > 2.0
    assert res["mwh_shed_with_flisr"] < res["mwh_shed_without_flisr"] * 0.25
    assert res["mwh_saved_by_flisr"] > 2.0


def test_api_set_flisr_control():
    with TestClient(app) as client:
        r = client.post("/api/sim/control", json={"action": "set_flisr", "flisr_enabled": True})
        assert r.status_code == 200
        assert r.json()["flisr_enabled"] is True

        r2 = client.post("/api/sim/control", json={"action": "set_flisr", "flisr_enabled": False})
        assert r2.status_code == 200
        assert r2.json()["flisr_enabled"] is False
