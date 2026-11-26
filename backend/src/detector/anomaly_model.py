"""Hybrid Physics State-Estimation Residual + IsolationForest Anomaly Detector."""

from __future__ import annotations

from dataclasses import dataclass, field
import math
from typing import Literal

import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.preprocessing import StandardScaler

from src.attacks.taxonomy import AttackType
from src.config import SETTINGS
from src.detector.physics_se import CommandDecision, PhysicsResidualDetector, PhysicsResidualReport
from src.grid.moldova_feeder import GridSnapshot, MoldovaFeederTwin
from src.telemetry.iec104 import ControlCommandFrame


@dataclass
class DetectionResult:
    tick: int
    is_alert: bool
    severity: str  # "normal" | "warning" | "critical"
    confidence: float
    predicted_attack: AttackType
    physics_score: float
    ml_anomaly_score: float
    chi2_stat: float
    max_z_score: float
    max_kcl_mw: float
    replay_score: float
    topology_mismatch_count: int
    wls_converged: bool = False
    wls_bad_data_detected: bool = False
    wls_chi2: float = 0.0
    estimated_buses: dict[str, dict[str, float]] = field(default_factory=dict)
    affected_assets: list[str] = field(default_factory=list)
    evidence: list[str] = field(default_factory=list)
    command_decisions: list[CommandDecision] = field(default_factory=list)
    bus_kcl_mw: dict[str, float] = field(default_factory=dict)
    line_max_z: dict[str, float] = field(default_factory=dict)
    trusted_meter_z: float = 0.0


class HybridPhysicsAnomalyDetector:
    """Combines AC physics residuals, command physics guard, and an IsolationForest model."""

    def __init__(self, random_state: int = 42, run_wls: bool = True):
        self.physics = PhysicsResidualDetector(run_wls=run_wls)
        self.scaler = StandardScaler()
        self.model = IsolationForest(
            n_estimators=120,
            contamination=0.005,
            random_state=random_state,
        )
        self.ml_threshold: float = 0.0
        self.is_fitted: bool = False
        self._recent_replay_ticks: int = 0
        self._recent_rogue_ticks: int = 0
        self._prev_obs: GridSnapshot | None = None

    def reset_runtime_state(self) -> None:
        self.physics.reset()
        self._recent_replay_ticks = 0
        self._recent_rogue_ticks = 0
        self._prev_obs = None

    @staticmethod
    def _temporal_features(obs: GridSnapshot, prev_obs: GridSnapshot | None) -> list[float]:
        """Compute temporal rate-of-change features (dV, dP, power-factor drift) across ticks."""
        if prev_obs is None:
            return [0.0, 0.0, 0.0]

        max_dv = 0.0
        for bid, bm in obs.buses.items():
            pbm = prev_obs.buses.get(bid)
            if pbm is not None and bm.energized and pbm.energized:
                max_dv = max(max_dv, abs(bm.vm_pu - pbm.vm_pu))

        max_dp = 0.0
        max_dpf = 0.0
        for lid, lm in obs.lines.items():
            plm = prev_obs.lines.get(lid)
            if plm is not None and lm.closed and plm.closed:
                max_dp = max(max_dp, abs(lm.p_from_mw - plm.p_from_mw))
                s_now = math.hypot(lm.p_from_mw, lm.q_from_mvar)
                s_prev = math.hypot(plm.p_from_mw, plm.q_from_mvar)
                if s_now > 0.1 and s_prev > 0.1:
                    pf_now = abs(lm.p_from_mw) / s_now
                    pf_prev = abs(plm.p_from_mw) / s_prev
                    max_dpf = max(max_dpf, abs(pf_now - pf_prev))

        return [max_dv, max_dp, max_dpf]

    def fit_clean_baseline(self, num_ticks: int = 360, seed: int = 777) -> None:
        """Train IsolationForest strictly on clean diurnal grid physics (zero attack data)."""
        twin = MoldovaFeederTwin(seed=seed)
        temp_phys = PhysicsResidualDetector(run_wls=False)
        features: list[list[float]] = []
        prev_noisy: GridSnapshot | None = None

        for tick in range(num_ticks):
            sim_hour = (tick * (SETTINGS.sim_dt_minutes / 60.0)) % 24.0
            truth, _ = twin.step(tick=tick, sim_hour=sim_hour)
            noisy = twin.add_sensor_noise(truth)
            rep = temp_phys.evaluate_residuals(noisy)
            temp_feats = self._temporal_features(noisy, prev_noisy)
            prev_noisy = noisy
            # Warmup first 3 ticks for replay & temporal history
            if tick >= 3:
                features.append(rep.feature_vector + temp_feats)

        X = np.array(features, dtype=float)
        X_scaled = self.scaler.fit_transform(X)
        self.model.fit(X_scaled)
        # sklearn decision_function: higher = more normal, negative = anomaly.
        # We negate it so higher ml_anomaly_score = more anomalous.
        train_scores = -self.model.decision_function(X_scaled)
        # Set threshold at 99.6th percentile + safety margin so clean FPR stays < 1.5%
        self.ml_threshold = float(np.percentile(train_scores, 99.6) + 0.06)
        self.is_fitted = True

    def detect(
        self,
        obs: GridSnapshot,
        commands: list[ControlCommandFrame],
        defense_armed: bool = True,
        mode: Literal["hybrid", "physics_only", "ml_only"] = "hybrid",
        z_threshold_override: float | None = None,
        ml_threshold_override: float | None = None,
    ) -> DetectionResult:
        if not self.is_fitted:
            self.fit_clean_baseline()

        rep: PhysicsResidualReport = self.physics.evaluate_residuals(obs)
        temp_feats = self._temporal_features(obs, self._prev_obs)
        self._prev_obs = obs

        cmd_decisions, rogue_detected, cmd_evidence = self.physics.evaluate_commands(
            tick=obs.tick,
            obs=obs,
            commands=commands,
            defense_armed=defense_armed,
            rep=rep,
        )

        X = np.array([rep.feature_vector + temp_feats], dtype=float)
        X_scaled = self.scaler.transform(X)
        ml_score = float(-self.model.decision_function(X_scaled)[0])

        z_thresh = z_threshold_override if z_threshold_override is not None else SETTINGS.z_threshold
        ml_thresh = ml_threshold_override if ml_threshold_override is not None else self.ml_threshold

        # Physics composite score (normalized around 1.0 = alert boundary)
        z_ratio = rep.max_z_score / z_thresh
        chi_ratio = rep.chi2_stat / SETTINGS.chi2_alert_threshold
        kcl_ratio = rep.max_kcl_mw / SETTINGS.kcl_mw_threshold
        physics_score = float(
            max(
                z_ratio,
                chi_ratio,
                kcl_ratio,
                1.5 * rep.replay_score,
                1.4 * rep.topology_mismatch_count,
                1.8 if rogue_detected else 0.0,
            )
        )

        replay_hit = rep.replay_score >= 0.50 or rep.frozen_detected
        if replay_hit:
            self._recent_replay_ticks = 3
        elif self._recent_replay_ticks > 0:
            self._recent_replay_ticks -= 1

        if rogue_detected:
            self._recent_rogue_ticks = 3
        elif self._recent_rogue_ticks > 0:
            self._recent_rogue_ticks -= 1

        physics_fdi_hit = (
            rep.max_z_score >= z_thresh
            or rep.chi2_stat >= SETTINGS.chi2_alert_threshold
            or rep.max_kcl_mw >= SETTINGS.kcl_mw_threshold
            or rep.topology_mismatch_count > 0
        )
        ml_hit = ml_score >= ml_thresh

        if mode == "physics_only":
            fdi_hit = physics_fdi_hit
            is_alert = bool(rogue_detected or replay_hit or fdi_hit)
        elif mode == "ml_only":
            fdi_hit = ml_hit
            is_alert = bool(ml_hit)
        else:
            fdi_hit = physics_fdi_hit or (ml_hit and rep.max_z_score >= 2.8)
            is_alert = bool(rogue_detected or replay_hit or fdi_hit)

        # Classify dominant attack type purely from physical signatures
        if (rogue_detected and (replay_hit or fdi_hit)) or (
            self._recent_rogue_ticks > 0 and self._recent_replay_ticks > 0
        ):
            predicted = AttackType.COORDINATED_BLIND_TRIP
        elif rogue_detected:
            predicted = AttackType.ROGUE_BREAKER_CMD
        elif replay_hit:
            predicted = AttackType.REPLAY_TELEMETRY
        elif fdi_hit:
            predicted = AttackType.FDI_MEASUREMENT
        else:
            predicted = AttackType.NONE

        if predicted in (AttackType.COORDINATED_BLIND_TRIP, AttackType.ROGUE_BREAKER_CMD):
            severity = "critical"
        elif is_alert:
            severity = "critical" if physics_score >= 1.4 else "warning"
        elif rep.chi2_stat >= SETTINGS.chi2_warn_threshold:
            severity = "warning"
        else:
            severity = "normal"

        confidence = float(np.clip(0.55 + 0.35 * min(1.3, physics_score - 0.5), 0.0, 0.99)) if is_alert else float(
            np.clip(0.15 * physics_score, 0.0, 0.45)
        )

        all_evidence = list(cmd_evidence) + list(rep.evidence)
        if ml_score >= self.ml_threshold and is_alert:
            all_evidence.append(
                f"IsolationForest anomaly score {ml_score:.3f} exceeds baseline threshold {self.ml_threshold:.3f}"
            )

        affected = set(rep.suspect_assets)
        for d in cmd_decisions:
            if d.decision == "BLOCK" or (rogue_detected and not d.physical_fault_present):
                affected.add(d.breaker_id)

        return DetectionResult(
            tick=obs.tick,
            is_alert=is_alert,
            severity=severity,
            confidence=confidence,
            predicted_attack=predicted,
            physics_score=round(physics_score, 4),
            ml_anomaly_score=round(ml_score, 4),
            chi2_stat=round(rep.chi2_stat, 3),
            max_z_score=round(rep.max_z_score, 3),
            max_kcl_mw=round(rep.max_kcl_mw, 4),
            replay_score=round(rep.replay_score, 3),
            topology_mismatch_count=rep.topology_mismatch_count,
            wls_converged=rep.wls_converged,
            wls_bad_data_detected=rep.wls_bad_data_detected,
            wls_chi2=rep.wls_chi2,
            estimated_buses=rep.estimated_buses,
            affected_assets=sorted(affected),
            evidence=all_evidence[:10],
            command_decisions=cmd_decisions,
            bus_kcl_mw=rep.bus_kcl_mw,
            line_max_z=rep.line_max_z,
            trusted_meter_z=rep.trusted_meter_z,
        )
