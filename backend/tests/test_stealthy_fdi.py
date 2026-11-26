"""Model-aware stealthy FDI (`a = H c`) and the trusted-meter anchor defense."""

from __future__ import annotations

import pytest

from src.attacks.taxonomy import AttackScenario, AttackType
from src.config import SETTINGS
from src.detector.anomaly_model import HybridPhysicsAnomalyDetector
from src.sim.engine import DigitalTwinEngine
from src.telemetry.bus import TelemetryBus

HOSPITAL = "B3_10kV_Spital_Regional"


@pytest.fixture(scope="module")
def detector() -> HybridPhysicsAnomalyDetector:
    det = HybridPhysicsAnomalyDetector(random_state=2026)
    det.fit_clean_baseline(num_ticks=240, seed=2526)
    return det


def _run(detector, params: dict | None, targets: list[str], *, trusted_meter: bool = True, ticks: int = 26):
    """Run one episode; return (alerted attack ticks, attack ticks, alerts outside attack, states)."""
    eng = DigitalTwinEngine(
        seed=2026, start_hour=11.0, detector=detector, telemetry_bus=TelemetryBus(enable_mqtt_probe=False)
    )
    eng.trusted_meter_enabled = trusted_meter
    eng.detector.reset_runtime_state()
    sc = None
    if params is not None:
        sc = AttackScenario(
            "stealth", "stealth", AttackType.FDI_MEASUREMENT, 10, 12, targets,
            {"mode": "stealthy_state_shift", "ramp_ticks": 3, **params},
        )
        eng.add_scenario(sc)
    hits = attack = outside = 0
    states = []
    for _ in range(ticks):
        st = eng.step_once()
        states.append(st)
        active = sc is not None and sc.is_active(st["tick"])
        attack += active
        if st["detection"]["is_alert"]:
            if active:
                hits += 1
            else:
                outside += 1
    return hits, attack, outside, states


SUBSTATION_OWNED = {"compromised_rtus": ["RTU-FA", "RTU-SUB"], "load_scale": 1.6}


def test_attacker_reports_a_physically_consistent_false_state(detector):
    _, _, _, states = _run(detector, SUBSTATION_OWNED, [HOSPITAL], trusted_meter=False)
    st = states[-6]  # mid-attack, after the ramp
    hosp = st["buses"][HOSPITAL]
    assert hosp["obs_p_load_mw"] - hosp["true_p_load_mw"] > 1.0
    # Every local physics residual stays inside the noise band: the lie is self-consistent
    assert st["detection"]["max_kcl_mw"] < SETTINGS.kcl_mw_threshold
    assert st["detection"]["max_z_score"] < SETTINGS.z_threshold


def test_without_trusted_meter_the_stealthy_attack_is_missed(detector):
    hits, attack, _, _ = _run(detector, SUBSTATION_OWNED, [HOSPITAL], trusted_meter=False)
    assert attack == 12
    assert hits == 0


def test_trusted_meter_catches_attacker_who_owns_the_substation(detector):
    hits, attack, outside, states = _run(detector, SUBSTATION_OWNED, [HOSPITAL])
    assert hits >= attack - 1  # the first ramp tick may still be inside the noise band
    assert outside == 0
    evidence = [e for st in states for e in st["detection"]["evidence"]]
    assert any("Trusted meter mismatch" in e for e in evidence)
    assert any(st["detection"]["predicted_attack"] == "FDI_MEASUREMENT" for st in states)


def test_trusted_meter_raises_no_false_alarms_on_clean_operation(detector):
    hits, attack, outside, states = _run(detector, None, [], ticks=30)
    assert outside == 0
    assert max(st["detection"]["trusted_meter_z"] for st in states) < SETTINGS.z_threshold


@pytest.mark.xfail(
    strict=True,
    reason="Known limit: an attacker owning every RTU can shift load between feeders with "
    "zero net change, which one bank-level trusted meter cannot see. Closing it needs "
    "per-feeder trusted meters (or AMI cross-checks).",
)
def test_net_zero_load_shift_by_attacker_owning_every_rtu(detector):
    params = {
        "compromised_rtus": ["RTU-FA", "RTU-FB", "RTU-FC", "RTU-SUB"],
        "bus_scales": {HOSPITAL: 1.6, "B5_10kV_Riscani_Nord": 0.327},
    }
    hits, attack, _, _ = _run(detector, params, [HOSPITAL, "B5_10kV_Riscani_Nord"])
    assert hits >= attack // 2
