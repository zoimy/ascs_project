"""SimPy discrete-event digital twin engine orchestrating physics, MQTT, attacks, and detection."""

from __future__ import annotations

import threading
import time
from collections import deque
from dataclasses import asdict
from typing import Any

import numpy as np
import simpy

from src.attacks.sealed_library import SealedAttackEngine, build_public_demo_scenario
from src.attacks.taxonomy import AttackScenario, GRIDATTACKSIM_TAXONOMY
from src.config import SETTINGS
from src.cyber.lateral_movement import CyberKillChainEnv
from src.detector.anomaly_model import DetectionResult, HybridPhysicsAnomalyDetector
from src.detector.physics_se import WorkOrder
from src.grid.moldova_feeder import GridSnapshot, MoldovaFeederTwin
from src.grid.topology_meta import BUSES, LINES, LINE_BY_BREAKER
from src.telemetry.bus import TelemetryBus
from src.telemetry.iec104 import (
    ControlCommandFrame,
    IOA_MAP,
    MeasurementFrame,
    SinglePointFrame,
    decode_frames_to_snapshot,
    encode_snapshot_to_frames,
)


class DigitalTwinEngine:
    """Thread-safe SimPy digital twin coordinating grid physics, IEC-104/MQTT, attacks, and defense."""

    def __init__(
        self,
        seed: int = 42,
        start_hour: float = 9.0,
        detector: HybridPhysicsAnomalyDetector | None = None,
        telemetry_bus: TelemetryBus | None = None,
        flisr_enabled: bool = False,
    ):
        self._lock = threading.RLock()
        self.seed = seed
        self.start_hour = start_hour
        self.dt_hours = SETTINGS.sim_dt_minutes / 60.0

        self.feeder = MoldovaFeederTwin(seed=seed, dt_minutes=SETTINGS.sim_dt_minutes)
        self.attack_engine = SealedAttackEngine(seed=seed + 100)
        self.detector = detector or HybridPhysicsAnomalyDetector(random_state=seed)
        if not self.detector.is_fitted:
            self.detector.fit_clean_baseline()
        self.bus = telemetry_bus or TelemetryBus()
        self.cyber = CyberKillChainEnv()

        self.defense_armed: bool = True
        self.flisr_enabled: bool = flisr_enabled
        self.detector_mode: str = "hybrid"
        self.z_threshold_override: float | None = None
        self.ml_threshold_override: float | None = None
        # Authenticated billing meter on the transformer bank (off the IEC-104 wire)
        self.trusted_meter_enabled: bool = True
        self._meter_rng = np.random.default_rng(seed + 404)
        self.running: bool = True
        self.tick_interval_sec: float = SETTINGS.live_tick_interval_sec

        self.tick: int = 0
        self.sim_hour: float = start_hour
        self._net_rng = np.random.default_rng(seed + 303)
        self._rtu_ids = sorted({b.rtu_id for b in BUSES} | {l.rtu_id for l in LINES})
        self.rtu_latency_ms: dict[str, float] = {r: 12.0 for r in self._rtu_ids}
        self.last_detection_latency_ms: float = 0.0
        self._env = simpy.Environment()
        self._sim_proc = self._env.process(self._clock_process())
        self._rtu_proc = self._env.process(self._rtu_network_process())

        # Subscribe detector consumer inbox directly to TelemetryBus (true MQTT/bus round-trip)
        self._rx_me_frames: list[MeasurementFrame] = []
        self._rx_sp_frames: list[SinglePointFrame] = []
        self._rx_cmd_frames: list[ControlCommandFrame] = []
        self.bus.subscribe(f"{self.bus.topic_prefix}/#", self._on_bus_frame)

        self._pending_commands: list[ControlCommandFrame] = []
        self._history: deque[dict[str, Any]] = deque(maxlen=120)
        self._alerts: deque[dict[str, Any]] = deque(maxlen=80)
        self._flisr_events: deque[dict[str, Any]] = deque(maxlen=40)
        self._flisr_active_restored_buses: list[str] = []
        self._last_flisr_inhibit_reason: str | None = None
        self._blocked_breaker_ttl: dict[str, int] = {}
        self.blocked_commands_total: int = 0
        self.estimated_mwh_saved: float = 0.0
        self.flisr_restorations_total: int = 0
        self.flisr_mwh_saved: float = 0.0
        self.last_state: dict[str, Any] | None = None

    def _clock_process(self):
        while True:
            yield self._env.timeout(1)

    def _rtu_network_process(self):
        """SimPy process modeling per-RTU polling delay & WAN jitter (ms)."""
        while True:
            for rtu in self._rtu_ids:
                base_ms = 8.0 if rtu == "RTU-SUB" else 18.0
                jitter = float(self._net_rng.normal(0.0, 3.2))
                self.rtu_latency_ms[rtu] = round(max(2.0, base_ms + jitter), 2)
            yield self._env.timeout(1)

    def _on_bus_frame(self, topic: str, payload: dict[str, Any]) -> None:
        """TelemetryBus subscriber callback reconstructing IEC-104 frames from wire JSON."""
        asdu = payload.get("asdu_type")
        if asdu == "M_ME_NC_1":
            self._rx_me_frames.append(MeasurementFrame.model_validate(payload))
        elif asdu == "M_SP_NA_1":
            self._rx_sp_frames.append(SinglePointFrame.model_validate(payload))
        elif asdu == "C_SC_NA_1":
            self._rx_cmd_frames.append(ControlCommandFrame.model_validate(payload))

    def reset(self, start_hour: float | None = None, seed: int | None = None) -> dict[str, Any]:
        with self._lock:
            if seed is not None:
                self.seed = seed
            if start_hour is not None:
                self.start_hour = start_hour

            self.feeder.reset(seed=self.seed)
            self.attack_engine.reset(seed=self.seed + 100)
            self.detector.reset_runtime_state()
            self.cyber.reset()

            self.tick = 0
            self.sim_hour = self.start_hour
            self._net_rng = np.random.default_rng(self.seed + 303)
            self._meter_rng = np.random.default_rng(self.seed + 404)
            self._env = simpy.Environment()
            self._sim_proc = self._env.process(self._clock_process())
            self._rtu_proc = self._env.process(self._rtu_network_process())
            self._rx_me_frames.clear()
            self._rx_sp_frames.clear()
            self._rx_cmd_frames.clear()
            self.last_detection_latency_ms = 0.0
            self._pending_commands.clear()
            self._history.clear()
            self._alerts.clear()
            self._flisr_events.clear()
            self._flisr_active_restored_buses.clear()
            self._last_flisr_inhibit_reason = None
            self._blocked_breaker_ttl.clear()
            self.blocked_commands_total = 0
            self.estimated_mwh_saved = 0.0
            self.flisr_restorations_total = 0
            self.flisr_mwh_saved = 0.0
            return self.step_once()

    def queue_manual_breaker(
        self,
        breaker_id: str,
        command: str,
        maintenance_authorized: bool = True,
        operator_id: str = "scada-operator",
        source_host: str = "ot-scada-hmi",
    ) -> None:
        with self._lock:
            lmeta = LINE_BY_BREAKER.get(breaker_id)
            rtu_id = lmeta.rtu_id if lmeta else "RTU-SUB"
            cmd_dir: str = "CLOSE" if command.upper() == "CLOSE" else "OPEN"
            if maintenance_authorized:
                # The operator console is the trusted channel: approving the action here
                # issues the work order the detector checks EXECUTE frames against.
                self.detector.physics.issue_work_order(
                    WorkOrder(
                        breaker_id=breaker_id,
                        operator_id=operator_id,
                        source_host=source_host,
                        valid_from_tick=self.tick + 1,
                        valid_to_tick=self.tick + 3,
                    )
                )
                # Authorized operator follows IEC-104 Select-Before-Operate (SELECT -> EXECUTE)
                sel_id = f"sbo-{self.tick + 1}-{breaker_id}"
                self._pending_commands.append(
                    ControlCommandFrame(
                        ioa=IOA_MAP[(breaker_id, "status")],
                        cot=6,
                        qualifier="SELECT",
                        sbo_select_id=sel_id,
                        tick=self.tick + 1,
                        rtu_id=rtu_id,
                        breaker_id=breaker_id,
                        command=cmd_dir,  # type: ignore[arg-type]
                        source_host=source_host,
                        operator_id=operator_id,
                        maintenance_authorized=True,
                        reason="sbo_select_manual_operator",
                    )
                )
            else:
                sel_id = None
            self._pending_commands.append(
                ControlCommandFrame(
                    ioa=IOA_MAP[(breaker_id, "status")],
                    cot=6,
                    qualifier="EXECUTE",
                    sbo_select_id=sel_id,
                    tick=self.tick + 1,
                    rtu_id=rtu_id,
                    breaker_id=breaker_id,
                    command=cmd_dir,  # type: ignore[arg-type]
                    source_host=source_host,
                    operator_id=operator_id,
                    maintenance_authorized=maintenance_authorized,
                    reason="manual_operator_command" if maintenance_authorized else "unverified_manual_trip",
                )
            )

    def trigger_demo_attack(self, kind: str) -> AttackScenario | None:
        with self._lock:
            if kind == "CLEAR":
                self.attack_engine.clear_scenarios()
                self.feeder.overload_multipliers.clear()
                return None
            sc = build_public_demo_scenario(kind, self.tick)
            if sc is not None:
                self.attack_engine.add_scenario(sc)
            return sc

    def add_scenario(self, scenario: AttackScenario) -> None:
        with self._lock:
            self.attack_engine.add_scenario(scenario)

    def restore_all_breakers(self) -> dict[str, Any]:
        """Restore all circuit breakers to their nominal normally-closed/open states."""
        with self._lock:
            self.attack_engine.clear_scenarios()
            self.feeder.overload_multipliers.clear()
            for line in LINES:
                self.feeder.set_breaker(line.breaker_id, line.normally_closed)
            self._flisr_active_restored_buses.clear()
            self._last_flisr_inhibit_reason = None
            self._blocked_breaker_ttl.clear()
            return self.step_once()

    def step_once(self) -> dict[str, Any]:
        with self._lock:
            self.tick += 1
            self.sim_hour = (self.start_hour + self.tick * self.dt_hours) % 24.0
            self._env.run(until=self._env.now + 1)

            # 1. Step optional CyberBattleSim lateral-movement stage
            cyber_payload = self.cyber.step(self.tick)
            if cyber_payload is not None:
                self.attack_engine.add_scenario(cyber_payload)

            # 2. Apply physical overload fault & benign contingencies (N-1 trafo, PV cloud transient)
            ov = self.attack_engine.get_physical_overload(self.tick)
            self.feeder.overload_multipliers.clear()
            if ov is not None:
                self.feeder.set_overload_fault(ov[0], ov[1])

            contingencies = self.attack_engine.get_benign_contingencies(self.tick)
            trafo_outages = contingencies["trafo_outages"]
            for tid in self.feeder.trafo_idx:
                self.feeder.set_transformer_in_service(tid, tid not in trafo_outages)
            self.feeder.set_pv_cloud_override(contingencies["pv_cloud_override"])
            # Planned-outage permits come from the work-management system, not the wire
            for wo in contingencies["work_orders"]:
                self.detector.physics.issue_work_order(WorkOrder(**wo))

            # 3. Solve physical grid truth & add sensor noise
            truth, scheduled = self.feeder.step(tick=self.tick, sim_hour=self.sim_hour)
            noisy = self.feeder.add_sensor_noise(truth)

            # 4. Encode clean telemetry as IEC-104 JSON frames
            clean_me, clean_sp = encode_snapshot_to_frames(noisy)

            # Record clean baseline ticks before any cyber mutation for replay capability
            any_cyber_active = any(
                sc.is_cyber_attack and sc.is_active(self.tick)
                for sc in self.attack_engine.scenarios
            )
            if not any_cyber_active:
                self.attack_engine.record_clean_tick(clean_me, clean_sp)

            # 5. Apply wire attacks (FDI / Replay / Rogue C_SC_NA_1)
            wire = self.attack_engine.apply(self.tick, clean_me, clean_sp)
            all_commands = list(self._pending_commands) + list(wire.commands)
            self._pending_commands.clear()

            # 6. Publish IEC-104 frames onto MQTT / in-process bus & consume via subscriber inbox
            self._rx_me_frames.clear()
            self._rx_sp_frames.clear()
            self._rx_cmd_frames.clear()
            t_pub_start = time.perf_counter()
            self._publish_frames(wire, all_commands)

            # 7. Reconstruct observed telemetry strictly from bus-subscribed wire frames & run detector
            rx_me = list(self._rx_me_frames)
            rx_sp = list(self._rx_sp_frames)
            rx_cmds = list(self._rx_cmd_frames)
            obs_snapshot = decode_frames_to_snapshot(noisy, rx_me, rx_sp)
            if self.trusted_meter_enabled:
                self.detector.physics.set_trusted_meter(*self._read_trusted_meter(truth))
            detection: DetectionResult = self.detector.detect(
                obs=obs_snapshot,
                commands=rx_cmds,
                defense_armed=self.defense_armed,
                mode=self.detector_mode,  # type: ignore[arg-type]
                z_threshold_override=self.z_threshold_override,
                ml_threshold_override=self.ml_threshold_override,
            )
            self.last_detection_latency_ms = round((time.perf_counter() - t_pub_start) * 1000.0, 3)

            # 8. Actuate allowed EXECUTE breaker commands on physical pandapower grid
            topology_changed = False
            for idx, cmd in enumerate(rx_cmds):
                dec = detection.command_decisions[idx]
                if cmd.qualifier == "SELECT":
                    continue
                if dec.decision == "ALLOW":
                    want_closed = cmd.command == "CLOSE"
                    if self.feeder.get_breaker_states().get(cmd.breaker_id) != want_closed:
                        self.feeder.set_breaker(cmd.breaker_id, want_closed)
                        topology_changed = True
                else:
                    self.blocked_commands_total += 1
                    self._blocked_breaker_ttl[cmd.breaker_id] = 6
                    self.cyber.correlate_ot_block(
                        source_host=cmd.source_host,
                        breaker_id=cmd.breaker_id,
                        tick=self.tick,
                    )
                    lmeta = LINE_BY_BREAKER.get(cmd.breaker_id)
                    if lmeta is not None:
                        lm_obs = truth.lines.get(lmeta.line_id)
                        if lm_obs is not None:
                            self.estimated_mwh_saved += max(0.0, lm_obs.p_from_mw) * (12.0 * self.dt_hours)

            for cb_id in list(self._blocked_breaker_ttl.keys()):
                self._blocked_breaker_ttl[cb_id] -= 1
                if self._blocked_breaker_ttl[cb_id] <= 0:
                    del self._blocked_breaker_ttl[cb_id]

            if topology_changed:
                truth = self.feeder.solve_current(
                    tick=self.tick,
                    sim_hour=self.sim_hour,
                    scheduled=scheduled,
                    accumulate_shed=False,
                )

            # 8b. Automated FLISR ring-tie restoration (CB_TIE_AB) when safe
            if self.flisr_enabled:
                tie_closed = self.feeder.get_breaker_states().get("CB_TIE_AB", False)
                if not tie_closed and truth.unsupplied_mw > 0.01:
                    safe, reason, restored_mw, restored_buses = self.feeder.simulate_tie_close_safety("CB_TIE_AB")
                    if safe:
                        flisr_cmd = ControlCommandFrame(
                            ioa=IOA_MAP[("CB_TIE_AB", "status")],
                            tick=self.tick,
                            rtu_id="RTU-SUB",
                            breaker_id="CB_TIE_AB",
                            command="CLOSE",
                            source_host="flisr-controller",
                            operator_id="flisr-auto-restore",
                            maintenance_authorized=True,
                            reason=f"flisr_auto_restore: {reason}",
                        )
                        self.bus.publish(f"command/{flisr_cmd.rtu_id}/{flisr_cmd.breaker_id}", flisr_cmd.model_dump())
                        all_commands.append(flisr_cmd)
                        self.feeder.set_breaker("CB_TIE_AB", True)
                        truth = self.feeder.solve_current(
                            tick=self.tick,
                            sim_hour=self.sim_hour,
                            scheduled=scheduled,
                            accumulate_shed=False,
                        )
                        self.flisr_restorations_total += 1
                        self.flisr_mwh_saved += restored_mw * self.dt_hours
                        self._flisr_active_restored_buses = restored_buses
                        self._last_flisr_inhibit_reason = None
                        self._flisr_events.appendleft({
                            "tick": self.tick,
                            "sim_hour": round(self.sim_hour, 2),
                            "action": "RESTORED",
                            "breaker_id": "CB_TIE_AB",
                            "restored_mw": round(restored_mw, 3),
                            "restored_buses": restored_buses,
                            "reason": reason,
                        })
                    elif reason != self._last_flisr_inhibit_reason:
                        self._last_flisr_inhibit_reason = reason
                        self._flisr_events.appendleft({
                            "tick": self.tick,
                            "sim_hour": round(self.sim_hour, 2),
                            "action": "INHIBITED",
                            "breaker_id": "CB_TIE_AB",
                            "restored_mw": 0.0,
                            "restored_buses": [],
                            "reason": reason,
                        })
                elif tie_closed and self._flisr_active_restored_buses:
                    backfed_mw = sum(
                        truth.buses[bid].p_load_mw
                        for bid in self._flisr_active_restored_buses
                        if bid in truth.buses and truth.buses[bid].energized
                    )
                    self.flisr_mwh_saved += backfed_mw * self.dt_hours

            self.feeder.finalize_tick_shed(truth)

            # 9. Record history & alerts BEFORE serializing so current tick is immediately present
            self._history.append({
                "tick": self.tick,
                "sim_hour": round(self.sim_hour, 2),
                "total_demand_mw": round(truth.total_demand_mw, 3),
                "total_served_mw": round(truth.total_served_mw, 3),
                "unsupplied_mw": round(truth.unsupplied_mw, 3),
                "pv_gen_mw": round(truth.pv_gen_mw, 3),
                "chi2_stat": detection.chi2_stat,
                "max_z_score": detection.max_z_score,
                "ml_anomaly_score": detection.ml_anomaly_score,
                "ml_threshold": round(self.detector.ml_threshold, 4),
                "replay_score": detection.replay_score,
                "is_alert": detection.is_alert,
            })

            if detection.is_alert:
                self._alerts.appendleft({
                    "tick": self.tick,
                    "sim_hour": round(self.sim_hour, 2),
                    "severity": detection.severity,
                    "predicted_attack": detection.predicted_attack.value,
                    "ground_truth_attack": wire.active_attack_type.value,
                    "confidence": round(detection.confidence, 2),
                    "physics_score": detection.physics_score,
                    "chi2_stat": detection.chi2_stat,
                    "affected_assets": detection.affected_assets,
                    "evidence": detection.evidence,
                    "blocked_commands": [
                        asdict(d) for d in detection.command_decisions if d.decision == "BLOCK"
                    ],
                })

            state = self._serialize_state(truth, obs_snapshot, wire, detection, all_commands)
            self.last_state = state
            return state

    def _read_trusted_meter(self, truth: GridSnapshot) -> tuple[float, float]:
        """Billing-meter reading of the transformer bank: physical truth + class-0.2S noise.

        Read from the meter's own authenticated channel, never from IEC-104 frames, so
        wire attacks (including a compromised RTU-SUB) cannot change it.
        """

        def read(value: float) -> float:
            sigma = SETTINGS.trusted_meter_rel_sigma * abs(value) + SETTINGS.trusted_meter_abs_sigma_mw
            return value + float(self._meter_rng.normal(0.0, sigma))

        return read(truth.trafo_total_p_mw), read(truth.trafo_total_q_mvar)

    def _publish_frames(self, wire: Any, commands: list[ControlCommandFrame]) -> None:
        for sp in wire.sp_frames:
            tag = "REPLAYED" if sp.ioa in wire.replayed_ioas else None
            self.bus.publish(f"status/{sp.rtu_id}/{sp.breaker_id}", sp.model_dump(), ui_tag=tag)

        for me in wire.me_frames:
            if me.ioa in wire.tampered_ioas:
                tag = "FDI_TAMPERED"
            elif me.ioa in wire.replayed_ioas:
                tag = "REPLAYED"
            else:
                tag = None
            self.bus.publish(
                f"telemetry/{me.rtu_id}/{me.asset_id}/{me.metric}", me.model_dump(), ui_tag=tag
            )

        for cmd in commands:
            self.bus.publish(f"command/{cmd.rtu_id}/{cmd.breaker_id}", cmd.model_dump())

    def _serialize_state(
        self,
        truth: GridSnapshot,
        obs: GridSnapshot,
        wire: Any,
        detection: DetectionResult,
        commands: list[ControlCommandFrame],
    ) -> dict[str, Any]:
        buses_payload = {}
        for bid, tbm in truth.buses.items():
            obm = obs.buses[bid]
            buses_payload[bid] = {
                "bus_id": bid,
                "rtu_id": tbm.rtu_id,
                "energized": tbm.energized,
                "true_vm_pu": round(tbm.vm_pu, 4),
                "true_vm_kv": round(tbm.vm_kv, 3),
                "true_p_load_mw": round(tbm.p_load_mw, 3),
                "true_p_gen_mw": round(tbm.p_gen_mw, 3),
                "obs_vm_pu": round(obm.vm_pu, 4),
                "obs_p_load_mw": round(obm.p_load_mw, 3),
                "obs_p_gen_mw": round(obm.p_gen_mw, 3),
            }

        lines_payload = {}
        for lid, tlm in truth.lines.items():
            olm = obs.lines[lid]
            lines_payload[lid] = {
                "line_id": lid,
                "breaker_id": tlm.breaker_id,
                "rtu_id": tlm.rtu_id,
                "from_bus": tlm.from_bus,
                "to_bus": tlm.to_bus,
                "true_closed": tlm.closed,
                "obs_closed": obs.breakers.get(tlm.breaker_id, olm.closed),
                "blocked_recently": tlm.breaker_id in self._blocked_breaker_ttl,
                "true_p_from_mw": round(tlm.p_from_mw, 3),
                "true_q_from_mvar": round(tlm.q_from_mvar, 3),
                "true_i_from_ka": round(tlm.i_from_ka, 4),
                "true_loading_percent": round(tlm.loading_percent, 1),
                "obs_p_from_mw": round(olm.p_from_mw, 3),
                "obs_q_from_mvar": round(olm.q_from_mvar, 3),
                "obs_i_from_ka": round(olm.i_from_ka, 4),
                "obs_loading_percent": round(olm.loading_percent, 1),
            }

        active_scenarios = [
            {
                "scenario_id": sc.scenario_id,
                "name": sc.name,
                "attack_type": sc.attack_type.value,
                "remaining_ticks": (sc.start_tick + sc.duration_ticks) - self.tick,
                "taxonomy": GRIDATTACKSIM_TAXONOMY[sc.attack_type],
            }
            for sc in self.attack_engine.scenarios
            if sc.is_active(self.tick)
        ]

        return {
            "tick": self.tick,
            "sim_hour": round(self.sim_hour, 2),
            "sim_time_str": f"{int(self.sim_hour):02d}:{int((self.sim_hour % 1) * 60):02d}",
            "running": self.running,
            "defense_armed": self.defense_armed,
            "flisr_enabled": self.flisr_enabled,
            "speed_hz": round(1.0 / max(0.25, self.tick_interval_sec), 2),
            "mqtt_mode": self.bus.mode,
            "mqtt_published_count": self.bus.published_count,
            "kpis": {
                "total_demand_mw": round(truth.total_demand_mw, 3),
                "total_served_mw": round(truth.total_served_mw, 3),
                "unsupplied_mw": round(truth.unsupplied_mw, 3),
                "pv_gen_mw": round(truth.pv_gen_mw, 3),
                "trafo_p_mw": round(truth.trafo_total_p_mw, 3),
                "obs_trafo_p_mw": round(obs.trafo_total_p_mw, 3),
                "cumulative_mwh_shed": round(truth.cumulative_mwh_shed, 4),
                "estimated_mwh_saved": round(self.estimated_mwh_saved, 4),
                "blocked_commands_total": self.blocked_commands_total,
                "flisr_restorations_total": self.flisr_restorations_total,
                "flisr_mwh_saved": round(self.flisr_mwh_saved, 4),
            },
            "buses": buses_payload,
            "lines": lines_payload,
            "detection": {
                "is_alert": detection.is_alert,
                "severity": detection.severity,
                "confidence": round(detection.confidence, 3),
                "predicted_attack": detection.predicted_attack.value,
                "ground_truth_attack": wire.active_attack_type.value,
                "physics_score": detection.physics_score,
                "ml_anomaly_score": detection.ml_anomaly_score,
                "ml_threshold": round(self.detector.ml_threshold, 4),
                "chi2_stat": detection.chi2_stat,
                "max_z_score": detection.max_z_score,
                "max_kcl_mw": detection.max_kcl_mw,
                "replay_score": detection.replay_score,
                "topology_mismatch_count": detection.topology_mismatch_count,
                "wls_converged": detection.wls_converged,
                "wls_bad_data_detected": detection.wls_bad_data_detected,
                "wls_chi2": detection.wls_chi2,
                "trusted_meter_z": detection.trusted_meter_z,
                "estimated_buses": detection.estimated_buses,
                "detection_latency_ms": self.last_detection_latency_ms,
                "rtu_latency_ms": dict(self.rtu_latency_ms),
                "affected_assets": detection.affected_assets,
                "evidence": detection.evidence,
                "command_decisions": [asdict(d) for d in detection.command_decisions],
                "bus_kcl_mw": detection.bus_kcl_mw,
                "line_max_z": detection.line_max_z,
            },
            "active_scenarios": active_scenarios,
            "recent_commands": [c.model_dump() for c in commands],
            "recent_frames": self.bus.recent_frames(45),
            "cyber": self.cyber.to_dict(),
            "history": list(self._history),
            "alerts": list(self._alerts)[:25],
            "flisr_events": list(self._flisr_events)[:20],
        }

    def get_full_state(self) -> dict[str, Any]:
        with self._lock:
            if self.last_state is None:
                return self.step_once()
            self.last_state["running"] = self.running
            self.last_state["defense_armed"] = self.defense_armed
            self.last_state["flisr_enabled"] = self.flisr_enabled
            self.last_state["speed_hz"] = round(1.0 / max(0.25, self.tick_interval_sec), 2)
            self.last_state["cyber"] = self.cyber.to_dict()
            return self.last_state
