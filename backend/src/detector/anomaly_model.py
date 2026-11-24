"""Hybrid Physics State-Estimation Residual + IsolationForest Anomaly Detector."""

from __future__ import annotations

from dataclasses import dataclass, field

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
    affected_assets: list[str] = field(default_factory=list)
    evidence: list[str] = field(default_factory=list)
    command_decisions: list[CommandDecision] = field(default_factory=list)
    bus_kcl_mw: dict[str, float] = field(default_factory=dict)
    line_max_z: dict[str, float] = field(default_factory=dict)


class HybridPhysicsAnomalyDetector:
    """Combines AC physics residuals, command physics guard, and an IsolationForest model."""

    def __init__(self, random_state: int = 42):
        self.physics = PhysicsResidualDetector()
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

    def reset_runtime_state(self) -> None:
        self.physics.reset()
        self._recent_replay_ticks = 0
        self._recent_rogue_ticks = 0

    def fit_clean_baseline(self, num_ticks: int = 360, seed: int = 777) -> None:
        """Train IsolationForest strictly on clean diurnal grid physics (zero attack data)."""
        twin = MoldovaFeederTwin(seed=seed)
        temp_phys = PhysicsResidualDetector()
        features: list[list[float]] = []

        for tick in range(num_ticks):
            sim_hour = (tick * (SETTINGS.sim_dt_minutes / 60.0)) % 24.0
            truth, _ = twin.step(tick=tick, sim_hour=sim_hour)
            noisy = twin.add_sensor_noise(truth)
            rep = temp_phys.evaluate_residuals(noisy)
            # Warmup first 3 ticks for replay history
            if tick >= 3:
                features.append(rep.feature_vector)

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
    ) -> DetectionResult:
        if not self.is_fitted:
            self.fit_clean_baseline()

        rep: PhysicsResidualReport = self.physics.evaluate_residuals(obs)
        cmd_decisions, rogue_detected, cmd_evidence = self.physics.evaluate_commands(
            tick=obs.tick,
            obs=obs,
            commands=commands,
            defense_armed=defense_armed,
            rep=rep,
        )

        X = np.array([rep.feature_vector], dtype=float)
        X_scaled = self.scaler.transform(X)
        ml_score = float(-self.model.decision_function(X_scaled)[0])

        # Physics composite score (normalized around 1.0 = alert boundary)
        z_ratio = rep.max_z_score / SETTINGS.z_threshold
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

        fdi_hit = (
            rep.max_z_score >= SETTINGS.z_threshold
            or rep.chi2_stat >= SETTINGS.chi2_alert_threshold
            or rep.max_kcl_mw >= SETTINGS.kcl_mw_threshold
            or rep.topology_mismatch_count > 0
            or (ml_score >= self.ml_threshold and rep.max_z_score >= 2.8)
        )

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
            affected_assets=sorted(affected),
            evidence=all_evidence[:10],
            command_decisions=cmd_decisions,
            bus_kcl_mw=rep.bus_kcl_mw,
            line_max_z=rep.line_max_z,
        )
