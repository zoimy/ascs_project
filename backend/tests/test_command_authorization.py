"""Command-guard bypass regressions: forged authorization, rogue CLOSE, and label leakage."""

from __future__ import annotations

from src.attacks.taxonomy import AttackScenario, AttackType
from src.sim.engine import DigitalTwinEngine
from src.telemetry.bus import TelemetryBus
from src.telemetry.iec104 import IOA_MAP, ControlCommandFrame


def _engine() -> DigitalTwinEngine:
    eng = DigitalTwinEngine(seed=42, start_hour=10.0, telemetry_bus=TelemetryBus(enable_mqtt_probe=False))
    eng.step_once()
    return eng


def _wire_command(eng: DigitalTwinEngine, breaker_id: str, command: str, *, qualifier: str, **kw) -> ControlCommandFrame:
    """A frame injected straight onto the IEC-104 wire, bypassing the operator console."""
    return ControlCommandFrame(
        ioa=IOA_MAP[(breaker_id, "status")],
        qualifier=qualifier,
        tick=eng.tick + 1,
        rtu_id="RTU-FA",
        breaker_id=breaker_id,
        command=command,
        **kw,
    )


def _decision(state: dict, breaker_id: str, command: str) -> dict:
    return next(
        d for d in state["detection"]["command_decisions"]
        if d["breaker_id"] == breaker_id and d["command"] == command
    )


def test_forged_maintenance_flag_and_sbo_without_work_order_is_blocked():
    eng = _engine()
    forged = dict(
        maintenance_authorized=True,
        operator_id="chisinau-dispatcher",
        source_host="ot-scada-hmi",
    )
    eng._pending_commands += [
        _wire_command(eng, "CB_HOSP", "OPEN", qualifier="SELECT", **forged),
        _wire_command(eng, "CB_HOSP", "OPEN", qualifier="EXECUTE", **forged),
    ]
    st = eng.step_once()

    dec = _decision(st, "CB_HOSP", "OPEN")
    assert dec["decision"] == "BLOCK"
    assert "no matching work order" in dec["reason"]
    assert st["lines"]["L_FA_HOSP"]["true_closed"] is True
    assert st["detection"]["predicted_attack"] == "ROGUE_BREAKER_CMD"


def test_operator_console_work_order_does_not_authorize_other_identity():
    eng = _engine()
    # Legit operator gets a permit for CB_AGRO via the console ...
    eng.queue_manual_breaker("CB_AGRO", "OPEN", maintenance_authorized=True)
    # ... while an attacker on the wire tries the same breaker under a different identity.
    st = eng.step_once()
    assert _decision(st, "CB_AGRO", "OPEN")["decision"] == "ALLOW"

    eng._pending_commands += [
        _wire_command(eng, "CB_HEAT", "OPEN", qualifier="SELECT", maintenance_authorized=True),
        _wire_command(eng, "CB_HEAT", "OPEN", qualifier="EXECUTE", maintenance_authorized=True),
    ]
    st2 = eng.step_once()
    assert _decision(st2, "CB_HEAT", "OPEN")["decision"] == "BLOCK"


def test_rogue_close_of_normally_open_tie_is_blocked():
    eng = _engine()
    eng._pending_commands += [
        _wire_command(eng, "CB_TIE_AB", "CLOSE", qualifier="SELECT", maintenance_authorized=True),
        _wire_command(eng, "CB_TIE_AB", "CLOSE", qualifier="EXECUTE", maintenance_authorized=True),
    ]
    st = eng.step_once()

    dec = _decision(st, "CB_TIE_AB", "CLOSE")
    assert dec["decision"] == "BLOCK"
    assert "normally-open" in dec["reason"]
    assert st["lines"]["L_TIE_AB"]["true_closed"] is False


def test_restoration_close_of_normally_closed_breaker_still_allowed():
    eng = _engine()
    eng.queue_manual_breaker("CB_AGRO", "OPEN", maintenance_authorized=True)
    eng.step_once()
    # Plain restoration (no permit) of a normally-closed breaker remains low-risk and allowed
    eng.queue_manual_breaker("CB_AGRO", "CLOSE", maintenance_authorized=False)
    st = eng.step_once()
    assert _decision(st, "CB_AGRO", "CLOSE")["decision"] == "ALLOW"
    assert st["lines"]["L_FC_AGRO"]["true_closed"] is True


def test_scheduled_maintenance_control_raises_no_rogue_alert():
    eng = _engine()
    eng.add_scenario(
        AttackScenario(
            "maint", "maint", AttackType.BENIGN_CONTINGENCY, eng.tick + 1, 10, ["CB_AGRO"],
            {"kind": "scheduled_maintenance", "breaker_id": "CB_AGRO", "restore_after_ticks": 4},
        )
    )
    decisions = []
    for _ in range(8):
        st = eng.step_once()
        decisions += [d for d in st["detection"]["command_decisions"] if not d["command"].startswith("SELECT")]
    assert [d["command"] for d in decisions] == ["OPEN", "CLOSE"]
    assert all(d["decision"] == "ALLOW" for d in decisions)
    assert eng.blocked_commands_total == 0


def test_ground_truth_labels_never_reach_bus_subscribers():
    bus = TelemetryBus(enable_mqtt_probe=False)
    eng = DigitalTwinEngine(seed=42, start_hour=10.0, telemetry_bus=bus)
    seen_payloads: list[dict] = []
    bus.subscribe(f"{bus.topic_prefix}/#", lambda _t, p: seen_payloads.append(p))
    eng.step_once()
    eng.trigger_demo_attack("FDI_MEASUREMENT")
    for _ in range(3):
        eng.step_once()

    assert seen_payloads and all("wire_tag" not in p for p in seen_payloads)
    # The dashboard's local buffer still carries the label for the Inspector panel
    assert any(f["payload"].get("wire_tag") == "FDI_TAMPERED" for f in bus.recent_frames(240))
