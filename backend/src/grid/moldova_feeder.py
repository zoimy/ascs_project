"""Pandapower physics model of the synthetic Moldova-like 110/10 kV distribution feeder."""

from __future__ import annotations

from copy import deepcopy
import math
from dataclasses import dataclass, field
from typing import Dict

import numpy as np
import pandapower as pp

from src.config import SETTINGS
from src.grid.topology_meta import BUSES, LINES, LINE_BY_BREAKER, BUS_BY_ID


@dataclass
class BusMeasurement:
    bus_id: str
    rtu_id: str
    vm_pu: float
    vm_kv: float
    va_degree: float
    p_load_mw: float
    q_load_mvar: float
    p_gen_mw: float
    energized: bool


@dataclass
class LineMeasurement:
    line_id: str
    breaker_id: str
    rtu_id: str
    from_bus: str
    to_bus: str
    closed: bool
    p_from_mw: float
    q_from_mvar: float
    p_to_mw: float
    q_to_mvar: float
    i_from_ka: float
    loading_percent: float


@dataclass
class GridSnapshot:
    tick: int
    sim_hour: float
    buses: Dict[str, BusMeasurement]
    lines: Dict[str, LineMeasurement]
    breakers: Dict[str, bool]
    trafo_total_p_mw: float
    trafo_total_q_mvar: float
    total_demand_mw: float
    total_served_mw: float
    unsupplied_mw: float
    pv_gen_mw: float
    cumulative_mwh_shed: float
    converged: bool
    active_overload_bus: str | None = None


def diurnal_load_factor(sim_hour: float) -> float:
    """Smooth Moldovan urban/civic diurnal demand multiplier (~0.62 night to ~1.18 evening)."""
    h = sim_hour % 24.0
    morning_peak = 0.22 * math.exp(-0.5 * ((h - 9.5) / 2.6) ** 2)
    evening_peak = 0.34 * math.exp(-0.5 * ((h - 19.2) / 2.8) ** 2)
    base = 0.64 + 0.16 * math.sin(2.0 * math.pi * (h - 6.0) / 24.0)
    return max(0.55, min(1.25, base + morning_peak + evening_peak))


def solar_pv_factor(sim_hour: float) -> float:
    """Clear-sky diurnal solar PV profile (0.0 at night, 0.92 peak at solar noon)."""
    h = sim_hour % 24.0
    if h <= 6.0 or h >= 19.5:
        return 0.0
    phase = (h - 6.0) / 13.5
    return max(0.0, 0.92 * math.sin(math.pi * phase) ** 1.35)


class MoldovaFeederTwin:
    """Stateful pandapower digital twin representing true grid physics."""

    def __init__(self, seed: int = 42, dt_minutes: float = SETTINGS.sim_dt_minutes):
        self.rng = np.random.default_rng(seed)
        self.dt_hours = dt_minutes / 60.0
        self.net = self._build_network()
        self.bus_idx: dict[str, int] = {}
        self.line_idx: dict[str, int] = {}
        self.switch_idx: dict[str, int] = {}
        self.load_idx: dict[str, int] = {}
        self.sgen_idx: dict[str, int] = {}
        self.trafo_idx: dict[str, int] = {}
        self._index_elements()

        self.load_micro_state: dict[str, float] = {b.bus_id: 1.0 for b in BUSES}
        self.pv_cloud_state: float = 1.0
        self.pv_cloud_override: float | None = None
        self.overload_multipliers: dict[str, float] = {}
        self.cumulative_mwh_shed: float = 0.0
        self.last_truth: GridSnapshot | None = None

    def _build_network(self) -> pp.pandapowerNet:
        net = pp.create_empty_network(sn_mva=25.0, f_hz=50.0, name="Chisinau_Est_110_10kV")
        bus_map: dict[str, int] = {}

        for b in BUSES:
            idx = pp.create_bus(net, vn_kv=b.vn_kv, name=b.bus_id)
            bus_map[b.bus_id] = idx
            if b.base_p_mw > 0.0:
                pp.create_load(
                    net,
                    bus=idx,
                    p_mw=b.base_p_mw,
                    q_mvar=b.base_q_mvar,
                    name=f"LOAD_{b.bus_id}",
                )
            if b.has_pv and b.pv_peak_mw > 0.0:
                pp.create_sgen(
                    net,
                    bus=idx,
                    p_mw=0.0,
                    q_mvar=0.0,
                    name=f"PV_{b.bus_id}",
                )

        # 110 kV Moldelectrica external grid
        pp.create_ext_grid(
            net,
            bus=bus_map["B0_110kV_Moldelectrica"],
            vm_pu=1.015,
            va_degree=0.0,
            name="EXT_Moldelectrica_110kV",
        )

        # Dual parallel 25 MVA 110/10 kV transformers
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

        # 10 kV distribution lines + line circuit breakers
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

    def _index_elements(self) -> None:
        self.bus_idx = {str(row["name"]): int(idx) for idx, row in self.net.bus.iterrows()}
        self.line_idx = {str(row["name"]): int(idx) for idx, row in self.net.line.iterrows()}
        self.switch_idx = {str(row["name"]): int(idx) for idx, row in self.net.switch.iterrows()}
        self.load_idx = {
            str(row["name"]).removeprefix("LOAD_"): int(idx)
            for idx, row in self.net.load.iterrows()
        }
        self.sgen_idx = {
            str(row["name"]).removeprefix("PV_"): int(idx)
            for idx, row in self.net.sgen.iterrows()
        }
        self.trafo_idx = {str(row["name"]): int(idx) for idx, row in self.net.trafo.iterrows()}

    def reset(self, seed: int | None = None) -> None:
        if seed is not None:
            self.rng = np.random.default_rng(seed)
        for line in LINES:
            self.set_breaker(line.breaker_id, line.normally_closed)
        for tid in self.trafo_idx:
            self.set_transformer_in_service(tid, True)
        self.load_micro_state = {b.bus_id: 1.0 for b in BUSES}
        self.pv_cloud_state = 1.0
        self.pv_cloud_override = None
        self.overload_multipliers.clear()
        self.cumulative_mwh_shed = 0.0
        self.last_truth = None

    def set_transformer_in_service(self, trafo_id: str, in_service: bool) -> bool:
        if trafo_id not in self.trafo_idx:
            return False
        tidx = self.trafo_idx[trafo_id]
        self.net.trafo.at[tidx, "in_service"] = bool(in_service)
        return True

    def set_pv_cloud_override(self, factor: float | None) -> None:
        self.pv_cloud_override = float(factor) if factor is not None else None

    def set_breaker(self, breaker_id: str, closed: bool) -> bool:
        if breaker_id not in self.switch_idx:
            return False
        sidx = self.switch_idx[breaker_id]
        self.net.switch.at[sidx, "closed"] = bool(closed)
        return True

    def get_breaker_states(self) -> dict[str, bool]:
        return {
            cb_id: bool(self.net.switch.at[sidx, "closed"])
            for cb_id, sidx in self.switch_idx.items()
        }

    def set_overload_fault(self, bus_id: str, factor: float | None) -> None:
        """Apply or clear a physical overload multiplier on a target load bus."""
        if factor is None or factor <= 1.0:
            self.overload_multipliers.pop(bus_id, None)
        else:
            self.overload_multipliers[bus_id] = float(factor)

    def simulate_tie_close_safety(
        self,
        tie_breaker_id: str = "CB_TIE_AB",
        max_loading_pct: float = 100.0,
        min_vm_pu: float = 0.90,
        max_vm_pu: float = 1.09,
    ) -> tuple[bool, str, float, list[str]]:
        """Non-mutating AC power-flow pre-check for closing a normally-open ring tie.

        Returns (is_safe, reason, restored_mw, restored_bus_ids).
        """
        if tie_breaker_id not in self.switch_idx:
            return False, f"Unknown tie breaker {tie_breaker_id}", 0.0, []
        if self.get_breaker_states().get(tie_breaker_id, False):
            return False, f"{tie_breaker_id} is already CLOSED", 0.0, []
        if self.overload_multipliers:
            fault_buses = ", ".join(sorted(self.overload_multipliers.keys()))
            return False, f"Active physical overload fault on {fault_buses}; tie close inhibited", 0.0, []

        prev_truth = self.last_truth
        if prev_truth is None:
            return False, "No solved baseline snapshot available", 0.0, []

        deenergized_before = {
            bid for bid, bm in prev_truth.buses.items() if not bm.energized
        }
        if not deenergized_before:
            return False, "All buses already energized", 0.0, []

        # Run AC power flow on a deep copy with the ring tie closed
        test_net = deepcopy(self.net)
        sidx = self.switch_idx[tie_breaker_id]
        test_net.switch.at[sidx, "closed"] = True

        try:
            pp.runpp(test_net, calculate_voltage_angles=True, init="flat", enforce_q_lims=False, numba=False)
        except Exception as exc:
            return False, f"Trial AC power flow failed to converge ({exc})", 0.0, []

        # Check line thermal limits
        max_line_loading = 0.0
        overloaded_line = ""
        for line in LINES:
            lidx = self.line_idx[line.line_id]
            cb_closed = bool(test_net.switch.at[self.switch_idx[line.breaker_id], "closed"])
            if not cb_closed or lidx not in test_net.res_line.index:
                continue
            loading = float(test_net.res_line.at[lidx, "loading_percent"])
            if math.isnan(loading):
                continue
            if loading > max_line_loading:
                max_line_loading = loading
                overloaded_line = line.line_id

        if max_line_loading > max_loading_pct:
            return (
                False,
                f"Thermal limit exceeded on {overloaded_line} ({max_line_loading:.1f}% > {max_loading_pct:.0f}%)",
                0.0,
                [],
            )

        # Check voltage limits and compute restored load
        restored_buses: list[str] = []
        restored_mw = 0.0
        min_v_seen = 2.0
        max_v_seen = 0.0

        for b in BUSES:
            bidx = self.bus_idx[b.bus_id]
            if bidx not in test_net.res_bus.index:
                continue
            vm = float(test_net.res_bus.at[bidx, "vm_pu"])
            if math.isnan(vm) or vm < 0.15:
                continue
            if b.vn_kv == 10.0:
                min_v_seen = min(min_v_seen, vm)
                max_v_seen = max(max_v_seen, vm)
                if vm < min_vm_pu or vm > max_vm_pu:
                    return (
                        False,
                        f"Voltage limit violated at {b.bus_id} ({vm:.3f} pu outside [{min_vm_pu:.2f}, {max_vm_pu:.2f}])",
                        0.0,
                        [],
                    )
            if b.bus_id in deenergized_before:
                restored_buses.append(b.bus_id)
                if b.bus_id in self.load_idx:
                    restored_mw += float(test_net.load.at[self.load_idx[b.bus_id], "p_mw"])

        if not restored_buses or restored_mw <= 0.01:
            return False, "Closing ring tie would not restore any de-energized load", 0.0, []

        return (
            True,
            f"AC pre-check OK (max loading {max_line_loading:.1f}%, Vmin {min_v_seen:.3f} pu, restores {restored_mw:.2f} MW)",
            restored_mw,
            restored_buses,
        )

    def _update_loads_and_pv(self, sim_hour: float) -> dict[str, tuple[float, float, float]]:
        """Update pandapower load and sgen tables for the current tick."""
        df = diurnal_load_factor(sim_hour)
        pv_f = solar_pv_factor(sim_hour)

        # Benign smooth AR(1) cloud fluctuation
        self.pv_cloud_state = float(
            np.clip(0.88 * self.pv_cloud_state + 0.12 * (1.0 + self.rng.normal(0.0, 0.05)), 0.72, 1.08)
        )

        scheduled: dict[str, tuple[float, float, float]] = {}
        for b in BUSES:
            # Smooth AR(1) load jitter (~1-2% per tick)
            prev = self.load_micro_state[b.bus_id]
            micro = float(np.clip(0.85 * prev + 0.15 * (1.0 + self.rng.normal(0.0, 0.018)), 0.90, 1.12))
            self.load_micro_state[b.bus_id] = micro

            ov_factor = self.overload_multipliers.get(b.bus_id, 1.0)
            p_mw = b.base_p_mw * df * micro * ov_factor
            q_mvar = b.base_q_mvar * df * micro * ov_factor
            p_gen = 0.0

            if b.bus_id in self.load_idx:
                lidx = self.load_idx[b.bus_id]
                self.net.load.at[lidx, "p_mw"] = p_mw
                self.net.load.at[lidx, "q_mvar"] = q_mvar

            if b.bus_id in self.sgen_idx:
                cloud = self.pv_cloud_override if self.pv_cloud_override is not None else self.pv_cloud_state
                p_gen = b.pv_peak_mw * pv_f * cloud
                gidx = self.sgen_idx[b.bus_id]
                self.net.sgen.at[gidx, "p_mw"] = p_gen

            scheduled[b.bus_id] = (p_mw, q_mvar, p_gen)
        return scheduled

    def solve_current(
        self,
        tick: int,
        sim_hour: float,
        scheduled: dict[str, tuple[float, float, float]],
        accumulate_shed: bool = True,
    ) -> GridSnapshot:
        """Run AC power flow on the current switch & load state."""
        converged = True
        try:
            pp.runpp(self.net, calculate_voltage_angles=True, init="auto", enforce_q_lims=False, numba=False)
        except Exception:
            try:
                pp.runpp(self.net, calculate_voltage_angles=True, init="flat", enforce_q_lims=False, numba=False)
            except Exception:
                converged = False

        buses_out: dict[str, BusMeasurement] = {}
        total_demand_mw = 0.0
        total_served_mw = 0.0
        pv_gen_mw = 0.0

        for b in BUSES:
            bidx = self.bus_idx[b.bus_id]
            sched_p, sched_q, sched_gen = scheduled[b.bus_id]
            total_demand_mw += sched_p

            if converged and bidx in self.net.res_bus.index:
                vm_pu_raw = float(self.net.res_bus.at[bidx, "vm_pu"])
                va_deg_raw = float(self.net.res_bus.at[bidx, "va_degree"])
            else:
                vm_pu_raw = float("nan")
                va_deg_raw = 0.0

            energized = not math.isnan(vm_pu_raw) and vm_pu_raw >= 0.15
            vm_pu = vm_pu_raw if energized else 0.0
            va_deg = 0.0 if (not energized or math.isnan(va_deg_raw)) else va_deg_raw

            p_load_actual = sched_p if energized else 0.0
            q_load_actual = sched_q if energized else 0.0
            p_gen_actual = sched_gen if energized else 0.0

            total_served_mw += p_load_actual
            pv_gen_mw += p_gen_actual

            buses_out[b.bus_id] = BusMeasurement(
                bus_id=b.bus_id,
                rtu_id=b.rtu_id,
                vm_pu=vm_pu,
                vm_kv=vm_pu * b.vn_kv,
                va_degree=va_deg,
                p_load_mw=p_load_actual,
                q_load_mvar=q_load_actual,
                p_gen_mw=p_gen_actual,
                energized=energized,
            )

        breakers = self.get_breaker_states()
        lines_out: dict[str, LineMeasurement] = {}
        for line in LINES:
            lidx = self.line_idx[line.line_id]
            closed = breakers[line.breaker_id]
            if converged and closed and lidx in self.net.res_line.index:
                p_f = float(self.net.res_line.at[lidx, "p_from_mw"])
                q_f = float(self.net.res_line.at[lidx, "q_from_mvar"])
                p_t = float(self.net.res_line.at[lidx, "p_to_mw"])
                q_t = float(self.net.res_line.at[lidx, "q_to_mvar"])
                i_f = float(self.net.res_line.at[lidx, "i_from_ka"])
                loading = float(self.net.res_line.at[lidx, "loading_percent"])
                for val in (p_f, q_f, p_t, q_t, i_f, loading):
                    if math.isnan(val):
                        p_f = q_f = p_t = q_t = i_f = loading = 0.0
                        break
            else:
                p_f = q_f = p_t = q_t = i_f = loading = 0.0

            lines_out[line.line_id] = LineMeasurement(
                line_id=line.line_id,
                breaker_id=line.breaker_id,
                rtu_id=line.rtu_id,
                from_bus=line.from_bus,
                to_bus=line.to_bus,
                closed=closed,
                p_from_mw=p_f,
                q_from_mvar=q_f,
                p_to_mw=p_t,
                q_to_mvar=q_t,
                i_from_ka=i_f,
                loading_percent=loading,
            )

        # Transformer LV bus injection (into B1_10kV_Chisinau_Est)
        if converged and len(self.net.res_trafo) > 0:
            # -p_lv_mw is power delivered from LV winding INTO the 10 kV bus
            trafo_p = float(-self.net.res_trafo["p_lv_mw"].fillna(0.0).sum())
            trafo_q = float(-self.net.res_trafo["q_lv_mvar"].fillna(0.0).sum())
        else:
            trafo_p = 0.0
            trafo_q = 0.0

        unsupplied_mw = max(0.0, total_demand_mw - total_served_mw)
        if accumulate_shed:
            self.cumulative_mwh_shed += unsupplied_mw * self.dt_hours

        active_ov = next(iter(self.overload_multipliers.keys()), None)

        snap = GridSnapshot(
            tick=tick,
            sim_hour=sim_hour,
            buses=buses_out,
            lines=lines_out,
            breakers=breakers,
            trafo_total_p_mw=trafo_p,
            trafo_total_q_mvar=trafo_q,
            total_demand_mw=total_demand_mw,
            total_served_mw=total_served_mw,
            unsupplied_mw=unsupplied_mw,
            pv_gen_mw=pv_gen_mw,
            cumulative_mwh_shed=self.cumulative_mwh_shed,
            converged=converged,
            active_overload_bus=active_ov,
        )
        self.last_truth = snap
        return snap

    def step(self, tick: int, sim_hour: float) -> tuple[GridSnapshot, dict[str, tuple[float, float, float]]]:
        """Advance physical loads/PV by 1 tick and solve AC power flow."""
        scheduled = self._update_loads_and_pv(sim_hour)
        snap = self.solve_current(tick=tick, sim_hour=sim_hour, scheduled=scheduled, accumulate_shed=False)
        return snap, scheduled

    def finalize_tick_shed(self, snap: GridSnapshot) -> None:
        """Accumulate MWh shed after any breaker actuations in the current tick."""
        self.cumulative_mwh_shed += snap.unsupplied_mw * self.dt_hours
        snap.cumulative_mwh_shed = self.cumulative_mwh_shed

    def add_sensor_noise(self, truth: GridSnapshot) -> GridSnapshot:
        """Apply realistic IEC Class 0.5 Gaussian sensor noise to produce nominal telemetry."""
        noisy_buses: dict[str, BusMeasurement] = {}
        for bid, bm in truth.buses.items():
            if not bm.energized:
                noisy_buses[bid] = BusMeasurement(
                    bus_id=bm.bus_id,
                    rtu_id=bm.rtu_id,
                    vm_pu=0.0,
                    vm_kv=0.0,
                    va_degree=0.0,
                    p_load_mw=0.0,
                    q_load_mvar=0.0,
                    p_gen_mw=0.0,
                    energized=False,
                )
            else:
                vm_pu = max(0.0, bm.vm_pu + float(self.rng.normal(0.0, SETTINGS.sigma_vm_pu)))
                vn_kv = BUS_BY_ID[bid].vn_kv
                p_load = max(0.0, bm.p_load_mw + float(self.rng.normal(0.0, SETTINGS.sigma_p_mw * 0.6))) if bm.p_load_mw > 0 else 0.0
                q_load = max(0.0, bm.q_load_mvar + float(self.rng.normal(0.0, SETTINGS.sigma_q_mvar * 0.6))) if bm.q_load_mvar > 0 else 0.0
                p_gen = max(0.0, bm.p_gen_mw + float(self.rng.normal(0.0, SETTINGS.sigma_p_mw * 0.5))) if bm.p_gen_mw > 0 else 0.0
                noisy_buses[bid] = BusMeasurement(
                    bus_id=bm.bus_id,
                    rtu_id=bm.rtu_id,
                    vm_pu=vm_pu,
                    vm_kv=vm_pu * vn_kv,
                    va_degree=bm.va_degree,
                    p_load_mw=p_load,
                    q_load_mvar=q_load,
                    p_gen_mw=p_gen,
                    energized=True,
                )

        noisy_lines: dict[str, LineMeasurement] = {}
        for lid, lm in truth.lines.items():
            if not lm.closed or (abs(lm.p_from_mw) < 1e-4 and abs(lm.i_from_ka) < 1e-4):
                noisy_lines[lid] = LineMeasurement(
                    line_id=lm.line_id,
                    breaker_id=lm.breaker_id,
                    rtu_id=lm.rtu_id,
                    from_bus=lm.from_bus,
                    to_bus=lm.to_bus,
                    closed=lm.closed,
                    p_from_mw=0.0,
                    q_from_mvar=0.0,
                    p_to_mw=0.0,
                    q_to_mvar=0.0,
                    i_from_ka=0.0,
                    loading_percent=0.0,
                )
            else:
                p_f = lm.p_from_mw + float(self.rng.normal(0.0, SETTINGS.sigma_p_mw))
                q_f = lm.q_from_mvar + float(self.rng.normal(0.0, SETTINGS.sigma_q_mvar))
                p_t = lm.p_to_mw + float(self.rng.normal(0.0, SETTINGS.sigma_p_mw))
                q_t = lm.q_to_mvar + float(self.rng.normal(0.0, SETTINGS.sigma_q_mvar))
                i_f = max(0.0, lm.i_from_ka + float(self.rng.normal(0.0, SETTINGS.sigma_i_ka)))
                max_i = LINE_BY_BREAKER[lm.breaker_id].max_i_ka
                loading = (i_f / max_i) * 100.0 if max_i > 0 else lm.loading_percent
                noisy_lines[lid] = LineMeasurement(
                    line_id=lm.line_id,
                    breaker_id=lm.breaker_id,
                    rtu_id=lm.rtu_id,
                    from_bus=lm.from_bus,
                    to_bus=lm.to_bus,
                    closed=lm.closed,
                    p_from_mw=p_f,
                    q_from_mvar=q_f,
                    p_to_mw=p_t,
                    q_to_mvar=q_t,
                    i_from_ka=i_f,
                    loading_percent=loading,
                )

        trafo_p = truth.trafo_total_p_mw + float(self.rng.normal(0.0, SETTINGS.sigma_p_mw * 1.2))
        trafo_q = truth.trafo_total_q_mvar + float(self.rng.normal(0.0, SETTINGS.sigma_q_mvar * 1.2))
        served_noisy = sum(b.p_load_mw for b in noisy_buses.values())

        return GridSnapshot(
            tick=truth.tick,
            sim_hour=truth.sim_hour,
            buses=noisy_buses,
            lines=noisy_lines,
            breakers=dict(truth.breakers),
            trafo_total_p_mw=trafo_p,
            trafo_total_q_mvar=trafo_q,
            total_demand_mw=truth.total_demand_mw,
            total_served_mw=served_noisy,
            unsupplied_mw=truth.unsupplied_mw,
            pv_gen_mw=sum(b.p_gen_mw for b in noisy_buses.values()),
            cumulative_mwh_shed=truth.cumulative_mwh_shed,
            converged=truth.converged,
            active_overload_bus=truth.active_overload_bus,
        )
