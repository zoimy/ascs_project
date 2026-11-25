"""Tests for pandapower WLS AC state estimation, bad-data reconstruction, and Physics vs. ML ablation."""

from __future__ import annotations

from src.attacks.sealed_library import SealedAttackEngine
from src.attacks.taxonomy import AttackScenario, AttackType
from src.detector.anomaly_model import HybridPhysicsAnomalyDetector
from src.detector.physics_se import PhysicsResidualDetector
from src.evaluation.benchmark import run_ablation_benchmark
from src.grid.moldova_feeder import MoldovaFeederTwin
from src.telemetry.iec104 import decode_frames_to_snapshot, encode_snapshot_to_frames


def test_wls_state_estimator_converges_clean_and_flags_fdi():
    twin = MoldovaFeederTwin(seed=42)
    phys = PhysicsResidualDetector(run_wls=True)

    # Clean tick: WLS converges and reconstructs bus voltages close to truth
    truth, _ = twin.step(tick=1, sim_hour=10.0)
    noisy = twin.add_sensor_noise(truth)
    clean_rep = phys.evaluate_residuals(noisy)

    assert clean_rep.wls_converged is True
    assert "B3_10kV_Spital_Regional" in clean_rep.estimated_buses
    est_vm = clean_rep.estimated_buses["B3_10kV_Spital_Regional"]["vm_pu"]
    assert abs(est_vm - truth.buses["B3_10kV_Spital_Regional"].vm_pu) < 0.02

    # Coordinated P/Q/I FDI: WLS detects bad data and reconstructs clean state
    atk = SealedAttackEngine(seed=99)
    atk.add_scenario(
        AttackScenario(
            "wls_fdi",
            "Coordinated P/Q/I Scale",
            AttackType.FDI_MEASUREMENT,
            start_tick=2,
            duration_ticks=5,
            target_assets=["L_FA_HEAD"],
            params={"mode": "coordinated_pqi_scale", "scale": 1.45},
        )
    )
    truth2, _ = twin.step(tick=2, sim_hour=10.1)
    noisy2 = twin.add_sensor_noise(truth2)
    me, sp = encode_snapshot_to_frames(noisy2)
    wire = atk.apply(2, me, sp)
    obs2 = decode_frames_to_snapshot(noisy2, wire.me_frames, wire.sp_frames)

    fdi_rep = phys.evaluate_residuals(obs2)
    assert fdi_rep.wls_converged is True
    assert fdi_rep.wls_bad_data_detected is True
    assert fdi_rep.wls_chi2 > clean_rep.wls_chi2
    assert "B3_10kV_Spital_Regional" in fdi_rep.estimated_buses


def test_hybrid_detector_exposes_wls_and_temporal_features():
    det = HybridPhysicsAnomalyDetector(random_state=42, run_wls=True)
    det.fit_clean_baseline(num_ticks=120, seed=101)
    # 9 physics + 3 temporal features = 12 features
    assert det.scaler.n_features_in_ == 12

    twin = MoldovaFeederTwin(seed=42)
    truth, _ = twin.step(tick=1, sim_hour=10.0)
    res = det.detect(twin.add_sensor_noise(truth), commands=[], defense_armed=True)
    assert res.wls_converged is True
    assert len(res.estimated_buses) >= 10


def test_ablation_benchmark_and_roc_sweep():
    abl = run_ablation_benchmark(master_seed=2026)
    assert set(abl["modes"].keys()) == {"physics_only", "ml_only", "hybrid"}
    assert abl["modes"]["hybrid"]["scenario_tpr"] >= 0.75
    assert abl["modes"]["hybrid"]["fpr"] <= 0.05
    assert len(abl["roc_sweep"]) == 5
    for pt in abl["roc_sweep"]:
        assert 0.0 <= pt["tick_tpr"] <= 1.0
        assert 0.0 <= pt["fpr"] <= 1.0
