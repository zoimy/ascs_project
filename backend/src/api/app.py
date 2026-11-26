"""FastAPI backend exposing real-time grid telemetry, attack injection, cyber stage, and benchmark."""

from __future__ import annotations

import asyncio
import json
from contextlib import asynccontextmanager
from typing import Any, Literal

from fastapi import Body, FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from src.attacks.taxonomy import AttackType, GRIDATTACKSIM_TAXONOMY
from src.config import SETTINGS
from src.evaluation.benchmark import (
    run_ab_live_comparison,
    run_ablation_benchmark,
    run_sealed_benchmark,
)
from src.grid.topology_meta import LINE_BY_BREAKER, export_topology_dict
from src.sim.engine import DigitalTwinEngine

REPORT_PATH = SETTINGS.benchmark_report_path


class SimControlReq(BaseModel):
    action: Literal["play", "pause", "step", "reset", "set_speed", "set_defense", "set_flisr", "restore_breakers"]
    defense_armed: bool | None = None
    flisr_enabled: bool | None = None
    speed_hz: float | None = None
    start_hour: float | None = None


class BenchmarkRunReq(BaseModel):
    seed: int = 2026


class AbRunReq(BaseModel):
    kind: Literal[
        "COORDINATED_BLIND_TRIP",
        "ROGUE_BREAKER_CMD",
        "FDI_MEASUREMENT",
        "REPLAY_TELEMETRY",
    ] = "COORDINATED_BLIND_TRIP"
    seed: int = 2026
    ticks: int = 20


class BreakerCommandReq(BaseModel):
    breaker_id: str
    command: Literal["OPEN", "CLOSE"]
    maintenance_authorized: bool = True
    operator_id: str = "operator-chisinau"
    source_host: str = "ot-scada-hmi"


class AttackTriggerReq(BaseModel):
    kind: Literal[
        "FDI_MEASUREMENT",
        "REPLAY_TELEMETRY",
        "ROGUE_BREAKER_CMD",
        "COORDINATED_BLIND_TRIP",
        "BENIGN_OVERLOAD_FAULT",
        "CLEAR",
    ]


class CyberActionReq(BaseModel):
    action: Literal["start_intrusion", "step", "isolate_node", "reset", "set_soar"]
    node_id: str | None = None
    profile: str = "industroyer_apt"
    soar_auto_isolate: bool | None = None


class TwinRuntime:
    def __init__(self) -> None:
        self.engine = DigitalTwinEngine(seed=42, start_hour=9.0)
        self.engine.step_once()
        self.clients: set[WebSocket] = set()
        self.latest_benchmark: dict[str, Any] | None = None
        # Name of the long-running evaluation in progress ("sealed" / "ablation"), if any.
        # Only one may run at a time: they share this process with the live twin, and two
        # concurrent sealed runs previously took ~50 min each instead of ~8.
        self.benchmark_running: str | None = None
        if REPORT_PATH.exists():
            try:
                self.latest_benchmark = json.loads(REPORT_PATH.read_text(encoding="utf-8"))
            except Exception:
                self.latest_benchmark = None
        self._task: asyncio.Task | None = None

    async def broadcast(self, state: dict[str, Any]) -> None:
        if not self.clients:
            return
        msg = json.dumps({"type": "tick", "data": state})
        dead: list[WebSocket] = []
        for ws in list(self.clients):
            try:
                await ws.send_text(msg)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.clients.discard(ws)

    async def loop(self) -> None:
        while True:
            try:
                if self.engine.running:
                    state = await asyncio.to_thread(self.engine.step_once)
                    await self.broadcast(state)
                await asyncio.sleep(max(0.25, self.engine.tick_interval_sec))
            except asyncio.CancelledError:
                break
            except Exception:
                await asyncio.sleep(0.5)


runtime: TwinRuntime | None = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    global runtime
    runtime = TwinRuntime()
    runtime._task = asyncio.create_task(runtime.loop())
    try:
        yield
    finally:
        if runtime._task is not None:
            runtime._task.cancel()
        runtime.engine.bus.close()


app = FastAPI(
    title="Catch the False Breaker — Defensive OT/SCADA Digital Twin",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _rt() -> TwinRuntime:
    assert runtime is not None
    return runtime


@app.get("/api/health")
def get_health() -> dict[str, Any]:
    rt = _rt()
    st = rt.engine.get_full_state()
    return {
        "status": "ok",
        "tick": st["tick"],
        "mqtt_mode": st["mqtt_mode"],
        "defense_armed": st["defense_armed"],
        "running": st["running"],
    }


@app.get("/api/topology")
def get_topology() -> dict[str, Any]:
    return {
        **export_topology_dict(),
        "taxonomy": {k.value: v for k, v in GRIDATTACKSIM_TAXONOMY.items() if k != AttackType.NONE},
    }


@app.get("/api/state")
def get_state() -> dict[str, Any]:
    return _rt().engine.get_full_state()


@app.post("/api/sim/control")
async def control_sim(req: SimControlReq) -> dict[str, Any]:
    rt = _rt()
    eng = rt.engine
    if req.action == "play":
        eng.running = True
    elif req.action == "pause":
        eng.running = False
    elif req.action == "set_defense" and req.defense_armed is not None:
        eng.defense_armed = req.defense_armed
    elif req.action == "set_flisr" and req.flisr_enabled is not None:
        eng.flisr_enabled = req.flisr_enabled
    elif req.action == "set_speed" and req.speed_hz is not None:
        hz = max(0.3, min(4.0, req.speed_hz))
        eng.tick_interval_sec = 1.0 / hz
    elif req.action == "reset":
        state = await asyncio.to_thread(eng.reset, req.start_hour)
        await rt.broadcast(state)
        return state
    elif req.action == "step":
        state = await asyncio.to_thread(eng.step_once)
        await rt.broadcast(state)
        return state
    elif req.action == "restore_breakers":
        state = await asyncio.to_thread(eng.restore_all_breakers)
        await rt.broadcast(state)
        return state

    state = eng.get_full_state()
    await rt.broadcast(state)
    return state


@app.post("/api/sim/breaker")
async def manual_breaker(req: BreakerCommandReq) -> dict[str, Any]:
    if req.breaker_id not in LINE_BY_BREAKER:
        raise HTTPException(status_code=400, detail=f"Unknown breaker_id: {req.breaker_id}")
    rt = _rt()
    rt.engine.queue_manual_breaker(
        breaker_id=req.breaker_id,
        command=req.command,
        maintenance_authorized=req.maintenance_authorized,
        operator_id=req.operator_id,
        source_host=req.source_host,
    )
    state = await asyncio.to_thread(rt.engine.step_once)
    await rt.broadcast(state)
    return state


@app.post("/api/attacks/trigger")
async def trigger_attack(req: AttackTriggerReq) -> dict[str, Any]:
    rt = _rt()
    sc = rt.engine.trigger_demo_attack(req.kind)
    state = await asyncio.to_thread(rt.engine.step_once)
    await rt.broadcast(state)
    return {
        "triggered": req.kind,
        "scenario_id": sc.scenario_id if sc else None,
        "state": state,
    }


@app.post("/api/cyber/action")
async def cyber_action(req: CyberActionReq) -> dict[str, Any]:
    rt = _rt()
    eng = rt.engine
    if req.action == "start_intrusion":
        try:
            eng.cyber.start_intrusion(tick=eng.tick, profile=req.profile)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
    elif req.action == "step":
        payload = eng.cyber.step(tick=eng.tick, force=True)
        if payload is not None:
            eng.add_scenario(payload)
    elif req.action == "isolate_node" and req.node_id:
        eng.cyber.isolate_node(req.node_id, tick=eng.tick)
    elif req.action == "set_soar" and req.soar_auto_isolate is not None:
        eng.cyber.soar_auto_isolate = req.soar_auto_isolate
    elif req.action == "reset":
        eng.cyber.reset()

    state = eng.get_full_state()
    await rt.broadcast(state)
    return state


@app.get("/api/benchmark/latest")
def get_latest_benchmark() -> dict[str, Any]:
    rt = _rt()
    return {
        "available": rt.latest_benchmark is not None,
        "report": rt.latest_benchmark,
        "running": rt.benchmark_running,
    }


def _claim_benchmark_slot(rt: TwinRuntime, kind: str) -> None:
    """Reserve the single evaluation slot or reject with 409.

    Check-and-set happens on the event loop thread with no `await` in between,
    so two requests cannot both claim the slot.
    """
    if rt.benchmark_running is not None:
        raise HTTPException(
            status_code=409,
            detail=f"A {rt.benchmark_running} benchmark is already running; "
            "its results will appear when it finishes.",
        )
    rt.benchmark_running = kind


@app.post("/api/benchmark/run")
async def run_benchmark(req: BenchmarkRunReq | None = Body(default=None)) -> dict[str, Any]:
    rt = _rt()
    seed = req.seed if req is not None else 2026
    _claim_benchmark_slot(rt, "sealed")
    try:
        report = await asyncio.to_thread(run_sealed_benchmark, seed, REPORT_PATH)
    finally:
        rt.benchmark_running = None
    rt.latest_benchmark = report
    return {"available": True, "report": report}


@app.post("/api/benchmark/ablation")
async def run_ablation(req: BenchmarkRunReq | None = Body(default=None)) -> dict[str, Any]:
    rt = _rt()
    seed = req.seed if req is not None else 2026
    _claim_benchmark_slot(rt, "ablation")
    try:
        return await asyncio.to_thread(run_ablation_benchmark, seed)
    finally:
        rt.benchmark_running = None


@app.post("/api/ab/run")
async def run_ab_split(req: AbRunReq | None = Body(default=None)) -> dict[str, Any]:
    r = req if req is not None else AbRunReq()
    try:
        return await asyncio.to_thread(run_ab_live_comparison, r.kind, r.seed, r.ticks)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.websocket("/ws/telemetry")
async def telemetry_ws(websocket: WebSocket) -> None:
    rt = _rt()
    await websocket.accept()
    rt.clients.add(websocket)
    try:
        await websocket.send_text(json.dumps({"type": "tick", "data": rt.engine.get_full_state()}))
        while True:
            # Keep socket alive; ignore client pings
            await websocket.receive_text()
    except WebSocketDisconnect:
        rt.clients.discard(websocket)
    except Exception:
        rt.clients.discard(websocket)
