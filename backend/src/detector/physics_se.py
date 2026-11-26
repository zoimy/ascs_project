"""Physics-based state-estimation residual & command verification detector.

Zero knowledge of any attack implementations: inspects only static Moldova feeder
parameters (R, X, I_max, bus-branch incidence), IEC-104 wire telemetry frames, and
pending C_SC_NA_1 control commands.
"""

from __future__ import annotations

import logging
import math
from collections import deque
from dataclasses import dataclass, field

import numpy as np
import pandapower as pp
import pandapower.estimation as pp_est
from scipy.stats import chi2 as chi2_dist

from src.config import SETTINGS
from src.grid.moldova_feeder import GridSnapshot
from src.grid.topology_meta import BUSES, LINES, LINE_BY_BREAKER
from src.telemetry.iec104 import ControlCommandFrame

logger = logging.getLogger(__name__)


@dataclass
class CommandDecision:
    breaker_id: str
    command: str
    decision: str  # "ALLOW" | "BLOCK"
    reason: str
    physical_fault_present: bool
    source_host: str
    operator_id: str


@dataclass(frozen=True)
class WorkOrder:
    """Switching permit issued out-of-band (work-management system / operator console).

    This is the defender's source of truth for authorization. The
    `maintenance_authorized` bit inside a C_SC_NA_1 frame travels on the same wire
    an attacker controls, so it is never trusted on its own.
    """

    breaker_id: str
    operator_id: str
    source_host: str
    valid_from_tick: int
    valid_to_tick: int

    def matches(self, cmd: ControlCommandFrame, tick: int) -> bool:
        return (
            self.breaker_id == cmd.breaker_id
            and self.operator_id == cmd.operator_id
            and self.source_host == cmd.source_host
            and self.valid_from_tick <= tick <= self.valid_to_tick
        )


# Ticks after a verified protection trip during which a CLOSE needs a work order
FAULT_LOCKOUT_TICKS = 6


@dataclass
class WlsEstimationResult:
    converged: bool
    bad_data_detected: bool
    wls_chi2: float
    removed_measurements: int
    estimated_buses: dict[str, dict[str, float]] = field(default_factory=dict)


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
    wls_converged: bool = False
    wls_bad_data_detected: bool = False
    wls_chi2: float = 0.0
    estimated_buses: dict[str, dict[str, float]] = field(default_factory=dict)
    replayed_rtus: list[str] = field(default_factory=list)
    suspect_assets: list[str] = field(default_factory=list)
    evidence: list[str] = field(default_factory=list)
    feature_vector: list[float] = field(default_factory=list)
    bus_kcl_mw: dict[str, float] = field(default_factory=dict)
    line_max_z: dict[str, float] = field(default_factory=dict)
    trusted_meter_z: float = 0.0


class WlsStateEstimator:
    """Network-wide Weighted Least Squares AC state estimator using pandapower.estimation."""

    def __init__(self) -> None:
        self.net = self._build_static_network()
        self.bus_idx: dict[str, int] = {str(row["name"]): int(idx) for idx, row in self.net.bus.iterrows()}
        self.line_idx: dict[str, int] = {str(row["name"]): int(idx) for idx, row in self.net.line.iterrows()}
        self.switch_idx: dict[str, int] = {str(row["name"]): int(idx) for idx, row in self.net.switch.iterrows()}

    def _build_static_network(self) -> pp.pandapowerNet:
        net = pp.create_empty_network(sn_mva=25.0, f_hz=50.0, name="Chisinau_Est_WLS_Ref")
        bus_map: dict[str, int] = {}
        for b in BUSES:
            bus_map[b.bus_id] = pp.create_bus(net, vn_kv=b.vn_kv, name=b.bus_id)

        pp.create_ext_grid(
            net,
            bus=bus_map["B0_110kV_Moldelectrica"],
            vm_pu=1.015,
            va_degree=0.0,
            name="EXT_Moldelectrica_110kV",
        )
        for tid in ("T1_25MVA", "T2_25MVA"):
            pp.create_transformer_from_parameters(
                net,
                hv_bus=bus_map["B0_110kV_Moldelectrica"],
                lv_bus=bus_map["B1_10kV_Chisinau_Est"],
                sn_mva=25.0,
                vn_hv_kv=110.0,
                vn_lv_kv=10.0,
                vkr_percent=0.45,
                vk_percent=10.5,
                pfe_kw=20.0,
                i0_percent=0.07,
                shift_degree=0.0,
                tap_pos=0,
                name=tid,
            )
        for line in LINES:
            lidx = pp.create_line_from_parameters(
                net,
                from_bus=bus_map[line.from_bus],
                to_bus=bus_map[line.to_bus],
                length_km=line.length_km,
                r_ohm_per_km=line.r_ohm_per_km,
                x_ohm_per_km=line.x_ohm_per_km,
                c_nf_per_km=line.c_nf_per_km,
                max_i_ka=line.max_i_ka,
                name=line.line_id,
            )
            pp.create_switch(
                net,
                bus=bus_map[line.from_bus],
                element=lidx,
                et="l",
                closed=line.normally_closed,
                name=line.breaker_id,
            )
        return net

    def estimate(self, obs: GridSnapshot) -> WlsEstimationResult:
        """Run WLS AC state estimation with chi-squared bad-data detection and reconstruction."""
        for cb_id, sidx in self.switch_idx.items():
            self.net.switch.at[sidx, "closed"] = bool(obs.breakers.get(cb_id, True))

        # Reset measurement table cleanly for current tick
        self.net.measurement.drop(self.net.measurement.index, inplace=True)

        # Populate bus voltage & net injection measurements on energized buses
        for bmeta in BUSES:
            bm = obs.buses[bmeta.bus_id]
            if not bm.energized:
                continue
            bidx = self.bus_idx[bmeta.bus_id]
            pp.create_measurement(
                self.net, "v", "bus", bm.vm_pu, SETTINGS.sigma_vm_pu, bidx
            )
            if bmeta.vn_kv == 10.0 and bmeta.bus_id != "B1_10kV_Chisinau_Est":
                p_net = bm.p_load_mw - bm.p_gen_mw
                pp.create_measurement(
                    self.net, "p", "bus", p_net, max(0.02, SETTINGS.sigma_p_mw * 0.8), bidx
                )
                pp.create_measurement(
                    self.net, "q", "bus", bm.q_load_mvar, max(0.015, SETTINGS.sigma_q_mvar * 0.8), bidx
                )

        # Populate line power-flow and current measurements on closed energized lines
        for lmeta in LINES:
            lm = obs.lines[lmeta.line_id]
            cb_closed = obs.breakers.get(lmeta.breaker_id, lm.closed)
            b_from = obs.buses[lmeta.from_bus]
            b_to = obs.buses[lmeta.to_bus]
            if not cb_closed or not b_from.energized or not b_to.energized:
                continue
            lidx = self.line_idx[lmeta.line_id]
            pp.create_measurement(self.net, "p", "line", lm.p_from_mw, SETTINGS.sigma_p_mw, lidx, side="from")
            pp.create_measurement(self.net, "q", "line", lm.q_from_mvar, SETTINGS.sigma_q_mvar, lidx, side="from")
            pp.create_measurement(self.net, "p", "line", lm.p_to_mw, SETTINGS.sigma_p_mw, lidx, side="to")
            pp.create_measurement(self.net, "q", "line", lm.q_to_mvar, SETTINGS.sigma_q_mvar, lidx, side="to")
            if lm.i_from_ka > 0.005:
                pp.create_measurement(
                    self.net,
                    "i",
                    "line",
                    lm.i_from_ka * 1000.0,
                    SETTINGS.sigma_i_ka * 1000.0,
                    lidx,
                    side="from",
                )

        if len(self.net.measurement) < 6:
            return WlsEstimationResult(False, False, 0.0, 0, {})

        # pandapower's estimator raises a variety of exception types across versions
        # (e.g. AttributeError on internal solver state when the gain matrix is singular),
        # so any failure here degrades to "WLS unavailable" instead of crashing the detector.
        try:
            converged = bool(
                pp_est.estimate(
                    self.net,
                    algorithm="wls",
                    init="flat",
                )
            )
        except Exception as exc:  # noqa: BLE001 - third-party solver, see comment above
            logger.warning("WLS state estimation failed: %s", exc)
            return WlsEstimationResult(False, False, 0.0, 0, {})

        if not converged:
            return WlsEstimationResult(False, False, 0.0, 0, {})

        # Chi-squared bad-data test computed from the converged estimate above.
        # (pp_est.chi2_analysis re-runs the estimator and crashes on pandapower 3.x
        # when that second run fails, so the test is evaluated directly here.)
        wls_chi2 = self._compute_weighted_residual_sum()
        bad_data = wls_chi2 > self._chi2_critical_value()

        removed = 0
        if bad_data:
            before_count = len(self.net.measurement)
            try:
                pp_est.remove_bad_data(self.net, init="flat")
                removed = max(0, before_count - len(self.net.measurement))
            except Exception as exc:  # noqa: BLE001 - third-party solver
                logger.warning("WLS remove_bad_data failed: %s", exc)

        estimated_buses: dict[str, dict[str, float]] = {}
        if hasattr(self.net, "res_bus_est") and len(self.net.res_bus_est) > 0:
            for bmeta in BUSES:
                bidx = self.bus_idx[bmeta.bus_id]
                if bidx in self.net.res_bus_est.index:
                    vm = float(self.net.res_bus_est.at[bidx, "vm_pu"])
                    pm = float(self.net.res_bus_est.at[bidx, "p_mw"])
                    qm = float(self.net.res_bus_est.at[bidx, "q_mvar"])
                    if not (math.isnan(vm) or math.isnan(pm) or math.isnan(qm)):
                        estimated_buses[bmeta.bus_id] = {
                            "vm_pu": round(vm, 4),
                            "p_mw": round(pm, 4),
                            "q_mvar": round(qm, 4),
                        }

        return WlsEstimationResult(
            converged=True,
            bad_data_detected=bad_data,
            wls_chi2=round(wls_chi2, 3),
            removed_measurements=removed,
            estimated_buses=estimated_buses,
        )

    def _chi2_critical_value(self, prob_false: float = 0.05) -> float:
        """Critical J for the chi-squared test with dof = measurements - state variables.

        State variables are |V| and angle for every estimated bus, minus the slack angle.
        Returns +inf when the system has no redundancy, so no bad data is flagged.
        """
        n_buses = 0
        if hasattr(self.net, "res_bus_est") and len(self.net.res_bus_est) > 0:
            n_buses = int(self.net.res_bus_est["vm_pu"].notna().sum())
        dof = len(self.net.measurement) - (2 * n_buses - 1)
        if dof <= 0:
            return math.inf
        return float(chi2_dist.ppf(1.0 - prob_false, dof))

    def _compute_weighted_residual_sum(self) -> float:
        """Compute J(x_hat) = sum(((z_i - h_i(x_hat)) / sigma_i)^2) across measurements."""
        total = 0.0
        for _, row in self.net.measurement.iterrows():
            mtype = str(row["measurement_type"])
            etype = str(row["element_type"])
            elem = int(row["element"])
            z_val = float(row["value"])
            sigma = max(1e-6, float(row["std_dev"]))
            side = row.get("side")

            h_val: float | None = None
            if etype == "bus" and elem in self.net.res_bus_est.index:
                if mtype == "v":
                    h_val = float(self.net.res_bus_est.at[elem, "vm_pu"])
                elif mtype == "p":
                    h_val = float(self.net.res_bus_est.at[elem, "p_mw"])
                elif mtype == "q":
                    h_val = float(self.net.res_bus_est.at[elem, "q_mvar"])
            elif etype == "line" and elem in self.net.res_line_est.index:
                if mtype == "p":
                    col = "p_from_mw" if side == "from" else "p_to_mw"
                    h_val = float(self.net.res_line_est.at[elem, col])
                elif mtype == "q":
                    col = "q_from_mvar" if side == "from" else "q_to_mvar"
                    h_val = float(self.net.res_line_est.at[elem, col])
                elif mtype == "i":
                    col = "i_from_ka" if side == "from" else "i_to_ka"
                    h_val = float(self.net.res_line_est.at[elem, col]) * 1000.0

            if h_val is not None and not math.isnan(h_val):
                total += ((z_val - h_val) / sigma) ** 2
        return total


class PhysicsResidualDetector:
    """Evaluates AC power-flow physical invariants and temporal noise signatures."""

    def __init__(self, history_window: int = 120, run_wls: bool = True):
        self.history_window = history_window
        self.run_wls = run_wls
        self._wls = WlsStateEstimator() if run_wls else None
        self._rtu_history: dict[str, deque[np.ndarray]] = {}
        self._rtu_sigma: dict[str, np.ndarray] = {}
        self._recent_open_command_ticks: deque[int] = deque(maxlen=12)
        self._sbo_selected: dict[str, tuple[int, str, str]] = {}
        self._work_orders: list[WorkOrder] = []
        self._fault_trip_tick: dict[str, int] = {}
        self._trusted_meter: tuple[float, float] | None = None
        self._build_rtu_schemas()

    def reset(self) -> None:
        self._rtu_history.clear()
        self._recent_open_command_ticks.clear()
        self._sbo_selected.clear()
        self._work_orders.clear()
        self._fault_trip_tick.clear()
        self._trusted_meter = None

    def set_trusted_meter(self, p_mw: float, q_mvar: float) -> None:
        """Feed this tick's transformer-bank reading from the authenticated billing meter.

        This is the one measurement a model-aware attacker on the IEC-104 wire cannot
        forge. Without it, an adversary who owns the substation and feeder RTUs can
        report a fully self-consistent false state (stealthy FDI, `a = H c`).
        Consumed by the next `evaluate_residuals` call.
        """
        self._trusted_meter = (float(p_mw), float(q_mvar))

    def _trusted_meter_residual(self, obs: GridSnapshot) -> tuple[float, str | None]:
        """z-score of SCADA-reported transformer totals vs the trusted meter (0 if absent)."""
        reading, self._trusted_meter = self._trusted_meter, None
        if reading is None:
            return 0.0, None
        tm_p, tm_q = reading

        def sigma(value: float, scada_sigma: float) -> float:
            meter = SETTINGS.trusted_meter_rel_sigma * abs(value) + SETTINGS.trusted_meter_abs_sigma_mw
            return math.hypot(meter, scada_sigma)

        z_p = abs(obs.trafo_total_p_mw - tm_p) / sigma(tm_p, SETTINGS.sigma_p_mw * 1.2)
        z_q = abs(obs.trafo_total_q_mvar - tm_q) / sigma(tm_q, SETTINGS.sigma_q_mvar * 1.2)
        z = max(z_p, z_q)
        if z <= SETTINGS.z_threshold:
            return z, None
        return z, (
            f"Trusted meter mismatch at transformer bank: SCADA reports "
            f"{obs.trafo_total_p_mw:.2f} MW / {obs.trafo_total_q_mvar:.2f} MVAr, authenticated "
            f"billing meter reads {tm_p:.2f} MW / {tm_q:.2f} MVAr (z={z:.1f})"
        )

    def issue_work_order(self, order: WorkOrder) -> None:
        """Register a switching permit from the trusted (non-IEC-104) channel."""
        if order not in self._work_orders:
            self._work_orders.append(order)

    def _find_work_order(self, cmd: ControlCommandFrame, tick: int) -> WorkOrder | None:
        self._work_orders = [w for w in self._work_orders if w.valid_to_tick >= tick]
        return next((w for w in self._work_orders if w.matches(cmd, tick)), None)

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

        # 2b. Trusted-meter anchor: the only check a fully model-aware attacker cannot satisfy
        trusted_z, trusted_evidence = self._trusted_meter_residual(obs)
        if trusted_z > 0.0:
            z_squares.append(trusted_z ** 2)
            max_z = max(max_z, trusted_z)
        if trusted_evidence is not None:
            suspect_assets.add("TRAFO_BANK")
            evidence.insert(0, trusted_evidence)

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

        # 4. Network-wide pandapower WLS AC State Estimation & bad-data reconstruction
        wls_res = self._wls.estimate(obs) if self._wls is not None else WlsEstimationResult(False, False, 0.0, 0, {})
        if wls_res.converged and wls_res.bad_data_detected:
            evidence.append(
                f"WLS AC state estimation chi2 bad-data flag (J={wls_res.wls_chi2:.1f}, removed={wls_res.removed_measurements})"
            )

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
            trusted_meter_z=round(trusted_z, 3),
            topology_mismatch_count=topo_mismatches,
            replay_score=replay_score,
            frozen_detected=frozen_detected,
            wls_converged=wls_res.converged,
            wls_bad_data_detected=wls_res.bad_data_detected,
            wls_chi2=wls_res.wls_chi2,
            estimated_buses=wls_res.estimated_buses,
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

            work_order = self._find_work_order(cmd, tick)
            permitted = work_order is not None and sbo_valid
            forged_note = (
                "; frame claims maintenance_authorized=True but no matching work order exists"
                if cmd.maintenance_authorized and work_order is None
                else ""
            )
            sbo_note = "" if sbo_valid else "; IEC-104 SBO violation (direct EXECUTE without prior SELECT)"

            if cmd.command == "CLOSE":
                lmeta_c = LINE_BY_BREAKER.get(cmd.breaker_id)
                trip_tick = self._fault_trip_tick.get(cmd.breaker_id)
                in_lockout = trip_tick is not None and (tick - trip_tick) <= FAULT_LOCKOUT_TICKS
                close_reject: str | None = None
                if permitted:
                    close_reason = f"Work-order CLOSE by {cmd.operator_id} (permit + SBO verified)"
                elif lmeta_c is not None and not lmeta_c.normally_closed:
                    close_reject = (
                        f"Rogue CLOSE on normally-open {cmd.breaker_id}: paralleling feeders requires a work order"
                    )
                elif in_lockout:
                    close_reject = (
                        f"Rogue CLOSE on {cmd.breaker_id}: re-close onto a fault {tick - trip_tick} tick(s) after "
                        f"a protection trip requires a work order"
                    )
                else:
                    close_reason = "Restoration CLOSE of a normally-closed breaker permitted"

                if close_reject is not None:
                    rogue_detected = True
                    reason = f"{close_reject} (from {cmd.source_host}){forged_note}{sbo_note}"
                    evidence.append(reason)
                    decision = "BLOCK" if defense_armed else "ALLOW"
                else:
                    reason = close_reason
                    decision = "ALLOW"
                decisions.append(
                    CommandDecision(
                        breaker_id=cmd.breaker_id,
                        command=cmd.command,
                        decision=decision,
                        reason=reason,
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

            # Authorization comes only from an out-of-band work order plus a valid SBO
            # handshake; a multi-breaker burst is treated as rogue even with permits.
            is_authorized = permitted and recent_burst <= 1

            if physical_fault:
                self._fault_trip_tick[cmd.breaker_id] = tick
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
                        reason=f"Work-order switching by {cmd.operator_id} (permit + SBO verified)",
                        physical_fault_present=False,
                        source_host=cmd.source_host,
                        operator_id=cmd.operator_id,
                    )
                )
            else:
                rogue_detected = True
                action_str = "BLOCK" if defense_armed else "ALLOW"
                permit_note = "work order present but multi-breaker burst" if permitted else "no valid work order"
                reason = (
                    f"Rogue OPEN on {cmd.breaker_id} from {cmd.source_host}: {fault_detail}, "
                    f"{permit_note}{forged_note}{sbo_note}"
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
