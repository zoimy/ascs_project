"""Tests for the CyberBattleSim-style IT->OT lateral movement stage."""

from __future__ import annotations

from src.cyber.lateral_movement import CyberKillChainEnv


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
