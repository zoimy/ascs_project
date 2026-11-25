"""Tests for MQTT subscriber round-trip, SimPy RTU/IEC-60255 modeling, and IEC-104 SBO."""

from __future__ import annotations

from src.attacks.sealed_library import compute_iec60255_trip_ticks
from src.sim.engine import DigitalTwinEngine
from src.telemetry.bus import TelemetryBus


def test_mqtt_bus_roundtrip_consumer_and_wall_clock_latency():
    bus = TelemetryBus(enable_mqtt_probe=False)
    eng = DigitalTwinEngine(seed=42, start_hour=10.0, telemetry_bus=bus)
    state = eng.step_once()

    assert len(eng._rx_me_frames) > 30
    assert len(eng._rx_sp_frames) == 10
    assert state["detection"]["detection_latency_ms"] >= 0.0
    assert "RTU-FA" in state["detection"]["rtu_latency_ms"]
    assert state["detection"]["rtu_latency_ms"]["RTU-FA"] >= 2.0


def test_iec104_sbo_select_before_operate_handshake():
    bus = TelemetryBus(enable_mqtt_probe=False)
    eng = DigitalTwinEngine(seed=42, start_hour=10.0, telemetry_bus=bus)
    eng.step_once()

    # Authorized manual command automatically sends SELECT -> EXECUTE and succeeds
    eng.queue_manual_breaker("CB_AGRO", "OPEN", maintenance_authorized=True)
    st_auth = eng.step_once()
    assert st_auth["lines"]["L_FC_AGRO"]["true_closed"] is False
    decs = st_auth["detection"]["command_decisions"]
    assert any(d["command"] == "SELECT:OPEN" and d["decision"] == "ALLOW" for d in decs)
    assert any(d["command"] == "OPEN" and d["decision"] == "ALLOW" for d in decs)

    # Unsolicited direct EXECUTE without SELECT is blocked and flagged as SBO violation
    eng.queue_manual_breaker(
        "CB_FA",
        "OPEN",
        maintenance_authorized=False,
        operator_id="rogue-ssh-user",
        source_host="compromised-eng-ws",
    )
    st_rogue = eng.step_once()
    assert st_rogue["lines"]["L_FA_HEAD"]["true_closed"] is True
    assert any("SBO violation" in ev for ev in st_rogue["detection"]["evidence"])


def test_iec60255_inverse_time_overcurrent_curve():
    # Higher fault multiple must trip faster (or equal) than mild overload
    mild_ticks = compute_iec60255_trip_ticks(1.25)
    moderate_ticks = compute_iec60255_trip_ticks(2.0)
    severe_ticks = compute_iec60255_trip_ticks(3.5)

    assert 1 <= severe_ticks <= moderate_ticks <= mild_ticks <= 6
    assert severe_ticks < mild_ticks
