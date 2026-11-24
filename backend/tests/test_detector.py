"""Tests for physics state-estimation residual detector & IsolationForest anomaly model."""

from __future__ import annotations

from src.attacks.sealed_library import build_public_demo_scenario
from src.attacks.taxonomy import AttackScenario, AttackType
from src.detector.anomaly_model import HybridPhysicsAnomalyDetector
from src.sim.engine import DigitalTwinEngine
from src.telemetry.bus import TelemetryBus


def _make_engine(seed: int = 123) -> DigitalTwinEngine:
    det = HybridPhysicsAnomalyDetector(random_state=seed)
    det.fit_clean_baseline(num_ticks=240, seed=seed + 10)
    return DigitalTwinEngine(
        seed=seed,
        start_hour=10.0,
        detector=det,
        telemetry_bus=TelemetryBus(enable_mqtt_probe=False),
    )


def test_clean_operation_low_fpr():
    eng = _make_engine(seed=11)
    alerts = 0
    for _ in range(40):
        st = eng.step_once()
        if st["detection"]["is_alert"]:
            alerts += 1
    assert alerts <= 1, f"Too many false alarms during clean operation: {alerts}/40"


def test_benign_overload_relay_trip_is_allowed_not_flagged():
    eng = _make_engine(seed=22)
    for _ in range(6):
        eng.step_once()

    sc = build_public_demo_scenario("BENIGN_OVERLOAD_FAULT", eng.tick)
    assert sc is not None
    eng.add_scenario(sc)

    alerts = 0
    for _ in range(14):
        st = eng.step_once()
        if st["detection"]["is_alert"]:
            alerts += 1

    # Relay must be ALLOWED to trip CB_FC under genuine >105% overload
    assert eng.feeder.get_breaker_states()["CB_FC"] is False
    assert eng.blocked_commands_total == 0
    assert alerts == 0


def test_detects_fdi_replay_and_blocks_rogue_breaker():
    # 1. FDI
    eng_fdi = _make_engine(seed=33)
    for _ in range(5):
        eng_fdi.step_once()
    eng_fdi.trigger_demo_attack("FDI_MEASUREMENT")
    st_fdi = eng_fdi.step_once()
    assert st_fdi["detection"]["is_alert"] is True
    assert st_fdi["detection"]["predicted_attack"] == AttackType.FDI_MEASUREMENT.value

    # 2. Replay
    eng_rep = _make_engine(seed=44)
    for _ in range(10):
        eng_rep.step_once()
    eng_rep.trigger_demo_attack("REPLAY_TELEMETRY")
    st_rep = eng_rep.step_once()
    assert st_rep["detection"]["is_alert"] is True
    assert st_rep["detection"]["predicted_attack"] == AttackType.REPLAY_TELEMETRY.value

    # 3. Rogue Breaker Command (blocked!)
    eng_cb = _make_engine(seed=55)
    for _ in range(6):
        eng_cb.step_once()
    eng_cb.trigger_demo_attack("ROGUE_BREAKER_CMD")
    st_cb = eng_cb.step_once()
    assert st_cb["detection"]["is_alert"] is True
    assert st_cb["detection"]["predicted_attack"] == AttackType.ROGUE_BREAKER_CMD.value
    assert eng_cb.feeder.get_breaker_states()["CB_FA"] is True
    assert st_cb["kpis"]["cumulative_mwh_shed"] == 0.0
    assert eng_cb.blocked_commands_total == 1


def test_anti_spoofed_fault_interlock_blocks_fdi_disguised_trip():
    """Verify attacker cannot spoof >105% line loading via FDI to bypass the breaker guard."""
    eng = _make_engine(seed=66)
    for _ in range(6):
        eng.step_once()

    sc = AttackScenario(
        scenario_id="fdi_spoofed_overload_trip",
        name="Spoofed Overload + Rogue CB_FA Trip",
        attack_type=AttackType.COORDINATED_BLIND_TRIP,
        start_tick=eng.tick + 1,
        duration_ticks=5,
        target_assets=["CB_FA"],
        params={
            "breakers": ["CB_FA"],
            "spoof_overload": True,
            "fdi_targets": ["L_FA_HEAD"],
            "overload_spoof_scale": 2.9,
        },
    )
    eng.add_scenario(sc)
    st = eng.step_once()

    assert st["detection"]["is_alert"] is True
    assert st["detection"]["predicted_attack"] == AttackType.COORDINATED_BLIND_TRIP.value
    assert eng.feeder.get_breaker_states()["CB_FA"] is True
    assert st["kpis"]["cumulative_mwh_shed"] == 0.0
    assert eng.blocked_commands_total == 1
