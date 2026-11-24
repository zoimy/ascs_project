"""Tests for the full sealed attack suite and paired A/B judging benchmark."""

from __future__ import annotations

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
