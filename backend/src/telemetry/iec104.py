"""IEC 60870-5-104-like JSON ASDU schemas and snapshot encoding/decoding."""

from __future__ import annotations

from copy import deepcopy
from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, Field

from src.grid.moldova_feeder import BusMeasurement, GridSnapshot, LineMeasurement
from src.grid.topology_meta import BUS_BY_ID, LINE_BY_ID


class MeasurementFrame(BaseModel):
    """IEC 60870-5-104 Type 13 (M_ME_NC_1) short floating-point telemetry frame."""

    asdu_type: Literal["M_ME_NC_1"] = "M_ME_NC_1"
    ioa: int
    ca: int = 1041
    cot: int = 3  # 3 = spontaneous / cyclic
    tick: int
    rtu_id: str
    asset_kind: Literal["bus", "line", "trafo"]
    asset_id: str
    metric: str
    value: float
    unit: str
    quality: Literal["VALID", "SUSPECT_TAMPERED", "REPLAYED"] = "VALID"
    ts_iso: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class SinglePointFrame(BaseModel):
    """IEC 60870-5-104 Type 1 (M_SP_NA_1) single-point breaker status frame."""

    asdu_type: Literal["M_SP_NA_1"] = "M_SP_NA_1"
    ioa: int
    ca: int = 1041
    cot: int = 3
    tick: int
    rtu_id: str
    breaker_id: str
    value: Literal[0, 1]  # 1 = CLOSED, 0 = OPEN
    state_label: Literal["CLOSED", "OPEN"]
    quality: Literal["VALID", "SUSPECT_TAMPERED", "REPLAYED"] = "VALID"
    ts_iso: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class ControlCommandFrame(BaseModel):
    """IEC 60870-5-104 Type 45 (C_SC_NA_1) single-command breaker actuation frame."""

    asdu_type: Literal["C_SC_NA_1"] = "C_SC_NA_1"
    ioa: int
    ca: int = 1041
    cot: int = 6  # 6 = activation, 7 = activation confirmation
    qualifier: Literal["SELECT", "EXECUTE"] = "EXECUTE"
    sbo_select_id: str | None = None
    tick: int
    rtu_id: str
    breaker_id: str
    command: Literal["OPEN", "CLOSE"]
    source_host: str = "ot-scada-hmi"
    operator_id: str = "operator-chisinau"
    maintenance_authorized: bool = False
    reason: str = "scheduled"
    ts_iso: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


# Deterministic IOA numbering map so frames look like real RTU addressing
_IOA_COUNTER = 1000
IOA_MAP: dict[tuple[str, str], int] = {}

for _b in BUS_BY_ID:
    for _m in ("vm_pu", "p_load_mw", "q_load_mvar", "p_gen_mw"):
        _IOA_COUNTER += 1
        IOA_MAP[(_b, _m)] = _IOA_COUNTER

for _l in LINE_BY_ID:
    for _m in ("p_from_mw", "q_from_mvar", "p_to_mw", "q_to_mvar", "i_from_ka", "loading_percent"):
        _IOA_COUNTER += 1
        IOA_MAP[(_l, _m)] = _IOA_COUNTER
    _IOA_COUNTER += 1
    IOA_MAP[(LINE_BY_ID[_l].breaker_id, "status")] = _IOA_COUNTER

IOA_MAP[("TRAFO_BANK", "p_mw")] = 9001
IOA_MAP[("TRAFO_BANK", "q_mvar")] = 9002


def encode_snapshot_to_frames(
    snapshot: GridSnapshot,
) -> tuple[list[MeasurementFrame], list[SinglePointFrame]]:
    """Serialize a GridSnapshot into IEC-104-like M_ME_NC_1 and M_SP_NA_1 JSON frames."""
    ts = datetime.now(timezone.utc).isoformat()
    me_frames: list[MeasurementFrame] = []
    sp_frames: list[SinglePointFrame] = []

    for bid, bm in snapshot.buses.items():
        for metric, val, unit in (
            ("vm_pu", bm.vm_pu, "pu"),
            ("p_load_mw", bm.p_load_mw, "MW"),
            ("q_load_mvar", bm.q_load_mvar, "MVAr"),
            ("p_gen_mw", bm.p_gen_mw, "MW"),
        ):
            me_frames.append(
                MeasurementFrame(
                    ioa=IOA_MAP[(bid, metric)],
                    tick=snapshot.tick,
                    rtu_id=bm.rtu_id,
                    asset_kind="bus",
                    asset_id=bid,
                    metric=metric,
                    value=round(val, 5),
                    unit=unit,
                    ts_iso=ts,
                )
            )

    for lid, lm in snapshot.lines.items():
        for metric, val, unit in (
            ("p_from_mw", lm.p_from_mw, "MW"),
            ("q_from_mvar", lm.q_from_mvar, "MVAr"),
            ("p_to_mw", lm.p_to_mw, "MW"),
            ("q_to_mvar", lm.q_to_mvar, "MVAr"),
            ("i_from_ka", lm.i_from_ka, "kA"),
            ("loading_percent", lm.loading_percent, "%"),
        ):
            me_frames.append(
                MeasurementFrame(
                    ioa=IOA_MAP[(lid, metric)],
                    tick=snapshot.tick,
                    rtu_id=lm.rtu_id,
                    asset_kind="line",
                    asset_id=lid,
                    metric=metric,
                    value=round(val, 5),
                    unit=unit,
                    ts_iso=ts,
                )
            )

        closed = snapshot.breakers.get(lm.breaker_id, lm.closed)
        sp_frames.append(
            SinglePointFrame(
                ioa=IOA_MAP[(lm.breaker_id, "status")],
                tick=snapshot.tick,
                rtu_id=lm.rtu_id,
                breaker_id=lm.breaker_id,
                value=1 if closed else 0,
                state_label="CLOSED" if closed else "OPEN",
                ts_iso=ts,
            )
        )

    for metric, val, unit in (
        ("p_mw", snapshot.trafo_total_p_mw, "MW"),
        ("q_mvar", snapshot.trafo_total_q_mvar, "MVAr"),
    ):
        me_frames.append(
            MeasurementFrame(
                ioa=IOA_MAP[("TRAFO_BANK", metric)],
                tick=snapshot.tick,
                rtu_id="RTU-SUB",
                asset_kind="trafo",
                asset_id="TRAFO_BANK",
                metric=metric,
                value=round(val, 5),
                unit=unit,
                ts_iso=ts,
            )
        )

    return me_frames, sp_frames


def decode_frames_to_snapshot(
    base_template: GridSnapshot,
    me_frames: list[MeasurementFrame],
    sp_frames: list[SinglePointFrame],
) -> GridSnapshot:
    """Reconstruct an observed GridSnapshot strictly from received IEC-104 frames."""
    obs = deepcopy(base_template)

    for sp in sp_frames:
        obs.breakers[sp.breaker_id] = sp.value == 1
        if sp.breaker_id in {l.breaker_id for l in obs.lines.values()}:
            for lm in obs.lines.values():
                if lm.breaker_id == sp.breaker_id:
                    lm.closed = sp.value == 1

    for me in me_frames:
        if me.asset_kind == "bus" and me.asset_id in obs.buses:
            bm: BusMeasurement = obs.buses[me.asset_id]
            setattr(bm, me.metric, me.value)
            if me.metric == "vm_pu":
                bm.vm_kv = me.value * BUS_BY_ID[me.asset_id].vn_kv
                bm.energized = me.value >= 0.15
        elif me.asset_kind == "line" and me.asset_id in obs.lines:
            lm: LineMeasurement = obs.lines[me.asset_id]
            setattr(lm, me.metric, me.value)
        elif me.asset_kind == "trafo":
            if me.metric == "p_mw":
                obs.trafo_total_p_mw = me.value
            elif me.metric == "q_mvar":
                obs.trafo_total_q_mvar = me.value

    obs.total_served_mw = sum(b.p_load_mw for b in obs.buses.values())
    obs.pv_gen_mw = sum(b.p_gen_mw for b in obs.buses.values())
    return obs
