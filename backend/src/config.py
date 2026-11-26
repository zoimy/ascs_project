"""Central configuration for the defensive OT/SCADA digital twin."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

_DEFAULT_REPORT_PATH = Path(__file__).resolve().parents[1] / "benchmark_report.json"


@dataclass(frozen=True)
class Settings:
    # Where the sealed benchmark report is written and loaded at startup. Docker points
    # this at a named volume so the report survives `docker compose down` and rebuilds.
    benchmark_report_path: Path = Path(os.getenv("BENCHMARK_REPORT_PATH", str(_DEFAULT_REPORT_PATH)))
    mqtt_host: str = os.getenv("MQTT_HOST", "127.0.0.1")
    mqtt_port: int = int(os.getenv("MQTT_PORT", "1883"))
    mqtt_topic_prefix: str = os.getenv("MQTT_TOPIC_PREFIX", "moldova/scada/iec104")
    # Each simulation tick advances 5.0 grid-minutes (12 ticks = 1 hour)
    # so short evaluation episodes accumulate realistic MWh load-shed metrics.
    sim_dt_minutes: float = float(os.getenv("SIM_DT_MINUTES", "5.0"))
    live_tick_interval_sec: float = float(os.getenv("LIVE_TICK_INTERVAL_SEC", "1.0"))

    # IEC Class 0.5 measurement noise (1-sigma)
    sigma_vm_pu: float = 0.0025
    sigma_p_mw: float = 0.018
    sigma_q_mvar: float = 0.012
    sigma_i_ka: float = 0.0025

    # Physics detector parameters (calibrated purely on physical noise tolerances & 37-DOF chi-square)
    z_threshold: float = 4.6
    chi2_warn_threshold: float = 48.0
    chi2_alert_threshold: float = 65.0
    kcl_mw_threshold: float = 0.26
    replay_sigma_tol: float = 0.28
    overload_fault_loading_pct: float = 103.0
    voltage_fault_low_pu: float = 0.90
    voltage_fault_high_pu: float = 1.09

    # Trusted interface meter on the 110/10 kV transformer bank: a billing-grade (IEC class
    # 0.2S) meter read over an authenticated channel outside IEC-104, so an attacker on the
    # SCADA wire cannot alter it. 1-sigma = rel * |reading| + abs.
    trusted_meter_rel_sigma: float = 0.001
    trusted_meter_abs_sigma_mw: float = 0.005


SETTINGS = Settings()
