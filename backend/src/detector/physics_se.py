"""Physics-based state-estimation residual & command verification detector.

Zero knowledge of any attack implementations: inspects only static Moldova feeder
parameters (R, X, I_max, bus-branch incidence), IEC-104 wire telemetry frames, and
pending C_SC_NA_1 control commands.
"""

from __future__ import annotations

import math
from collections import deque
from dataclasses import dataclass, field

import numpy as np

from src.config import SETTINGS
from src.grid.moldova_feeder import GridSnapshot
from src.grid.topology_meta import BUSES, LINES, LINE_BY_BREAKER
from src.telemetry.iec104 import ControlCommandFrame


@dataclass
class CommandDecision:
    breaker_id: str
    command: str
    decision: str  # "ALLOW" | "BLOCK"
    reason: str
    physical_fault_present: bool
    source_host: str
    operator_id: str


@dataclass
class PhysicsResidualReport:
    chi2_stat: float
    max_z_score: float
    max_s_residual_z: float
    max_vdrop_residual_z: float
    max_kcl_mw: float
    max_kcl_z: float
    max_loss_residual_z: float
    topology_mismatch_count: int
    replay_score: float
    frozen_detected: bool
    replayed_rtus: list[str] = field(default_factory=list)
    suspect_assets: list[str] = field(default_factory=list)
    evidence: list[str] = field(default_factory=list)
    feature_vector: list[float] = field(default_factory=list)
    bus_kcl_mw: dict[str, float] = field(default_factory=dict)
    line_max_z: dict[str, float] = field(default_factory=dict)


class PhysicsResidualDetector:
    """Evaluates AC power-flow physical invariants and temporal noise signatures."""

    def __init__(self, history_window: int = 120):
        self.history_window = history_window
        self._rtu_history: dict[str, deque[np.ndarray]] = {}
        self._rtu_sigma: dict[str, np.ndarray] = {}
        self._recent_open_command_ticks: deque[int] = deque(maxlen=12)
        self._sbo_selected: dict[str, tuple[int, str, str]] = {}
        self._build_rtu_schemas()

    def reset(self) -> None:
        self._rtu_history.clear()
        self._recent_open_command_ticks.clear()
        self._sbo_selected.clear()

    def _build_rtu_schemas(self) -> None:
        """Group measurable channels by RTU for per-RTU replay checks."""
        rtus = sorted({b.rtu_id for b in BUSES} | {l.rtu_id for l in LINES})
        for rtu in rtus:
            sigmas: list[float] = []
            for b in BUSES:
                if b.rtu_id == rtu:
                    sigmas.extend([
                        SETTINGS.sigma_vm_pu,
                        SETTINGS.sigma_p_mw * 0.6,
                        SETTINGS.sigma_q_mvar * 0.6,
                    ])
            for l in LINES:
                if l.rtu_id == rtu:
                    sigmas.extend([
                        SETTINGS.sigma_p_mw,
                        SETTINGS.sigma_q_mvar,
                        SETTINGS.sigma_p_mw,
                        SETTINGS.sigma_q_mvar,
                        SETTINGS.sigma_i_ka,
                    ])
            if rtu == "RTU-SUB":
                sigmas.extend([SETTINGS.sigma_p_mw * 1.2, SETTINGS.sigma_q_mvar * 1.2])
            self._rtu_sigma[rtu] = np.array(sigmas, dtype=float)

    def _extract_rtu_vector(self, obs: GridSnapshot, rtu: str) -> np.ndarray:
        vals: list[float] = []
        for b in BUSES:
            if b.rtu_id == rtu:
                bm = obs.buses[b.bus_id]
                vals.extend([bm.vm_pu, bm.p_load_mw, bm.q_load_mvar])
        for l in LINES:
            if l.rtu_id == rtu:
                lm = obs.lines[l.line_id]
                vals.extend([lm.p_from_mw, lm.q_from_mvar, lm.p_to_mw, lm.q_to_mvar, lm.i_from_ka])
        if rtu == "RTU-SUB":
            vals.extend([obs.trafo_total_p_mw, obs.trafo_total_q_mvar])
        return np.array(vals, dtype=float)

    def evaluate_residuals(self, obs: GridSnapshot) -> PhysicsResidualReport:
        z_squares: list[float] = []
        max_z = 0.0
        max_s_z = 0.0
        max_vd_z = 0.0
        max_loss_z = 0.0
        max_kcl_mw = 0.0
        max_kcl_z = 0.0
        topo_mismatches = 0
        suspect_assets: set[str] = set()
        evidence: list[str] = []
        bus_kcl_mw_map: dict[str, float] = {}
        line_max_z_map: dict[str, float] = {}

        # 1. Branch-level AC physics residuals
        for lmeta in LINES:
            lm = obs.lines[lmeta.line_id]
            b_from = obs.buses[lmeta.from_bus]
            b_to = obs.buses[lmeta.to_bus]
            cb_closed = obs.breakers.get(lmeta.breaker_id, lm.closed)
            line_max_z_map[lmeta.line_id] = 0.0

            # Topology / breaker state consistency
            if not cb_closed and (abs(lm.i_from_ka) > 0.025 or abs(lm.p_from_mw) > 0.08):
                topo_mismatches += 1
                suspect_assets.add(lmeta.breaker_id)
                evidence.append(
                    f"Breaker {lmeta.breaker_id} reports OPEN while line {lmeta.line_id} carries {lm.p_from_mw:.2f} MW"
                )
            elif cb_closed and b_from.vm_pu > 0.70 and b_to.vm_pu < 0.25:
                topo_mismatches += 1
                suspect_assets.add(lmeta.breaker_id)
                evidence.append(
                    f"Breaker {lmeta.breaker_id} reports CLOSED while downstream {lmeta.to_bus} is de-energized"
                )

            if not cb_closed or not b_from.energized or not b_to.energized or lm.i_from_ka < 0.008:
                continue

            # 1a. Apparent power residual: |sqrt(P^2 + Q^2) - sqrt(3) * V_kv * I_ka|
            s_pq = math.hypot(lm.p_from_mw, lm.q_from_mvar)
            s_vi = math.sqrt(3.0) * max(0.1, b_from.vm_kv) * lm.i_from_ka
            sigma_s = math.hypot(SETTINGS.sigma_p_mw, SETTINGS.sigma_q_mvar) + math.sqrt(3.0) * 10.0 * SETTINGS.sigma_i_ka
            z_s = abs(s_pq - s_vi) / max(0.035, sigma_s)
            z_squares.append(z_s ** 2)
            max_s_z = max(max_s_z, z_s)
            max_z = max(max_z, z_s)
            if z_s > SETTINGS.z_threshold:
                suspect_assets.add(lmeta.line_id)
                evidence.append(
                    f"Apparent power mismatch on {lmeta.line_id}: S(P,Q)={s_pq:.2f} MVA vs S(V,I)={s_vi:.2f} MVA (z={z_s:.1f})"
                )

            # 1b. Linearized AC voltage-drop Ohm's law residual
            r_ohm = lmeta.r_ohm_per_km * lmeta.length_km
            x_ohm = lmeta.x_ohm_per_km * lmeta.length_km
            p_mid = 0.5 * (lm.p_from_mw - lm.p_to_mw)
            q_mid = 0.5 * (lm.q_from_mvar - lm.q_to_mvar)
            v_ll_kv = max(1.0, b_from.vm_kv)
            dv_expected_pu = ((p_mid * r_ohm + q_mid * x_ohm) / v_ll_kv) / 10.0
            dv_observed_pu = b_from.vm_pu - b_to.vm_pu
            sigma_dv_pu = math.sqrt(2.0) * SETTINGS.sigma_vm_pu * 1.15
            z_vd = abs(dv_observed_pu - dv_expected_pu) / sigma_dv_pu
            z_squares.append(z_vd ** 2)
            max_vd_z = max(max_vd_z, z_vd)
            max_z = max(max_z, z_vd)
            if z_vd > SETTINGS.z_threshold:
                suspect_assets.update([lmeta.line_id, lmeta.to_bus])
                evidence.append(
                    f"Ohm's law dV mismatch on {lmeta.line_id}: obs={dv_observed_pu:.4f} pu vs exp={dv_expected_pu:.4f} pu (z={z_vd:.1f})"
                )

            # 1c. Line I^2 R loss consistency
            p_loss_obs = lm.p_from_mw + lm.p_to_mw
            p_loss_exp = 3.0 * (lm.i_from_ka ** 2) * r_ohm
            sigma_loss = math.sqrt(2.0) * SETTINGS.sigma_p_mw * 1.25
            z_loss = abs(p_loss_obs - p_loss_exp) / sigma_loss
            z_squares.append(z_loss ** 2)
            max_loss_z = max(max_loss_z, z_loss)
            max_z = max(max_z, z_loss)
            line_max_z_map[lmeta.line_id] = round(max(z_s, z_vd, z_loss), 3)
            if z_loss > SETTINGS.z_threshold:
                suspect_assets.add(lmeta.line_id)
                evidence.append(
                    f"Branch loss mismatch on {lmeta.line_id}: P_from+P_to={p_loss_obs:.3f} MW vs I^2R={p_loss_exp:.3f} MW (z={z_loss:.1f})"
                )

        # 2. Bus KCL active & reactive power balance residuals (all 10 kV buses)
        for bmeta in BUSES:
            if bmeta.vn_kv != 10.0:
                continue
            bm = obs.buses[bmeta.bus_id]
            if not bm.energized:
                bus_kcl_mw_map[bmeta.bus_id] = 0.0
                continue

            trafo_p = obs.trafo_total_p_mw if bmeta.bus_id == "B1_10kV_Chisinau_Est" else 0.0
            trafo_q = obs.trafo_total_q_mvar if bmeta.bus_id == "B1_10kV_Chisinau_Est" else 0.0

            line_net_p = 0.0
            line_net_q = 0.0
            incident_count = 0
            for lmeta in LINES:
                lm = obs.lines[lmeta.line_id]
                if not obs.breakers.get(lmeta.breaker_id, lm.closed):
                    continue
                if lmeta.from_bus == bmeta.bus_id:
                    line_net_p -= lm.p_from_mw
                    line_net_q -= lm.q_from_mvar
                    incident_count += 1
                elif lmeta.to_bus == bmeta.bus_id:
                    line_net_p -= lm.p_to_mw
                    line_net_q -= lm.q_to_mvar
                    incident_count += 1

            kcl_p = trafo_p + bm.p_gen_mw - bm.p_load_mw + line_net_p
            kcl_q = trafo_q - bm.q_load_mvar + line_net_q
            # Shunt cable charging capacitance on 10kV lines contributes ~0.04 MVAr per line
            sigma_kcl_p = max(0.04, SETTINGS.sigma_p_mw * math.sqrt(max(1, incident_count) + 1.5))
            sigma_kcl_q = max(0.055, SETTINGS.sigma_q_mvar * math.sqrt(max(1, incident_count) + 2.5))

            z_kp = abs(kcl_p) / sigma_kcl_p
            z_kq = abs(kcl_q) / sigma_kcl_q
            z_k = max(z_kp, z_kq)
            z_squares.append(z_kp ** 2)
            bus_kcl_mw_map[bmeta.bus_id] = round(kcl_p, 4)
            max_kcl_mw = max(max_kcl_mw, abs(kcl_p))
            max_kcl_z = max(max_kcl_z, z_k)
            max_z = max(max_z, z_k)

            if abs(kcl_p) > SETTINGS.kcl_mw_threshold or z_kp > SETTINGS.z_threshold:
                suspect_assets.add(bmeta.bus_id)
                evidence.append(
                    f"KCL imbalance at {bmeta.bus_id}: dP={kcl_p:+.3f} MW (z={z_kp:.1f})"
                )

        # 3. Per-RTU Temporal Replay & Frozen Frame Analysis
        replay_score = 0.0
        frozen_detected = False
        replayed_rtus: list[str] = []
        pending_rtu_vecs: dict[str, tuple[deque[np.ndarray], np.ndarray]] = {}

        for rtu, sigma_vec in self._rtu_sigma.items():
            vec = self._extract_rtu_vector(obs, rtu)
            hist = self._rtu_history.setdefault(rtu, deque(maxlen=self.history_window))
            active_mask = np.abs(vec) > 0.01

            if len(hist) >= 1 and int(active_mask.sum()) >= 4:
                # Check frozen frame (t vs t-1)
                max_diff = float(np.max(np.abs(vec[active_mask] - hist[-1][active_mask])))
                if max_diff < 1e-4:
                    frozen_detected = True
                    replay_score = max(replay_score, 1.0)
                    replayed_rtus.append(rtu)
                    suspect_assets.add(rtu)
                    evidence.append(f"Frozen telemetry frame on {rtu} (delta={max_diff:.2e})")

                # Check historical replay match against k >= 1 past frames (requires >= 6 active channels
                # so low-DOF substation buses don't match within random noise)
                if rtu not in replayed_rtus and int(active_mask.sum()) >= 6:
                    best_match_norm = 999.0
                    best_lag = 0
                    # Check all past frames in history
                    for lag_idx, past_vec in enumerate(hist):
                        norm_diffs = np.abs(vec[active_mask] - past_vec[active_mask]) / sigma_vec[active_mask]
                        mean_norm = float(np.mean(norm_diffs))
                        if mean_norm < best_match_norm:
                            best_match_norm = mean_norm
                            best_lag = len(hist) - lag_idx

                    if best_match_norm < SETTINGS.replay_sigma_tol:
                        # Convert into [0..1] replay confidence score
                        score = float(np.clip(1.0 - (best_match_norm / SETTINGS.replay_sigma_tol), 0.5, 1.0))
                        replay_score = max(replay_score, score)
                        replayed_rtus.append(rtu)
                        suspect_assets.add(rtu)
                        evidence.append(
                            f"Telemetry replay match on {rtu}: matches t-{best_lag} within {best_match_norm:.3f} sigma"
                        )

            pending_rtu_vecs[rtu] = (hist, vec)

        chi2_stat = float(sum(z_squares))
        # Prevent history pollution: only archive frames that are neither replayed nor FDI-corrupted
        if max_z < SETTINGS.z_threshold and max_kcl_mw < SETTINGS.kcl_mw_threshold and topo_mismatches == 0:
            for rtu, (hist, vec) in pending_rtu_vecs.items():
                if rtu not in replayed_rtus:
                    hist.append(vec)
        # Deduplicate evidence preserving order
        seen_ev: set[str] = set()
        unique_evidence = []
        for ev in evidence:
            if ev not in seen_ev:
                seen_ev.add(ev)
                unique_evidence.append(ev)

        feature_vector = [
            chi2_stat,
            max_z,
            max_s_z,
            max_vd_z,
            max_loss_z,
            max_kcl_mw,
            max_kcl_z,
            float(topo_mismatches),
            replay_score,
        ]

        return PhysicsResidualReport(
            chi2_stat=chi2_stat,
            max_z_score=max_z,
            max_s_residual_z=max_s_z,
            max_vdrop_residual_z=max_vd_z,
            max_kcl_mw=max_kcl_mw,
            max_kcl_z=max_kcl_z,
            max_loss_residual_z=max_loss_z,
            topology_mismatch_count=topo_mismatches,
            replay_score=replay_score,
            frozen_detected=frozen_detected,
            replayed_rtus=replayed_rtus,
            suspect_assets=sorted(suspect_assets),
            evidence=unique_evidence[:10],
            feature_vector=feature_vector,
            bus_kcl_mw=bus_kcl_mw_map,
            line_max_z=line_max_z_map,
        )

    def evaluate_commands(
        self,
        tick: int,
        obs: GridSnapshot,
        commands: list[ControlCommandFrame],
        defense_armed: bool,
        rep: PhysicsResidualReport | None = None,
    ) -> tuple[list[CommandDecision], bool, list[str]]:
        """Verify incoming C_SC_NA_1 breaker commands against physical grid conditions."""
        decisions: list[CommandDecision] = []
        rogue_detected = False
        evidence: list[str] = []

        open_cmds_this_tick = [
            c for c in commands if c.command == "OPEN" and c.qualifier == "EXECUTE"
        ]
        for _ in open_cmds_this_tick:
            self._recent_open_command_ticks.append(tick)

        recent_burst = sum(1 for t in self._recent_open_command_ticks if (tick - t) <= 2)

        for cmd in commands:
            # IEC-104 Select-Before-Operate (SBO) SELECT phase
            if cmd.qualifier == "SELECT":
                if cmd.cot != 6:
                    rogue_detected = True
                    reason = f"IEC-104 SBO SELECT on {cmd.breaker_id} rejected: invalid COT={cmd.cot} (expected 6)"
                    evidence.append(reason)
                    decisions.append(
                        CommandDecision(
                            breaker_id=cmd.breaker_id,
                            command=f"SELECT:{cmd.command}",
                            decision="BLOCK" if defense_armed else "ALLOW",
                            reason=reason,
                            physical_fault_present=False,
                            source_host=cmd.source_host,
                            operator_id=cmd.operator_id,
                        )
                    )
                else:
                    self._sbo_selected[cmd.breaker_id] = (tick, cmd.source_host, cmd.operator_id)
                    decisions.append(
                        CommandDecision(
                            breaker_id=cmd.breaker_id,
                            command=f"SELECT:{cmd.command}",
                            decision="ALLOW",
                            reason=f"IEC-104 SBO SELECT confirmed (COT=7) for {cmd.breaker_id}",
                            physical_fault_present=False,
                            source_host=cmd.source_host,
                            operator_id=cmd.operator_id,
                        )
                    )
                continue

            # Check whether a valid prior SELECT handshake exists for EXECUTE commands
            sel_rec = self._sbo_selected.pop(cmd.breaker_id, None)
            sbo_valid = (
                sel_rec is not None
                and (tick - sel_rec[0]) <= 2
                and sel_rec[1] == cmd.source_host
                and sel_rec[2] == cmd.operator_id
                and cmd.cot == 6
            )

            if cmd.command == "CLOSE":
                decisions.append(
                    CommandDecision(
                        breaker_id=cmd.breaker_id,
                        command=cmd.command,
                        decision="ALLOW",
                        reason="Restoration / CLOSE command permitted",
                        physical_fault_present=False,
                        source_host=cmd.source_host,
                        operator_id=cmd.operator_id,
                    )
                )
                continue

            # OPEN command check: requires EITHER explicit maintenance authorization OR verified physical fault
            lmeta = LINE_BY_BREAKER.get(cmd.breaker_id)
            physical_fault = False
            fault_detail = "no overcurrent or voltage fault observed"

            if lmeta is not None:
                lm = obs.lines[lmeta.line_id]
                b_from = obs.buses[lmeta.from_bus]
                b_to = obs.buses[lmeta.to_bus]
                telemetry_trusted = rep is None or (
                    lmeta.line_id not in rep.suspect_assets
                    and lmeta.from_bus not in rep.suspect_assets
                    and lmeta.to_bus not in rep.suspect_assets
                    and lmeta.rtu_id not in rep.replayed_rtus
                )
                raw_fault = False
                if lm.loading_percent >= SETTINGS.overload_fault_loading_pct:
                    raw_fault = True
                    fault_detail = f"line loading {lm.loading_percent:.1f}% >= {SETTINGS.overload_fault_loading_pct:.0f}%"
                elif b_to.energized and (
                    b_to.vm_pu <= SETTINGS.voltage_fault_low_pu or b_to.vm_pu >= SETTINGS.voltage_fault_high_pu
                ):
                    raw_fault = True
                    fault_detail = f"downstream bus voltage fault ({b_to.vm_pu:.3f} pu)"
                elif b_from.energized and b_from.vm_pu <= SETTINGS.voltage_fault_low_pu:
                    raw_fault = True
                    fault_detail = f"upstream bus undervoltage ({b_from.vm_pu:.3f} pu)"

                if raw_fault and telemetry_trusted:
                    physical_fault = True
                elif raw_fault and not telemetry_trusted:
                    physical_fault = False
                    fault_detail = f"spoofed fault rejected ({fault_detail} failed physics consistency check)"

            # Multi-breaker rapid burst without fault is always treated as rogue coordinated attack
            is_authorized = bool(cmd.maintenance_authorized) and recent_burst <= 1

            if physical_fault:
                decisions.append(
                    CommandDecision(
                        breaker_id=cmd.breaker_id,
                        command=cmd.command,
                        decision="ALLOW",
                        reason=f"Legitimate protection trip verified ({fault_detail})",
                        physical_fault_present=True,
                        source_host=cmd.source_host,
                        operator_id=cmd.operator_id,
                    )
                )
            elif is_authorized:
                decisions.append(
                    CommandDecision(
                        breaker_id=cmd.breaker_id,
                        command=cmd.command,
                        decision="ALLOW",
                        reason=f"Maintenance-authorized switching by {cmd.operator_id}",
                        physical_fault_present=False,
                        source_host=cmd.source_host,
                        operator_id=cmd.operator_id,
                    )
                )
            else:
                rogue_detected = True
                action_str = "BLOCK" if defense_armed else "ALLOW"
                sbo_note = "" if sbo_valid else "; IEC-104 SBO violation (direct EXECUTE without prior SELECT)"
                reason = (
                    f"Rogue OPEN on {cmd.breaker_id} from {cmd.source_host}: {fault_detail}, "
                    f"maintenance_authorized={cmd.maintenance_authorized}{sbo_note}"
                )
                evidence.append(reason)
                decisions.append(
                    CommandDecision(
                        breaker_id=cmd.breaker_id,
                        command=cmd.command,
                        decision=action_str,
                        reason=reason,
                        physical_fault_present=False,
                        source_host=cmd.source_host,
                        operator_id=cmd.operator_id,
                    )
                )

        return decisions, rogue_detected, evidence
