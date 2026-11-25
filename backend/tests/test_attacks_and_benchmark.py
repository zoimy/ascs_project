"""Tests for the full sealed attack suite and paired A/B judging benchmark."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from src.attacks.sealed_library import load_scenarios_from_json
from src.evaluation.benchmark import run_sealed_benchmark


def test_sealed_benchmark_meets_judging_targets():
    report = run_sealed_benchmark(master_seed=2026)
    s = report["summary"]

    assert s["overall_tpr"] >= 0.90, f"TPR too low: {s['overall_tpr']}"
    assert s["overall_fpr"] <= 0.03, f"FPR too high: {s['overall_fpr']}"
    assert s["benign_control_fpr"] <= 0.03, f"Benign FPR too high: {s['benign_control_fpr']}"
    assert s["mean_detection_latency_ticks"] is not None
    assert s["mean_detection_latency_ticks"] <= 2.0
    assert s["mwh_shed_no_detector"] > 50.0
    assert s["mwh_shed_with_detector"] < 0.1 * s["mwh_shed_no_detector"]
    assert s["mwh_saved"] > 50.0

    by_id = {sc["scenario_id"]: sc for sc in report["scenarios"]}
    for sid in ("sealed_fdi_5", "sealed_fdi_6", "sealed_fdi_7", "sealed_rep_5"):
        assert sid in by_id, f"Missing hardened scenario {sid}"
        assert by_id[sid]["detected"] is True, f"Hardened attack {sid} was not detected"

    for ctrl_id in ("ctrl_n1_trafo_trip", "ctrl_scheduled_maint", "ctrl_pv_cloud_drop"):
        assert ctrl_id in by_id, f"Missing benign control {ctrl_id}"
        assert by_id[ctrl_id]["fp_ticks"] == 0, f"Benign control {ctrl_id} had false positives"


def test_external_json_suite_loader_and_benchmark(tmp_path: Path):
    suite_file = tmp_path / "judge_suite.json"
    suite_file.write_text(
        json.dumps(
            {
                "scenarios": [
                    {
                        "scenario_id": "judge_ramp_1",
                        "name": "Judge Slow Ramp FDI",
                        "attack_type": "FDI_MEASUREMENT",
                        "start_tick": 12,
                        "duration_ticks": 12,
                        "target_assets": ["L_FA_HEAD"],
                        "params": {"mode": "slow_ramp_fdi", "max_scale": 1.38, "ramp_ticks": 6},
                        "episode_ticks": 30,
                        "start_hour": 10.0,
                    },
                    {
                        "scenario_id": "judge_ctrl_1",
                        "name": "Judge N-1 Trafo Control",
                        "attack_type": "BENIGN_CONTINGENCY",
                        "start_tick": 12,
                        "duration_ticks": 10,
                        "target_assets": ["T2_25MVA"],
                        "params": {"kind": "n1_trafo_trip", "trafo_id": "T2_25MVA"},
                        "episode_ticks": 30,
                        "start_hour": 11.0,
                    },
                ]
            }
        ),
        encoding="utf-8",
    )

    loaded = load_scenarios_from_json(suite_file)
    assert len(loaded) == 2

    report = run_sealed_benchmark(master_seed=2026, suite_path=suite_file)
    assert report["summary"]["total_scenarios"] == 2
    assert report["summary"]["overall_tpr"] == 1.0
    assert report["summary"]["benign_control_fpr"] == 0.0


def test_external_json_suite_rejects_invalid_schema(tmp_path: Path):
    bad_file = tmp_path / "bad_suite.json"
    bad_file.write_text(
        json.dumps(
            [
                {
                    "scenario_id": "bad_1",
                    "name": "Invalid Type",
                    "attack_type": "NOT_A_REAL_ATTACK",
                    "start_tick": 5,
                    "duration_ticks": 5,
                }
            ]
        ),
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="invalid attack_type"):
        load_scenarios_from_json(bad_file)
