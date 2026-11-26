# Catch the False Breaker

**A Defensive OT/SCADA Digital Twin on a Synthetic Moldova-like 110/10 kV Feeder**

> **Scope & Risk Disclaimer:** This repository is strictly a **defensive simulation testbed**. No real utility data, physical SCADA hardware, or live IEC-104 protocol stacks are connected. No documented Moldovan SCADA incident is modeled or implied; the Chisinau-Est 110/10 kV feeder is an original synthetic topology designed for defensive grid-security evaluation.

---

## What It Does

**Catch the False Breaker** streams synthetic IEC 60870-5-104-like JSON telemetry (`M_ME_NC_1`, `M_SP_NA_1`, `C_SC_NA_1`) over MQTT (with automatic in-process fallback when Mosquitto is absent) from a `pandapower` AC power-flow twin orchestrated by `simpy`, injects hidden cyber attacks following the **GridAttackSim** taxonomy, and detects/blocks false telemetry and rogue breaker commands from AC power-flow physics **before load is lost**.

### Core Architecture

| Layer | Implementation | Key Files |
| :--- | :--- | :--- |
| **Grid Physics Twin** | `pandapower` 11-bus, 10-line, dual 25 MVA 110/10 kV feeder (Hospital, District Heating/Water, Residential, Commercial, Telecom, Industrial, Cold Storage, 1.8 MW Solar PV, Normally-Open Ring Tie) | [`backend/src/grid/moldova_feeder.py`](backend/src/grid/moldova_feeder.py), [`backend/src/grid/topology_meta.py`](backend/src/grid/topology_meta.py) |
| **IEC-104 / MQTT Bus** | Pydantic `M_ME_NC_1`, `M_SP_NA_1`, `C_SC_NA_1` JSON ASDUs over `paho-mqtt` + wildcard in-process fallback | [`backend/src/telemetry/iec104.py`](backend/src/telemetry/iec104.py), [`backend/src/telemetry/bus.py`](backend/src/telemetry/bus.py) |
| **Sealed Attack Library** | GridAttackSim taxonomy (`FDI_MEASUREMENT`, `REPLAY_TELEMETRY`, `ROGUE_BREAKER_CMD`, `COORDINATED_BLIND_TRIP`, plus `BENIGN_OVERLOAD_FAULT` control). Never imported by the detector | [`backend/src/attacks/taxonomy.py`](backend/src/attacks/taxonomy.py), [`backend/src/attacks/sealed_library.py`](backend/src/attacks/sealed_library.py) |
| **Physics + ML Detector** | AC residual estimator ($S=\sqrt{3}VI$, Ohm's-law $\Delta V$, bus KCL, $I^2R$ loss, WLS $\chi^2$), per-RTU noise-floor replay detector, command guard (out-of-band work orders + SBO + physics fault check for OPEN; tie-paralleling and fault-lockout checks for CLOSE), and clean-trained `IsolationForest` | [`backend/src/detector/physics_se.py`](backend/src/detector/physics_se.py), [`backend/src/detector/anomaly_model.py`](backend/src/detector/anomaly_model.py) |
| **CyberBattleSim Stage** | Purdue L4→L1 IT-to-OT lateral-movement graph with MITRE ICS techniques and SOC node isolation | [`backend/src/cyber/lateral_movement.py`](backend/src/cyber/lateral_movement.py) |
| **Paired A/B Benchmark** | Evaluates TPR, FPR, detection latency, and MWh shed with vs without detector across 30 sealed attack & control scenarios (23 attacks, 7 benign controls) | [`backend/src/evaluation/benchmark.py`](backend/src/evaluation/benchmark.py) |
| **Operator Dashboard** | React + Vite + TypeScript + Tailwind SPA with live SVG single-line diagram, clickable breakers, Recharts diagnostics, and benchmark scorecard | [`frontend/src/App.tsx`](frontend/src/App.tsx) |

---

## Quickstart (Local Dev)

### 1. Backend (`uv` + Python 3.12)
```bash
cd backend
uv venv --python 3.12 --allow-existing
uv sync --extra dev
uv run uvicorn src.api.app:app --host 0.0.0.0 --port 8000 --reload
```

### 2. Frontend (`pnpm`)
```bash
cd frontend
pnpm install
pnpm dev --port 5173
```
Open **http://localhost:5173** in your browser.

### 3. Run Tests & Sealed Evaluation Benchmark
```bash
cd backend
uv run pytest -v
uv run python -m src.evaluation.benchmark
```

### 4. Full Stack with Real Mosquitto MQTT Broker (Docker)
```bash
docker compose up --build
```
