"""Tests for the CyberBattleSim-style IT->OT lateral movement stage."""

from __future__ import annotations

from fastapi.testclient import TestClient

from src.api.app import app
from src.attacks.taxonomy import AttackType
from src.cyber.lateral_movement import ADVERSARY_PROFILES, CyberKillChainEnv
from src.sim.engine import DigitalTwinEngine
from src.telemetry.bus import TelemetryBus


def test_lateral_movement_reaches_scada_and_triggers_payload():
    env = CyberKillChainEnv()
    env.start_intrusion(tick=1)
    payload = None
    for t in range(2, 20):
        res = env.step(tick=t, force=True)
        if res is not None:
            payload = res
            break

    assert payload is not None
    assert env.nodes["ot-scada-hmi"].state == "compromised"
    assert env.payload_launched is True


def test_node_isolation_severes_kill_chain_before_scada():
    env = CyberKillChainEnv()
    env.start_intrusion(tick=1)
    env.isolate_node("dmz-jump-host", tick=2)
    env.isolate_node("dmz-historian", tick=2)

    payload = None
    for t in range(3, 15):
        res = env.step(tick=t, force=True)
        if res is not None:
            payload = res

    assert payload is None
    assert env.nodes["ot-scada-hmi"].state == "clean"
    assert env.nodes["rtu-feeder-a"].state == "clean"


def test_multi_policy_adversary_profiles():
    assert len(ADVERSARY_PROFILES) >= 3

    # Fast ransomware reaches SCADA and launches multi-feeder rogue breaker payload
    fast_env = CyberKillChainEnv(seed=7)
    fast_env.start_intrusion(tick=1, profile="ransomware_fast")
    fast_payload = None
    for t in range(2, 20):
        res = fast_env.step(tick=t, force=True)
        if res is not None:
            fast_payload = res
            break
    assert fast_payload is not None
    assert fast_payload.attack_type == AttackType.ROGUE_BREAKER_CMD
    assert len(fast_payload.target_assets) == 3

    # Stealth explorer performs two-phase recon (clean -> scanned -> compromised)
    stealth_env = CyberKillChainEnv(seed=7)
    stealth_env.start_intrusion(tick=1, profile="stealth_explorer")
    stealth_env.step(tick=2, force=True)
    assert any(n.state == "scanned" for n in stealth_env.nodes.values())
    assert any(ev.outcome == "SCANNED" for ev in stealth_env.events)

    stealth_payload = None
    for t in range(3, 35):
        res = stealth_env.step(tick=t, force=True)
        if res is not None:
            stealth_payload = res
            break
    assert stealth_payload is not None
    assert stealth_env.payload_launched is True


def test_closed_loop_physics_to_cyber_soar_correlation_and_auto_isolation():
    bus = TelemetryBus(enable_mqtt_probe=False)
    eng = DigitalTwinEngine(seed=42, start_hour=9.0, telemetry_bus=bus)
    eng.step_once()

    # With SOAR auto-isolate OFF, blocking a rogue command correlates without isolating
    eng.cyber.soar_auto_isolate = False
    eng.queue_manual_breaker(
        breaker_id="CB_FA",
        command="OPEN",
        maintenance_authorized=False,
        operator_id="rogue-ssh-user",
        source_host="compromised-eng-ws",
    )
    eng.step_once()
    assert eng.cyber.nodes["ot-eng-ws"].state == "compromised"
    assert any(ev.outcome == "CORRELATED" and ev.target == "ot-eng-ws" for ev in eng.cyber.events)

    # With SOAR auto-isolate ON, blocking a rogue command automatically isolates the pivot node
    eng.cyber.soar_auto_isolate = True
    eng.queue_manual_breaker(
        breaker_id="CB_FB",
        command="OPEN",
        maintenance_authorized=False,
        operator_id="rogue-ssh-user",
        source_host="ot-scada-hmi (hijacked)",
    )
    eng.step_once()
    assert eng.cyber.nodes["ot-scada-hmi"].state == "isolated"
    assert any(ev.outcome == "ISOLATED" and ev.target == "ot-scada-hmi" for ev in eng.cyber.events)


def test_api_cyber_profile_and_soar_toggle():
    with TestClient(app) as client:
        r_soar = client.post(
            "/api/cyber/action",
            json={"action": "set_soar", "soar_auto_isolate": True},
        )
        assert r_soar.status_code == 200
        assert r_soar.json()["cyber"]["soar_auto_isolate"] is True

        r_prof = client.post(
            "/api/cyber/action",
            json={"action": "start_intrusion", "profile": "stealth_explorer"},
        )
        assert r_prof.status_code == 200
        assert r_prof.json()["cyber"]["profile"] == "stealth_explorer"

        r_bad = client.post(
            "/api/cyber/action",
            json={"action": "start_intrusion", "profile": "nonexistent_profile"},
        )
        assert r_bad.status_code == 400
