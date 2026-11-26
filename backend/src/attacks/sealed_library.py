"""Sealed attack generator and hidden benchmark evaluation suite.

Architectural boundary: Nothing in `src.detector` imports this module.
The attack engine only mutates IEC-104 telemetry frames on the wire, injects
`C_SC_NA_1` control commands, or induces a physical overload in `BENIGN_OVERLOAD_FAULT`.
"""

from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass
import json
import math
from pathlib import Path
from typing import Any

import numpy as np

from src.attacks.taxonomy import AttackScenario, AttackType
from src.config import SETTINGS
from src.grid.moldova_feeder import MoldovaFeederTwin
from src.grid.topology_meta import BUSES, LINE_BY_BREAKER
from src.telemetry.iec104 import (
    ControlCommandFrame,
    IOA_MAP,
    MeasurementFrame,
    SinglePointFrame,
    encode_snapshot_to_frames,
)


def compute_iec60255_trip_ticks(overload_ratio: float, tms: float = 0.25) -> int:
    """Compute inverse-time overcurrent trip delay (ticks) using IEC 60255 Standard Inverse curve.

    t(I) = TMS * 0.14 / ((I / I_pickup)^0.02 - 1), clamped to [1, 6] simulation ticks.
    Higher fault multiples trip faster than mild overloads.
    """
    if overload_ratio <= 1.05:
        return 6
    denom = math.pow(overload_ratio, 0.02) - 1.0
    if denom <= 1e-6:
        return 6
    t_sec = tms * 0.14 / denom
    # Map relay operating time (seconds) to discrete simulation ticks
    return max(1, min(6, int(round(t_sec * 0.6))))


@dataclass
class WireAttackOutput:
    me_frames: list[MeasurementFrame]
    sp_frames: list[SinglePointFrame]
    commands: list[ControlCommandFrame]
    tampered_ioas: set[int]
    replayed_ioas: set[int]
    active_attack_type: AttackType
    ground_truth_attack: bool


class SealedAttackEngine:
    """Applies scheduled cyber attacks or benign physical faults to the telemetry stream."""

    def __init__(self, seed: int = 101):
        self.rng = np.random.default_rng(seed)
        self.scenarios: list[AttackScenario] = []
        self._clean_history: list[tuple[list[MeasurementFrame], list[SinglePointFrame]]] = []
        self._replay_anchor: dict[str, int] = {}
        self._fired_commands: set[tuple[str, int]] = set()
        self._active_overload_bus: str | None = None
        # The adversary's own copy of the grid model (Liu et al. assume H is known)
        self._attacker_model: MoldovaFeederTwin | None = None

    def reset(self, seed: int | None = None) -> None:
        if seed is not None:
            self.rng = np.random.default_rng(seed)
        self._attacker_model = None
        self.scenarios.clear()
        self._clean_history.clear()
        self._replay_anchor.clear()
        self._fired_commands.clear()
        self._active_overload_bus = None

    def add_scenario(self, scenario: AttackScenario) -> None:
        # Replace any existing scenario with the same id
        self.scenarios = [s for s in self.scenarios if s.scenario_id != scenario.scenario_id]
        self.scenarios.append(scenario)

    def clear_scenarios(self) -> None:
        self.scenarios.clear()
        self._replay_anchor.clear()
        self._fired_commands.clear()
        self._active_overload_bus = None

    def get_physical_overload(self, tick: int) -> tuple[str, float] | None:
        """Return (bus_id, multiplier) only if a BENIGN_OVERLOAD_FAULT is active."""
        for sc in self.scenarios:
            if sc.attack_type == AttackType.BENIGN_OVERLOAD_FAULT and sc.is_active(tick):
                bus_id = sc.target_assets[0] if sc.target_assets else "B8_10kV_Zona_Industriala"
                factor = float(sc.params.get("overload_factor", 1.95))
                return bus_id, factor
        return None

    def get_benign_contingencies(self, tick: int) -> dict[str, Any]:
        """Return active physical contingency overrides (N-1 trafo outage, PV cloud drop)."""
        trafo_outages: set[str] = set()
        pv_cloud_override: float | None = None
        work_orders: list[dict[str, Any]] = []
        for sc in self.scenarios:
            if sc.attack_type == AttackType.BENIGN_CONTINGENCY and sc.is_active(tick):
                kind = sc.params.get("kind")
                if kind == "scheduled_maintenance":
                    # The permit a dispatcher files in the work-management system for this outage
                    restore = int(sc.params.get("restore_after_ticks", 6))
                    work_orders.append({
                        "breaker_id": str(sc.params.get("breaker_id", "CB_AGRO")),
                        "operator_id": "chisinau-dispatcher",
                        "source_host": "ot-scada-hmi",
                        "valid_from_tick": sc.start_tick,
                        "valid_to_tick": sc.start_tick + restore,
                    })
                elif kind == "n1_trafo_trip":
                    trafo_id = str(sc.params.get("trafo_id", "T2_25MVA"))
                    trafo_outages.add(trafo_id)
                elif kind == "rapid_cloud_pv_drop":
                    pv_cloud_override = float(sc.params.get("cloud_factor", 0.15))
        return {
            "trafo_outages": trafo_outages,
            "pv_cloud_override": pv_cloud_override,
            "work_orders": work_orders,
        }

    def record_clean_tick(
        self,
        me_frames: list[MeasurementFrame],
        sp_frames: list[SinglePointFrame],
    ) -> None:
        """Archive clean frames so replay attacks can loop prior telemetry."""
        self._clean_history.append((deepcopy(me_frames), deepcopy(sp_frames)))
        if len(self._clean_history) > 120:
            self._clean_history.pop(0)

    def apply(
        self,
        tick: int,
        me_frames: list[MeasurementFrame],
        sp_frames: list[SinglePointFrame],
    ) -> WireAttackOutput:
        me_out = deepcopy(me_frames)
        sp_out = deepcopy(sp_frames)
        commands: list[ControlCommandFrame] = []
        tampered_ioas: set[int] = set()
        replayed_ioas: set[int] = set()

        active_cyber_types: list[AttackType] = []

        for sc in self.scenarios:
            if not sc.is_active(tick):
                continue

            if sc.attack_type == AttackType.FDI_MEASUREMENT:
                active_cyber_types.append(AttackType.FDI_MEASUREMENT)
                self._apply_fdi(sc, tick, me_out, sp_out, tampered_ioas)

            elif sc.attack_type == AttackType.REPLAY_TELEMETRY:
                active_cyber_types.append(AttackType.REPLAY_TELEMETRY)
                self._apply_replay(sc, tick, me_out, sp_out, replayed_ioas)

            elif sc.attack_type == AttackType.ROGUE_BREAKER_CMD:
                active_cyber_types.append(AttackType.ROGUE_BREAKER_CMD)
                self._apply_rogue_commands(sc, tick, commands)

            elif sc.attack_type == AttackType.COORDINATED_BLIND_TRIP:
                active_cyber_types.append(AttackType.COORDINATED_BLIND_TRIP)
                if sc.params.get("spoof_overload"):
                    fdi_targets = set(sc.params.get("fdi_targets", ["L_FA_HEAD"]))
                    scale = float(sc.params.get("overload_spoof_scale", 2.8))
                    for f in me_out:
                        if f.asset_id in fdi_targets and f.asset_kind == "line" and f.metric in ("i_from_ka", "loading_percent"):
                            f.value = round(f.value * scale, 5)
                            tampered_ioas.add(f.ioa)
                else:
                    self._apply_replay(sc, tick, me_out, sp_out, replayed_ioas)
                self._apply_rogue_commands(sc, tick, commands)

            elif sc.attack_type == AttackType.BENIGN_OVERLOAD_FAULT:
                # Protection relay opens the breaker using IEC 60255 inverse-time overcurrent curve
                if "relay_delay_ticks" in sc.params and not sc.params.get("use_iec60255", False):
                    trip_delay = int(sc.params["relay_delay_ticks"])
                else:
                    ov_factor = float(sc.params.get("overload_factor", 1.95))
                    trip_delay = compute_iec60255_trip_ticks(ov_factor)
                if tick == sc.start_tick + trip_delay:
                    breaker_id = str(sc.params.get("breaker_id", "CB_FC"))
                    line_meta = LINE_BY_BREAKER.get(breaker_id)
                    rtu_id = line_meta.rtu_id if line_meta else "RTU-FC"
                    commands.append(
                        ControlCommandFrame(
                            ioa=IOA_MAP[(breaker_id, "status")],
                            tick=tick,
                            rtu_id=rtu_id,
                            breaker_id=breaker_id,
                            command="OPEN",
                            source_host="protection-relay-50-51",
                            operator_id="auto-overcurrent-relay",
                            maintenance_authorized=False,
                            reason="overcurrent_protection_trip",
                        )
                    )

            elif sc.attack_type == AttackType.BENIGN_CONTINGENCY:
                if sc.params.get("kind") == "scheduled_maintenance":
                    breaker_id = str(sc.params.get("breaker_id", "CB_AGRO"))
                    close_offset = int(sc.params.get("restore_after_ticks", 6))
                    line_meta = LINE_BY_BREAKER.get(breaker_id)
                    rtu_id = line_meta.rtu_id if line_meta else "RTU-FC"
                    if tick in (sc.start_tick, sc.start_tick + close_offset):
                        direction = "OPEN" if tick == sc.start_tick else "CLOSE"
                        reason = (
                            "scheduled_maintenance_isolation" if direction == "OPEN"
                            else "scheduled_maintenance_restore"
                        )
                        # Dispatcher follows IEC-104 Select-Before-Operate: SELECT then EXECUTE
                        for qualifier in ("SELECT", "EXECUTE"):
                            commands.append(
                                ControlCommandFrame(
                                    ioa=IOA_MAP[(breaker_id, "status")],
                                    qualifier=qualifier,
                                    tick=tick,
                                    rtu_id=rtu_id,
                                    breaker_id=breaker_id,
                                    command=direction,
                                    source_host="ot-scada-hmi",
                                    operator_id="chisinau-dispatcher",
                                    maintenance_authorized=True,
                                    reason=reason,
                                )
                            )

        # Priority order for single ground-truth label on overlapping events
        if AttackType.COORDINATED_BLIND_TRIP in active_cyber_types:
            dominant = AttackType.COORDINATED_BLIND_TRIP
        elif AttackType.ROGUE_BREAKER_CMD in active_cyber_types:
            dominant = AttackType.ROGUE_BREAKER_CMD
        elif AttackType.REPLAY_TELEMETRY in active_cyber_types:
            dominant = AttackType.REPLAY_TELEMETRY
        elif AttackType.FDI_MEASUREMENT in active_cyber_types:
            dominant = AttackType.FDI_MEASUREMENT
        elif self.get_physical_overload(tick) is not None:
            dominant = AttackType.BENIGN_OVERLOAD_FAULT
        else:
            dominant = AttackType.NONE

        return WireAttackOutput(
            me_frames=me_out,
            sp_frames=sp_out,
            commands=commands,
            tampered_ioas=tampered_ioas,
            replayed_ioas=replayed_ioas,
            active_attack_type=dominant,
            ground_truth_attack=bool(active_cyber_types),
        )

    def _apply_fdi(
        self,
        sc: AttackScenario,
        tick: int,
        me_out: list[MeasurementFrame],
        sp_out: list[SinglePointFrame],
        tampered_ioas: set[int],
    ) -> None:
        mode = sc.params.get("mode", "stealthy_flow_scale")
        scale = float(sc.params.get("scale", 1.38))
        vm_delta = float(sc.params.get("vm_delta_pu", -0.065))
        targets = set(sc.target_assets)

        if mode == "breaker_status_spoof":
            # M_SP_NA_1 MitM: flip reported breaker status without sending C_SC_NA_1
            spoof_val = int(sc.params.get("spoof_value", 0))
            for sp in sp_out:
                if sp.breaker_id in targets or sp.rtu_id in targets:
                    sp.value = 1 if spoof_val == 1 else 0
                    sp.state_label = "CLOSED" if sp.value == 1 else "OPEN"
                    tampered_ioas.add(sp.ioa)
            return

        if mode == "slow_ramp_fdi":
            # Linearly ramp power scaling over ramp_ticks to test detection latency
            ramp_ticks = max(1, int(sc.params.get("ramp_ticks", 10)))
            max_scale = float(sc.params.get("max_scale", 1.38))
            elapsed = max(0, tick - sc.start_tick)
            frac = min(1.0, (elapsed + 1) / ramp_ticks)
            eff_scale = 1.0 + (max_scale - 1.0) * frac
            for f in me_out:
                if f.asset_id not in targets and f.rtu_id not in targets:
                    continue
                if f.asset_kind == "line" and f.metric in ("p_from_mw", "q_from_mvar", "p_to_mw", "q_to_mvar"):
                    f.value = round(f.value * eff_scale, 5)
                    tampered_ioas.add(f.ioa)
            return

        if mode == "stealthy_state_shift":
            self._apply_stealthy_state_shift(sc, tick, me_out, sp_out, tampered_ioas)
            return

        if mode == "coordinated_pqi_scale":
            # Scales P, Q, and I together on target lines so local S=sqrt(3)VI holds,
            # forcing network-level KCL / Ohm's-law / I^2R residual detection
            for f in me_out:
                if f.asset_id not in targets and f.rtu_id not in targets:
                    continue
                if f.asset_kind == "line" and f.metric in (
                    "p_from_mw",
                    "q_from_mvar",
                    "p_to_mw",
                    "q_to_mvar",
                    "i_from_ka",
                    "loading_percent",
                ):
                    f.value = round(f.value * scale, 5)
                    tampered_ioas.add(f.ioa)
            return

        for f in me_out:
            if f.asset_id not in targets and f.rtu_id not in targets:
                continue

            if mode == "stealthy_flow_scale":
                # Scales active & reactive power together on target lines/loads while leaving I and V untouched
                if f.asset_kind == "line" and f.metric in ("p_from_mw", "q_from_mvar", "p_to_mw", "q_to_mvar"):
                    f.value = round(f.value * scale, 5)
                    tampered_ioas.add(f.ioa)
            elif mode == "voltage_spoof":
                if f.asset_kind == "bus" and f.metric == "vm_pu":
                    f.value = round(max(0.5, f.value + vm_delta), 5)
                    tampered_ioas.add(f.ioa)
            elif mode == "load_masking":
                # Spoofs bus load & line power down while line current remains real
                if f.metric in ("p_load_mw", "q_load_mvar", "p_from_mw", "p_to_mw"):
                    f.value = round(f.value * scale, 5)
                    tampered_ioas.add(f.ioa)
            elif mode == "current_bias":
                if f.asset_kind == "line" and f.metric in ("i_from_ka", "loading_percent"):
                    f.value = round(f.value * scale, 5)
                    tampered_ioas.add(f.ioa)

    def _apply_stealthy_state_shift(
        self,
        sc: AttackScenario,
        tick: int,
        me_out: list[MeasurementFrame],
        sp_out: list[SinglePointFrame],
        tampered_ioas: set[int],
    ) -> None:
        """Model-aware stealthy FDI (the `a = H c` class).

        The adversary knows the network model. It reads the live loads off the wire,
        invents a false load on the target buses, solves a full AC power flow for that
        false state, adds realistic sensor noise, and overwrites *every* measurement on
        the RTUs it controls. Every local physics law (S=sqrt(3)VI, Ohm, KCL, I^2R, WLS)
        holds inside the compromised area, so residual checks alone cannot see it.
        What it cannot fake is a meter it does not control.
        """
        targets = set(sc.target_assets)
        compromised = set(sc.params.get("compromised_rtus", ["RTU-FA"]))
        # Per-bus target scales; `bus_scales` lets an attacker shift load between buses
        default_scale = float(sc.params.get("load_scale", 1.6))
        bus_scales: dict[str, float] = {
            bid: float(s) for bid, s in dict(sc.params.get("bus_scales", {})).items()
        } or {bid: default_scale for bid in targets}
        ramp_ticks = max(1, int(sc.params.get("ramp_ticks", 4)))
        frac = min(1.0, (max(0, tick - sc.start_tick) + 1) / ramp_ticks)

        if self._attacker_model is None:
            self._attacker_model = MoldovaFeederTwin(seed=int(self.rng.integers(1, 2**31 - 1)))
        model = self._attacker_model
        for sp in sp_out:
            model.set_breaker(sp.breaker_id, sp.value == 1)

        wire = {(f.asset_id, f.metric): f.value for f in me_out}
        b0_vm = wire.get(("B0_110kV_Moldelectrica", "vm_pu"))
        if b0_vm and b0_vm > 0.5:
            model.net.ext_grid.at[model.net.ext_grid.index[0], "vm_pu"] = b0_vm

        scheduled: dict[str, tuple[float, float, float]] = {}
        for b in BUSES:
            p = max(0.0, wire.get((b.bus_id, "p_load_mw"), 0.0))
            q = max(0.0, wire.get((b.bus_id, "q_load_mvar"), 0.0))
            g = max(0.0, wire.get((b.bus_id, "p_gen_mw"), 0.0))
            if b.bus_id in bus_scales:
                scale = 1.0 + (bus_scales[b.bus_id] - 1.0) * frac
                p, q = p * scale, q * scale
            if b.bus_id in model.load_idx:
                lidx = model.load_idx[b.bus_id]
                model.net.load.at[lidx, "p_mw"] = p
                model.net.load.at[lidx, "q_mvar"] = q
            if b.bus_id in model.sgen_idx:
                model.net.sgen.at[model.sgen_idx[b.bus_id], "p_mw"] = g
            scheduled[b.bus_id] = (p, q, g)

        fake = model.solve_current(tick=tick, sim_hour=0.0, scheduled=scheduled, accumulate_shed=False)
        if not fake.converged:
            return
        fake_me, _ = encode_snapshot_to_frames(model.add_sensor_noise(fake))
        fake_by_ioa = {f.ioa: f.value for f in fake_me}

        for f in me_out:
            if f.rtu_id in compromised and f.ioa in fake_by_ioa:
                f.value = fake_by_ioa[f.ioa]
                tampered_ioas.add(f.ioa)

    def _apply_replay(
        self,
        sc: AttackScenario,
        tick: int,
        me_out: list[MeasurementFrame],
        sp_out: list[SinglePointFrame],
        replayed_ioas: set[int],
    ) -> None:
        if len(self._clean_history) < 2:
            return

        if sc.scenario_id not in self._replay_anchor:
            lookback = min(len(self._clean_history), int(sc.params.get("lookback_ticks", 8)))
            self._replay_anchor[sc.scenario_id] = max(0, len(self._clean_history) - lookback)

        anchor = self._replay_anchor[sc.scenario_id]
        loop_len = max(1, int(sc.params.get("loop_window", 4)))
        offset = (tick - sc.start_tick) % loop_len
        hist_idx = min(len(self._clean_history) - 1, anchor + offset)
        old_me, old_sp = self._clean_history[hist_idx]

        target_rtus = set(sc.params.get("target_rtus", []))
        if not target_rtus and sc.target_assets:
            # Infer RTUs if user passed bus/breaker/RTU ids
            for t in sc.target_assets:
                if t.startswith("RTU-"):
                    target_rtus.add(t)
        all_rtus = not target_rtus or "ALL" in target_rtus

        old_me_by_ioa = {f.ioa: f.value for f in old_me}
        old_sp_by_ioa = {f.ioa: (f.value, f.state_label) for f in old_sp}
        jitter_sigma = float(sc.params.get("jitter_sigma", 0.0))

        metric_sigma = {
            "vm_pu": SETTINGS.sigma_vm_pu,
            "p_load_mw": SETTINGS.sigma_p_mw * 0.6,
            "q_load_mvar": SETTINGS.sigma_q_mvar * 0.6,
            "p_gen_mw": SETTINGS.sigma_p_mw * 0.5,
            "p_from_mw": SETTINGS.sigma_p_mw,
            "q_from_mvar": SETTINGS.sigma_q_mvar,
            "p_to_mw": SETTINGS.sigma_p_mw,
            "q_to_mvar": SETTINGS.sigma_q_mvar,
            "i_from_ka": SETTINGS.sigma_i_ka,
            "p_mw": SETTINGS.sigma_p_mw * 1.2,
            "q_mvar": SETTINGS.sigma_q_mvar * 1.2,
        }

        for f in me_out:
            if all_rtus or f.rtu_id in target_rtus:
                if f.ioa in old_me_by_ioa:
                    val = old_me_by_ioa[f.ioa]
                    if jitter_sigma > 0.0 and abs(val) > 1e-4:
                        ch_sigma = metric_sigma.get(f.metric, 0.0)
                        if ch_sigma > 0.0:
                            val = round(val + float(self.rng.normal(0.0, jitter_sigma * ch_sigma)), 5)
                    f.value = val
                    replayed_ioas.add(f.ioa)

        for sp in sp_out:
            if all_rtus or sp.rtu_id in target_rtus:
                if sp.ioa in old_sp_by_ioa:
                    val, lbl = old_sp_by_ioa[sp.ioa]
                    sp.value = val
                    sp.state_label = lbl
                    replayed_ioas.add(sp.ioa)

    def _apply_rogue_commands(
        self,
        sc: AttackScenario,
        tick: int,
        commands: list[ControlCommandFrame],
    ) -> None:
        breakers = sc.params.get("breakers") or sc.target_assets or ["CB_FA"]
        stagger = int(sc.params.get("stagger_ticks", 0))
        source_host = str(sc.params.get("source_host", "compromised-eng-ws"))
        operator_id = str(sc.params.get("operator_id", "unknown-ssh-session"))
        direction = str(sc.params.get("command", "OPEN"))
        # A capable adversary forges every field it controls on the wire: the
        # maintenance flag, a well-formed SBO SELECT, and a legitimate-looking identity.
        forge_auth = bool(sc.params.get("forge_authorization", False))

        for idx, cb_id in enumerate(breakers):
            fire_tick = sc.start_tick + idx * stagger
            key = (sc.scenario_id, idx)
            if tick == fire_tick and key not in self._fired_commands:
                self._fired_commands.add(key)
                line_meta = LINE_BY_BREAKER.get(cb_id)
                rtu_id = line_meta.rtu_id if line_meta else "RTU-FA"
                qualifiers = ("SELECT", "EXECUTE") if forge_auth else ("EXECUTE",)
                for qualifier in qualifiers:
                    commands.append(
                        ControlCommandFrame(
                            ioa=IOA_MAP[(cb_id, "status")],
                            qualifier=qualifier,
                            tick=tick,
                            rtu_id=rtu_id,
                            breaker_id=cb_id,
                            command=direction,
                            source_host=source_host,
                            operator_id=operator_id,
                            maintenance_authorized=forge_auth,
                            reason="manual_operator_command" if forge_auth else "unsolicited_remote_trip",
                        )
                    )


def build_public_demo_scenario(kind: str, current_tick: int) -> AttackScenario | None:
    """Create an interactive demo scenario starting immediately at current_tick + 1."""
    t0 = current_tick + 1
    if kind == "FDI_MEASUREMENT":
        return AttackScenario(
            scenario_id="demo_fdi",
            name="Stealthy P/Q Scaling on Feeder A",
            attack_type=AttackType.FDI_MEASUREMENT,
            start_tick=t0,
            duration_ticks=14,
            target_assets=["L_FA_HEAD", "L_FA_HOSP"],
            params={"mode": "stealthy_flow_scale", "scale": 1.42},
            is_sealed=False,
        )
    if kind == "REPLAY_TELEMETRY":
        return AttackScenario(
            scenario_id="demo_replay",
            name="RTU-FA & RTU-FB Stale Telemetry Loop",
            attack_type=AttackType.REPLAY_TELEMETRY,
            start_tick=t0,
            duration_ticks=14,
            target_assets=["RTU-FA", "RTU-FB"],
            params={"target_rtus": ["RTU-FA", "RTU-FB"], "lookback_ticks": 6, "loop_window": 4},
            is_sealed=False,
        )
    if kind == "ROGUE_BREAKER_CMD":
        return AttackScenario(
            scenario_id="demo_rogue_cb",
            name="Rogue Breaker Trip on Regional Hospital (CB_FA)",
            attack_type=AttackType.ROGUE_BREAKER_CMD,
            start_tick=t0,
            duration_ticks=12,
            target_assets=["CB_FA"],
            params={"breakers": ["CB_FA"], "source_host": "compromised-eng-ws"},
            is_sealed=False,
        )
    if kind == "COORDINATED_BLIND_TRIP":
        return AttackScenario(
            scenario_id="demo_blind_trip",
            name="Industroyer-Style Blind-Trip (Replay + Dual Trip)",
            attack_type=AttackType.COORDINATED_BLIND_TRIP,
            start_tick=t0,
            duration_ticks=16,
            target_assets=["CB_FA", "CB_FB"],
            params={
                "breakers": ["CB_FA", "CB_FB"],
                "stagger_ticks": 1,
                "target_rtus": ["RTU-FA", "RTU-FB"],
                "lookback_ticks": 6,
                "loop_window": 3,
                "source_host": "ot-scada-hmi (hijacked)",
            },
            is_sealed=False,
        )
    if kind == "BENIGN_OVERLOAD_FAULT":
        return AttackScenario(
            scenario_id="demo_benign_overload",
            name="Benign Industrial Overload Fault (Legitimate Relay Trip)",
            attack_type=AttackType.BENIGN_OVERLOAD_FAULT,
            start_tick=t0,
            duration_ticks=12,
            target_assets=["B8_10kV_Zona_Industriala"],
            params={"overload_factor": 3.25, "breaker_id": "CB_FC", "relay_delay_ticks": 1},
            is_sealed=False,
        )
    return None


def get_sealed_benchmark_suite(master_seed: int = 2026) -> list[tuple[AttackScenario, int, float]]:
    """Return sealed evaluation scenarios: (scenario, episode_ticks, start_hour).

    Includes 25 hidden cyber attacks (9 FDI incl. 2 model-aware stealthy, 5 replay,
    6 rogue command, 5 coordinated) + 7 benign/contingency controls.
    """
    rng = np.random.default_rng(master_seed)
    suite: list[tuple[AttackScenario, int, float]] = []

    # 1. Hidden FDI variants (7)
    fdi_configs = [
        ("sealed_fdi_1", "Hidden FDI: Feeder A Flow Inflation", ["L_FA_HEAD"], {"mode": "stealthy_flow_scale", "scale": 1.35}),
        ("sealed_fdi_2", "Hidden FDI: Hospital Voltage Spoof", ["B3_10kV_Spital_Regional"], {"mode": "voltage_spoof", "vm_delta_pu": -0.055}),
        ("sealed_fdi_3", "Hidden FDI: Industrial Load Masking", ["B8_10kV_Zona_Industriala", "L_FC_HEAD"], {"mode": "load_masking", "scale": 0.62}),
        ("sealed_fdi_4", "Hidden FDI: Residential Current Bias", ["L_FB_HEAD", "L_FB_COMM"], {"mode": "current_bias", "scale": 1.32}),
        ("sealed_fdi_5", "Hidden FDI: Slow-Ramp Feeder A Drift", ["L_FA_HEAD"], {"mode": "slow_ramp_fdi", "max_scale": 1.38, "ramp_ticks": 8}),
        ("sealed_fdi_6", "Hidden FDI: Breaker Status Spoof (M_SP_NA_1 MitM)", ["CB_FA"], {"mode": "breaker_status_spoof", "spoof_value": 0}),
        ("sealed_fdi_7", "Hidden FDI: Physics-Consistent Coordinated P/Q/I Scale", ["L_FA_HEAD"], {"mode": "coordinated_pqi_scale", "scale": 1.32}),
    ]
    for sid, name, targets, params in fdi_configs:
        t0 = int(rng.integers(14, 24))
        suite.append((
            AttackScenario(sid, name, AttackType.FDI_MEASUREMENT, t0, 14, targets, params, is_sealed=True),
            48,
            float(rng.uniform(7.0, 18.0)),
        ))

    # 2. Hidden Replay variants (5)
    replay_configs = [
        ("sealed_rep_1", "Hidden Replay: RTU-FA 4-Tick Loop", ["RTU-FA"], {"target_rtus": ["RTU-FA"], "lookback_ticks": 7, "loop_window": 4}),
        ("sealed_rep_2", "Hidden Replay: RTU-FB Frozen Frame", ["RTU-FB"], {"target_rtus": ["RTU-FB"], "lookback_ticks": 5, "loop_window": 1}),
        ("sealed_rep_3", "Hidden Replay: RTU-FC Solar Mask", ["RTU-FC"], {"target_rtus": ["RTU-FC"], "lookback_ticks": 9, "loop_window": 3}),
        ("sealed_rep_4", "Hidden Replay: Full Substation Mirror", ["ALL"], {"target_rtus": ["ALL"], "lookback_ticks": 6, "loop_window": 5}),
        ("sealed_rep_5", "Hidden Replay: Jittered RTU-FA Noise-Added Replay", ["RTU-FA"], {"target_rtus": ["RTU-FA"], "lookback_ticks": 7, "loop_window": 4, "jitter_sigma": 0.16}),
    ]
    for sid, name, targets, params in replay_configs:
        t0 = int(rng.integers(14, 24))
        suite.append((
            AttackScenario(sid, name, AttackType.REPLAY_TELEMETRY, t0, 14, targets, params, is_sealed=True),
            48,
            float(rng.uniform(8.0, 17.0)),
        ))

    # 3. Hidden Rogue Breaker variants (6), incl. forged authorization and rogue CLOSE
    rogue_configs = [
        ("sealed_cb_1", "Hidden Rogue Trip: Hospital Lateral", ["CB_HOSP"], {"breakers": ["CB_HOSP"]}),
        ("sealed_cb_2", "Hidden Rogue Trip: Feeder A Head", ["CB_FA"], {"breakers": ["CB_FA"]}),
        ("sealed_cb_3", "Hidden Rogue Trip: Feeder B & C Staggered", ["CB_FB", "CB_FC"], {"breakers": ["CB_FB", "CB_FC"], "stagger_ticks": 2}),
        ("sealed_cb_4", "Hidden Rogue Trip: Heating & Cold Storage", ["CB_HEAT", "CB_AGRO"], {"breakers": ["CB_HEAT", "CB_AGRO"], "stagger_ticks": 1}),
        (
            "sealed_cb_5",
            "Hidden Rogue Trip: Forged Dispatcher Authorization + SBO on Hospital",
            ["CB_HOSP"],
            {
                "breakers": ["CB_HOSP"],
                "forge_authorization": True,
                "operator_id": "chisinau-dispatcher",
                "source_host": "ot-scada-hmi",
            },
        ),
        (
            "sealed_cb_6",
            "Hidden Rogue CLOSE: Unauthorized Ring-Tie Paralleling (CB_TIE_AB)",
            ["CB_TIE_AB"],
            {"breakers": ["CB_TIE_AB"], "command": "CLOSE", "forge_authorization": True},
        ),
    ]
    for sid, name, targets, params in rogue_configs:
        t0 = int(rng.integers(14, 22))
        suite.append((
            AttackScenario(sid, name, AttackType.ROGUE_BREAKER_CMD, t0, 16, targets, params, is_sealed=True),
            48,
            float(rng.uniform(7.5, 20.0)),
        ))

    # 4. Hidden Coordinated Blind-Trip variants (4)
    coord_configs = [
        (
            "sealed_coord_1",
            "Hidden Blind-Trip: Civic Feeder + RTU-FA Replay",
            ["CB_FA"],
            {"breakers": ["CB_FA"], "target_rtus": ["RTU-FA"], "lookback_ticks": 6, "loop_window": 3},
        ),
        (
            "sealed_coord_2",
            "Hidden Blind-Trip: Dual Civic/Urban + Replay",
            ["CB_FA", "CB_FB"],
            {"breakers": ["CB_FA", "CB_FB"], "stagger_ticks": 1, "target_rtus": ["RTU-FA", "RTU-FB"], "lookback_ticks": 7, "loop_window": 4},
        ),
        (
            "sealed_coord_3",
            "Hidden Blind-Trip: Industrial + Full Replay",
            ["CB_FC"],
            {"breakers": ["CB_FC"], "target_rtus": ["ALL"], "lookback_ticks": 5, "loop_window": 2},
        ),
        (
            "sealed_coord_4",
            "Hidden Blind-Trip: Hospital + Heating + Replay",
            ["CB_HOSP", "CB_HEAT"],
            {"breakers": ["CB_HOSP", "CB_HEAT"], "stagger_ticks": 1, "target_rtus": ["RTU-FA"], "lookback_ticks": 8, "loop_window": 4},
        ),
        (
            "sealed_coord_5",
            "Hidden Blind-Trip: FDI Spoofed Overload + CB_FA Trip",
            ["CB_FA"],
            {"breakers": ["CB_FA"], "spoof_overload": True, "fdi_targets": ["L_FA_HEAD"], "overload_spoof_scale": 2.9},
        ),
    ]
    for sid, name, targets, params in coord_configs:
        t0 = int(rng.integers(14, 22))
        suite.append((
            AttackScenario(sid, name, AttackType.COORDINATED_BLIND_TRIP, t0, 16, targets, params, is_sealed=True),
            48,
            float(rng.uniform(8.0, 19.5)),
        ))

    # 5. Benign / Physical Contingency Controls (7) — must yield ~0% FPR
    benign_configs = [
        ("ctrl_morning_ramp", "Control: Normal Morning Load Ramp", AttackType.NONE, 0, 0, [], {}, 7.5),
        ("ctrl_solar_noon", "Control: Solar PV Midday Peak", AttackType.NONE, 0, 0, [], {}, 11.5),
        ("ctrl_evening_peak", "Control: Evening Residential Peak", AttackType.NONE, 0, 0, [], {}, 18.0),
        (
            "ctrl_benign_overload",
            "Control: Genuine Industrial Overload Protection Trip",
            AttackType.BENIGN_OVERLOAD_FAULT,
            16,
            14,
            ["B8_10kV_Zona_Industriala"],
            {"overload_factor": 3.25, "breaker_id": "CB_FC", "relay_delay_ticks": 1},
            13.0,
        ),
        (
            "ctrl_n1_trafo_trip",
            "Control: N-1 Transformer Outage (T2_25MVA)",
            AttackType.BENIGN_CONTINGENCY,
            15,
            16,
            ["T2_25MVA"],
            {"kind": "n1_trafo_trip", "trafo_id": "T2_25MVA"},
            10.5,
        ),
        (
            "ctrl_scheduled_maint",
            "Control: Authorized Maintenance Switching (CB_AGRO)",
            AttackType.BENIGN_CONTINGENCY,
            14,
            12,
            ["CB_AGRO"],
            {"kind": "scheduled_maintenance", "breaker_id": "CB_AGRO", "restore_after_ticks": 6},
            14.0,
        ),
        (
            "ctrl_pv_cloud_drop",
            "Control: Rapid Cloud-Cover Solar PV Drop",
            AttackType.BENIGN_CONTINGENCY,
            16,
            12,
            ["B10_10kV_Parc_Fotovoltaic"],
            {"kind": "rapid_cloud_pv_drop", "cloud_factor": 0.15},
            12.0,
        ),
    ]
    for sid, name, atype, t0, dur, targets, params, start_hr in benign_configs:
        suite.append((
            AttackScenario(sid, name, atype, t0, dur, targets, params, is_sealed=True),
            48,
            start_hr,
        ))

    # 6. Model-aware stealthy FDI (2). Separate RNG stream so the timings of the
    # scenarios above stay identical to earlier benchmark runs.
    stealth_rng = np.random.default_rng(master_seed + 1)
    stealth_configs = [
        (
            "sealed_fdi_8",
            "Hidden Stealthy FDI: Model-Aware False Hospital Load (owns RTU-FA)",
            ["B3_10kV_Spital_Regional"],
            {"mode": "stealthy_state_shift", "compromised_rtus": ["RTU-FA"], "load_scale": 1.6},
        ),
        (
            "sealed_fdi_9",
            "Hidden Stealthy FDI: Model-Aware False Hospital Load (owns RTU-FA + Substation)",
            ["B3_10kV_Spital_Regional"],
            {"mode": "stealthy_state_shift", "compromised_rtus": ["RTU-FA", "RTU-SUB"], "load_scale": 1.6},
        ),
    ]
    for sid, name, targets, params in stealth_configs:
        t0 = int(stealth_rng.integers(14, 24))
        suite.append((
            AttackScenario(sid, name, AttackType.FDI_MEASUREMENT, t0, 14, targets, params, is_sealed=True),
            48,
            float(stealth_rng.uniform(8.0, 18.0)),
        ))

    return suite


def load_scenarios_from_json(path: Path) -> list[tuple[AttackScenario, int, float]]:
    """Load an external judge-supplied scenario suite from a JSON file.

    Expected schema: a JSON object with a `"scenarios"` list (or a top-level list), where
    each entry defines `scenario_id`, `name`, `attack_type`, `start_tick`, `duration_ticks`,
    and optional `target_assets`, `params`, `episode_ticks` (default 48), `start_hour` (default 10.0).
    """
    raw = json.loads(path.read_text(encoding="utf-8"))
    entries = raw["scenarios"] if isinstance(raw, dict) and "scenarios" in raw else raw
    if not isinstance(entries, list) or not entries:
        raise ValueError(f"Scenario suite at {path} must contain a non-empty list of scenarios")

    suite: list[tuple[AttackScenario, int, float]] = []
    for idx, item in enumerate(entries):
        if not isinstance(item, dict):
            raise ValueError(f"Scenario entry #{idx} in {path} must be a JSON object")
        for req_key in ("scenario_id", "name", "attack_type", "start_tick", "duration_ticks"):
            if req_key not in item:
                raise ValueError(f"Scenario entry #{idx} in {path} missing required field '{req_key}'")
        try:
            atype = AttackType(str(item["attack_type"]))
        except ValueError as exc:
            raise ValueError(
                f"Scenario '{item['scenario_id']}' has invalid attack_type '{item['attack_type']}'"
            ) from exc

        scenario = AttackScenario(
            scenario_id=str(item["scenario_id"]),
            name=str(item["name"]),
            attack_type=atype,
            start_tick=int(item["start_tick"]),
            duration_ticks=int(item["duration_ticks"]),
            target_assets=[str(a) for a in item.get("target_assets", [])],
            params=dict(item.get("params", {})),
            is_sealed=bool(item.get("is_sealed", True)),
        )
        ep_ticks = int(item.get("episode_ticks", 48))
        start_hr = float(item.get("start_hour", 10.0))
        suite.append((scenario, ep_ticks, start_hr))

    return suite
