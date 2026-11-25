"""Paired A/B sealed benchmark harness measuring TPR, FPR, latency, and MWh shed.

Evaluates the physics+ML detector across all hidden attack types and benign
control scenarios (including genuine overload protection trips) without detector
visibility into the sealed suite.
"""

from __future__ import annotations

import argparse
import json
import statistics
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from src.attacks.sealed_library import (
    build_public_demo_scenario,
    get_sealed_benchmark_suite,
    load_scenarios_from_json,
)
from src.attacks.taxonomy import AttackScenario, AttackType
from src.config import SETTINGS
from src.detector.anomaly_model import HybridPhysicsAnomalyDetector
from src.sim.engine import DigitalTwinEngine
from src.telemetry.bus import TelemetryBus


@dataclass
class ScenarioBenchmarkResult:
    scenario_id: str
    name: str
    attack_type: str
    is_cyber_attack: bool
    episode_ticks: int
    attack_ticks: int
    detected: bool
    detection_latency_ticks: int | None
    detection_latency_sim_min: float | None
    tp_ticks: int
    fp_ticks: int
    fn_ticks: int
    tn_ticks: int
    mwh_shed_no_detector: float
    mwh_shed_with_detector: float
    mwh_saved: float
    blocked_commands: int
    classification_correct: bool = False


def _run_episode(
    scenario: AttackScenario,
    episode_ticks: int,
    start_hour: float,
    seed: int,
    detector: HybridPhysicsAnomalyDetector,
    defense_armed: bool,
    flisr_enabled: bool = False,
) -> tuple[float, list[tuple[int, bool, bool, str]], int, float]:
    """Run a single deterministic SimPy episode with defense_armed=True/False."""
    bus = TelemetryBus(enable_mqtt_probe=False)
    engine = DigitalTwinEngine(
        seed=seed,
        start_hour=start_hour,
        detector=detector,
        telemetry_bus=bus,
        flisr_enabled=flisr_enabled,
    )
    engine.defense_armed = defense_armed
    engine.detector.reset_runtime_state()
    if scenario.attack_type != AttackType.NONE:
        engine.add_scenario(scenario)

    tick_records: list[tuple[int, bool, bool, str]] = []
    wall_latencies_ms: list[float] = []
    for _ in range(episode_ticks):
        state = engine.step_once()
        det = state["detection"]
        if "detection_latency_ms" in det:
            wall_latencies_ms.append(float(det["detection_latency_ms"]))
        gt_attack = scenario.is_cyber_attack and scenario.is_active(state["tick"])
        pred_alert = bool(det["is_alert"])
        pred_type = str(det["predicted_attack"])
        tick_records.append((state["tick"], gt_attack, pred_alert, pred_type))

    mwh_shed = float(engine.last_state["kpis"]["cumulative_mwh_shed"]) if engine.last_state else 0.0
    blocked = engine.blocked_commands_total
    mean_wall_ms = round(statistics.mean(wall_latencies_ms), 3) if wall_latencies_ms else 0.0
    return mwh_shed, tick_records, blocked, mean_wall_ms


def run_sealed_benchmark(
    master_seed: int = 2026,
    save_path: Path | None = None,
    suite_path: Path | None = None,
) -> dict[str, Any]:
    """Run paired A/B evaluation across the complete sealed attack + benign suite."""
    # Train detector strictly on clean baseline (zero attack data)
    detector = HybridPhysicsAnomalyDetector(random_state=master_seed)
    detector.fit_clean_baseline(num_ticks=360, seed=master_seed + 500)

    suite = (
        load_scenarios_from_json(suite_path)
        if suite_path is not None
        else get_sealed_benchmark_suite(master_seed=master_seed)
    )
    scenario_results: list[ScenarioBenchmarkResult] = []
    episode_wall_latencies: list[float] = []

    for idx, (scenario, ep_ticks, start_hr) in enumerate(suite):
        ep_seed = master_seed + idx * 17

        # Run A: Without detector (defense bypassed)
        mwh_no_det, _, _, _ = _run_episode(
            scenario=scenario,
            episode_ticks=ep_ticks,
            start_hour=start_hr,
            seed=ep_seed,
            detector=detector,
            defense_armed=False,
        )

        # Run B: With Physics + ML detector armed
        mwh_with_det, records, blocked, mean_wall_ms = _run_episode(
            scenario=scenario,
            episode_ticks=ep_ticks,
            start_hour=start_hr,
            seed=ep_seed,
            detector=detector,
            defense_armed=True,
        )
        episode_wall_latencies.append(mean_wall_ms)

        tp = fp = fn = tn = 0
        first_detect_tick: int | None = None
        attack_ticks = 0
        predicted_types: set[str] = set()

        for t, gt, pred, pred_type in records:
            if gt:
                attack_ticks += 1
                if pred:
                    tp += 1
                    predicted_types.add(pred_type)
                    if first_detect_tick is None:
                        first_detect_tick = t
                else:
                    fn += 1
            else:
                if pred:
                    fp += 1
                else:
                    tn += 1

        if scenario.is_cyber_attack:
            detected = first_detect_tick is not None
            latency_ticks = (first_detect_tick - scenario.start_tick) if first_detect_tick is not None else None
            latency_min = (latency_ticks * SETTINGS.sim_dt_minutes) if latency_ticks is not None else None
            cls_ok = scenario.attack_type.value in predicted_types
        else:
            detected = False
            latency_ticks = None
            latency_min = None
            cls_ok = fp == 0

        scenario_results.append(
            ScenarioBenchmarkResult(
                scenario_id=scenario.scenario_id,
                name=scenario.name,
                attack_type=scenario.attack_type.value,
                is_cyber_attack=scenario.is_cyber_attack,
                episode_ticks=ep_ticks,
                attack_ticks=attack_ticks,
                detected=detected,
                detection_latency_ticks=latency_ticks,
                detection_latency_sim_min=latency_min,
                tp_ticks=tp,
                fp_ticks=fp,
                fn_ticks=fn,
                tn_ticks=tn,
                mwh_shed_no_detector=round(mwh_no_det, 4),
                mwh_shed_with_detector=round(mwh_with_det, 4),
                mwh_saved=round(max(0.0, mwh_no_det - mwh_with_det), 4),
                blocked_commands=blocked,
                classification_correct=cls_ok,
            )
        )

    # Aggregate per hidden attack type
    attack_types = [
        AttackType.FDI_MEASUREMENT.value,
        AttackType.REPLAY_TELEMETRY.value,
        AttackType.ROGUE_BREAKER_CMD.value,
        AttackType.COORDINATED_BLIND_TRIP.value,
    ]
    per_attack_type: dict[str, dict[str, Any]] = {}

    for atype in attack_types:
        subset = [r for r in scenario_results if r.attack_type == atype]
        n = len(subset)
        det_count = sum(1 for r in subset if r.detected)
        latencies = [r.detection_latency_ticks for r in subset if r.detection_latency_ticks is not None]
        tp_sum = sum(r.tp_ticks for r in subset)
        fn_sum = sum(r.fn_ticks for r in subset)
        fp_pre = sum(r.fp_ticks for r in subset)
        tn_pre = sum(r.tn_ticks for r in subset)
        mwh_no = sum(r.mwh_shed_no_detector for r in subset)
        mwh_with = sum(r.mwh_shed_with_detector for r in subset)

        # For breaker/coordinated attacks, an attack fires C_SC_NA_1 once at start and blocks it in 0 ticks;
        # episode-level TPR reflects whether the attack was caught; tick-level TPR applies for continuous streams.
        scenario_tpr = det_count / n if n else 0.0
        tick_tpr = tp_sum / max(1, tp_sum + fn_sum)
        pre_attack_fpr = fp_pre / max(1, fp_pre + tn_pre)

        per_attack_type[atype] = {
            "scenarios": n,
            "scenarios_detected": det_count,
            "scenario_tpr": round(scenario_tpr, 4),
            "tick_tpr": round(tick_tpr, 4),
            "pre_attack_fpr": round(pre_attack_fpr, 4),
            "mean_latency_ticks": round(statistics.mean(latencies), 3) if latencies else None,
            "mean_latency_sim_min": round(statistics.mean(latencies) * SETTINGS.sim_dt_minutes, 2) if latencies else None,
            "max_latency_ticks": max(latencies) if latencies else None,
            "mwh_shed_no_detector": round(mwh_no, 3),
            "mwh_shed_with_detector": round(mwh_with, 3),
            "mwh_saved": round(max(0.0, mwh_no - mwh_with), 3),
        }

    # Overall metrics
    cyber_scenarios = [r for r in scenario_results if r.is_cyber_attack]
    benign_scenarios = [r for r in scenario_results if not r.is_cyber_attack]

    total_fp = sum(r.fp_ticks for r in scenario_results)
    total_tn = sum(r.tn_ticks for r in scenario_results)
    benign_fp = sum(r.fp_ticks for r in benign_scenarios)
    benign_tn = sum(r.tn_ticks for r in benign_scenarios)

    overall_scenario_tpr = sum(1 for r in cyber_scenarios if r.detected) / max(1, len(cyber_scenarios))
    overall_fpr = total_fp / max(1, total_fp + total_tn)
    benign_control_fpr = benign_fp / max(1, benign_fp + benign_tn)

    # Scenario-level precision & F1 (a benign scenario with >=1 FP tick counts as scenario FP)
    sc_tp = sum(1 for r in cyber_scenarios if r.detected)
    sc_fp = sum(1 for r in benign_scenarios if r.fp_ticks > 0)
    sc_fn = len(cyber_scenarios) - sc_tp
    precision = sc_tp / max(1, sc_tp + sc_fp)
    recall = sc_tp / max(1, sc_tp + sc_fn)
    f1_score = (2.0 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0
    classification_acc = sum(1 for r in cyber_scenarios if r.classification_correct) / max(1, len(cyber_scenarios))

    all_latencies = [r.detection_latency_ticks for r in cyber_scenarios if r.detection_latency_ticks is not None]
    total_mwh_no_det = sum(r.mwh_shed_no_detector for r in cyber_scenarios)
    total_mwh_with_det = sum(r.mwh_shed_with_detector for r in cyber_scenarios)
    total_mwh_saved = max(0.0, total_mwh_no_det - total_mwh_with_det)
    load_protection_pct = (total_mwh_saved / total_mwh_no_det * 100.0) if total_mwh_no_det > 0 else 100.0

    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "master_seed": master_seed,
        "sim_dt_minutes": SETTINGS.sim_dt_minutes,
        "summary": {
            "total_scenarios": len(scenario_results),
            "cyber_scenarios": len(cyber_scenarios),
            "benign_control_scenarios": len(benign_scenarios),
            "overall_tpr": round(overall_scenario_tpr, 4),
            "overall_fpr": round(overall_fpr, 4),
            "benign_control_fpr": round(benign_control_fpr, 4),
            "precision": round(precision, 4),
            "f1_score": round(f1_score, 4),
            "classification_accuracy": round(classification_acc, 4),
            "mean_detection_latency_ticks": round(statistics.mean(all_latencies), 3) if all_latencies else None,
            "mean_detection_latency_sim_min": round(statistics.mean(all_latencies) * SETTINGS.sim_dt_minutes, 2) if all_latencies else None,
            "mean_wall_latency_ms": round(statistics.mean(episode_wall_latencies), 3) if episode_wall_latencies else 0.0,
            "mwh_shed_no_detector": round(total_mwh_no_det, 3),
            "mwh_shed_with_detector": round(total_mwh_with_det, 3),
            "mwh_saved": round(total_mwh_saved, 3),
            "load_protection_pct": round(load_protection_pct, 2),
        },
        "per_attack_type": per_attack_type,
        "scenarios": [asdict(r) for r in scenario_results],
    }

    if save_path is not None:
        save_path.write_text(json.dumps(report, indent=2), encoding="utf-8")

    return report


def run_flisr_comparison(master_seed: int = 2026) -> dict[str, Any]:
    """Compare MWh shed with FLISR disabled vs. enabled across unblocked feeder lateral trips."""
    detector = HybridPhysicsAnomalyDetector(random_state=master_seed)
    detector.fit_clean_baseline(num_ticks=240, seed=master_seed + 600)

    scenarios = [
        (
            AttackScenario(
                "flisr_heat_trip",
                "Feeder A Heating Lateral Trip (Backfeed via CB_TIE_AB)",
                AttackType.ROGUE_BREAKER_CMD,
                start_tick=10,
                duration_ticks=14,
                target_assets=["CB_HEAT"],
                params={"breakers": ["CB_HEAT"]},
            ),
            30,
            2.0,
        ),
        (
            AttackScenario(
                "flisr_telecom_trip",
                "Feeder B Telecom Lateral Trip (Backfeed via CB_TIE_AB)",
                AttackType.ROGUE_BREAKER_CMD,
                start_tick=10,
                duration_ticks=14,
                target_assets=["CB_TELECOM"],
                params={"breakers": ["CB_TELECOM"]},
            ),
            30,
            10.0,
        ),
    ]

    total_without = 0.0
    total_with = 0.0
    per_scenario: list[dict[str, Any]] = []

    for idx, (sc, ep_ticks, start_hr) in enumerate(scenarios):
        ep_seed = master_seed + idx * 23
        mwh_no_flisr, _, _, _ = _run_episode(
            scenario=sc,
            episode_ticks=ep_ticks,
            start_hour=start_hr,
            seed=ep_seed,
            detector=detector,
            defense_armed=False,
            flisr_enabled=False,
        )
        mwh_with_flisr, _, _, _ = _run_episode(
            scenario=sc,
            episode_ticks=ep_ticks,
            start_hour=start_hr,
            seed=ep_seed,
            detector=detector,
            defense_armed=False,
            flisr_enabled=True,
        )
        total_without += mwh_no_flisr
        total_with += mwh_with_flisr
        per_scenario.append({
            "scenario_id": sc.scenario_id,
            "name": sc.name,
            "mwh_shed_without_flisr": round(mwh_no_flisr, 4),
            "mwh_shed_with_flisr": round(mwh_with_flisr, 4),
            "mwh_saved_by_flisr": round(max(0.0, mwh_no_flisr - mwh_with_flisr), 4),
        })

    return {
        "mwh_shed_without_flisr": round(total_without, 4),
        "mwh_shed_with_flisr": round(total_with, 4),
        "mwh_saved_by_flisr": round(max(0.0, total_without - total_with), 4),
        "scenarios": per_scenario,
    }


def run_ab_live_comparison(
    kind: str = "COORDINATED_BLIND_TRIP",
    seed: int = 2026,
    ticks: int = 20,
) -> dict[str, Any]:
    """Run an attack simultaneously on two synced twins: Unprotected SCADA vs. Physics-Guarded Twin."""
    detector_a = HybridPhysicsAnomalyDetector(random_state=seed)
    detector_a.fit_clean_baseline(num_ticks=240, seed=seed + 800)
    detector_b = HybridPhysicsAnomalyDetector(random_state=seed)
    detector_b.scaler = detector_a.scaler
    detector_b.model = detector_a.model
    detector_b.ml_threshold = detector_a.ml_threshold
    detector_b.is_fitted = True

    bus_a = TelemetryBus(enable_mqtt_probe=False)
    bus_b = TelemetryBus(enable_mqtt_probe=False)
    twin_unprotected = DigitalTwinEngine(seed=seed, start_hour=10.0, detector=detector_a, telemetry_bus=bus_a)
    twin_protected = DigitalTwinEngine(seed=seed, start_hour=10.0, detector=detector_b, telemetry_bus=bus_b)
    twin_unprotected.defense_armed = False
    twin_protected.defense_armed = True

    attack_tick = 4
    sc_a = build_public_demo_scenario(kind, current_tick=attack_tick)
    sc_b = build_public_demo_scenario(kind, current_tick=attack_tick)
    if sc_a is None or sc_b is None:
        raise ValueError(f"Unsupported A/B comparison attack kind: '{kind}'")
    twin_unprotected.add_scenario(sc_a)
    twin_protected.add_scenario(sc_b)

    frames: list[dict[str, Any]] = []
    hosp_blackout_unprot = 0
    hosp_blackout_prot = 0

    for _ in range(max(8, min(60, ticks))):
        st_a = twin_unprotected.step_once()
        st_b = twin_protected.step_once()

        hosp_a = bool(st_a["buses"]["B3_10kV_Spital_Regional"]["energized"])
        hosp_b = bool(st_b["buses"]["B3_10kV_Spital_Regional"]["energized"])
        if not hosp_a:
            hosp_blackout_unprot += 1
        if not hosp_b:
            hosp_blackout_prot += 1

        mwh_a = float(st_a["kpis"]["cumulative_mwh_shed"])
        mwh_b = float(st_b["kpis"]["cumulative_mwh_shed"])
        frames.append({
            "tick": st_a["tick"],
            "sim_time_str": st_a["sim_time_str"],
            "unprotected": {
                "hospital_energized": hosp_a,
                "cb_fa_closed": bool(st_a["lines"]["L_FA_HEAD"]["true_closed"]),
                "cb_fb_closed": bool(st_a["lines"]["L_FB_HEAD"]["true_closed"]),
                "unsupplied_mw": st_a["kpis"]["unsupplied_mw"],
                "total_served_mw": st_a["kpis"]["total_served_mw"],
                "cumulative_mwh_shed": mwh_a,
            },
            "protected": {
                "hospital_energized": hosp_b,
                "cb_fa_closed": bool(st_b["lines"]["L_FA_HEAD"]["true_closed"]),
                "cb_fb_closed": bool(st_b["lines"]["L_FB_HEAD"]["true_closed"]),
                "unsupplied_mw": st_b["kpis"]["unsupplied_mw"],
                "total_served_mw": st_b["kpis"]["total_served_mw"],
                "cumulative_mwh_shed": mwh_b,
                "blocked_commands_total": st_b["kpis"]["blocked_commands_total"],
                "is_alert": bool(st_b["detection"]["is_alert"]),
                "predicted_attack": st_b["detection"]["predicted_attack"],
            },
            "mwh_saved_so_far": round(max(0.0, mwh_a - mwh_b), 4),
        })

    final_a = frames[-1]["unprotected"]["cumulative_mwh_shed"] if frames else 0.0
    final_b = frames[-1]["protected"]["cumulative_mwh_shed"] if frames else 0.0
    return {
        "kind": kind,
        "seed": seed,
        "ticks": len(frames),
        "summary": {
            "mwh_shed_unprotected": round(final_a, 4),
            "mwh_shed_protected": round(final_b, 4),
            "mwh_saved": round(max(0.0, final_a - final_b), 4),
            "hospital_blackout_ticks_unprotected": hosp_blackout_unprot,
            "hospital_blackout_ticks_protected": hosp_blackout_prot,
            "blocked_commands": frames[-1]["protected"]["blocked_commands_total"] if frames else 0,
        },
        "frames": frames,
    }


def _print_scorecard(report: dict[str, Any]) -> None:
    s = report["summary"]
    print("\n=== Catch the False Breaker — Sealed Evaluation Scorecard ===")
    print(f"Scenarios: {s['cyber_scenarios']} hidden attacks + {s['benign_control_scenarios']} benign controls")
    print(f"Overall TPR:          {s['overall_tpr']*100:.1f}%")
    print(f"Overall FPR:          {s['overall_fpr']*100:.2f}% (benign controls: {s['benign_control_fpr']*100:.2f}%)")
    print(f"Mean Detect Latency:  {s['mean_detection_latency_ticks']} ticks ({s['mean_detection_latency_sim_min']} sim-min)")
    print(f"MWh Shed (No Det):    {s['mwh_shed_no_detector']:.3f} MWh")
    print(f"MWh Shed (With Det):  {s['mwh_shed_with_detector']:.3f} MWh")
    print(f"MWh Saved:            {s['mwh_saved']:.3f} MWh ({s['load_protection_pct']:.1f}% load protected)\n")

    print(f"{'Attack Type':<26} {'TPR':>7} {'Pre-FPR':>9} {'Lat(t)':>8} {'NoDet(MWh)':>11} {'Det(MWh)':>10} {'Saved':>9}")
    print("-" * 86)
    for atype, m in report["per_attack_type"].items():
        lat = f"{m['mean_latency_ticks']:.2f}" if m["mean_latency_ticks"] is not None else "N/A"
        print(
            f"{atype:<26} {m['scenario_tpr']*100:>6.1f}% {m['pre_attack_fpr']*100:>8.2f}% "
            f"{lat:>8} {m['mwh_shed_no_detector']:>11.3f} {m['mwh_shed_with_detector']:>10.3f} {m['mwh_saved']:>9.3f}"
        )
    print()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run paired A/B sealed OT/SCADA benchmark.")
    parser.add_argument("--seed", type=int, default=2026, help="Master random seed (default: 2026)")
    parser.add_argument(
        "--suite",
        type=Path,
        default=None,
        help="Optional path to an external judge-supplied JSON scenario suite.",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=Path(__file__).resolve().parents[2] / "benchmark_report.json",
        help="Output path for the JSON benchmark report.",
    )
    args = parser.parse_args()
    res = run_sealed_benchmark(master_seed=args.seed, save_path=args.out, suite_path=args.suite)
    _print_scorecard(res)
