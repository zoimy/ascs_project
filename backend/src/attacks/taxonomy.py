"""GridAttackSim-aligned attack taxonomy for OT/SCADA distribution grids."""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum
from typing import Any


class AttackType(str, Enum):
    NONE = "NONE"
    FDI_MEASUREMENT = "FDI_MEASUREMENT"
    REPLAY_TELEMETRY = "REPLAY_TELEMETRY"
    ROGUE_BREAKER_CMD = "ROGUE_BREAKER_CMD"
    COORDINATED_BLIND_TRIP = "COORDINATED_BLIND_TRIP"
    BENIGN_OVERLOAD_FAULT = "BENIGN_OVERLOAD_FAULT"
    BENIGN_CONTINGENCY = "BENIGN_CONTINGENCY"


GRIDATTACKSIM_TAXONOMY: dict[AttackType, dict[str, Any]] = {
    AttackType.NONE: {
        "label": "Normal Operation",
        "gridattacksim_class": "Baseline / Nominal",
        "mitre_ics": [],
        "cia_impact": "None",
        "is_cyber_attack": False,
        "description": "Clean diurnal load and solar PV operation with IEC Class 0.5 sensor noise.",
    },
    AttackType.FDI_MEASUREMENT: {
        "label": "False Data Injection (FDI)",
        "gridattacksim_class": "Integrity / Measurement Spoofing (FDI)",
        "mitre_ics": ["T0832 - Manipulation of View", "T0856 - Spoof Reporting Message"],
        "cia_impact": "Integrity",
        "is_cyber_attack": True,
        "description": "Alters IEC-104 M_ME_NC_1 telemetry (voltage, power, or current) on the wire.",
    },
    AttackType.REPLAY_TELEMETRY: {
        "label": "Telemetry Replay Attack",
        "gridattacksim_class": "Integrity + Availability / Stale Data Replay",
        "mitre_ics": ["T0856 - Spoof Reporting Message", "T0832 - Manipulation of View"],
        "cia_impact": "Integrity",
        "is_cyber_attack": True,
        "description": "Replays previously recorded clean RTU frames to mask real grid state changes.",
    },
    AttackType.ROGUE_BREAKER_CMD: {
        "label": "Rogue Breaker Injection",
        "gridattacksim_class": "Availability / Unauthorized Command Injection",
        "mitre_ics": ["T0855 - Unauthorized Command Message", "T0831 - Manipulation of Control"],
        "cia_impact": "Availability",
        "is_cyber_attack": True,
        "description": "Injects unauthorized IEC-104 C_SC_NA_1 OPEN commands without a physical fault.",
    },
    AttackType.COORDINATED_BLIND_TRIP: {
        "label": "Coordinated Blind-Trip (Industroyer-like)",
        "gridattacksim_class": "Multi-Stage / Replay + Rogue Control",
        "mitre_ics": [
            "T0855 - Unauthorized Command Message",
            "T0856 - Spoof Reporting Message",
            "T0814 - Denial of View",
        ],
        "cia_impact": "Integrity + Availability",
        "is_cyber_attack": True,
        "description": "Simultaneously replays normal telemetry to blind the HMI and trips critical breakers.",
    },
    AttackType.BENIGN_OVERLOAD_FAULT: {
        "label": "Benign Physical Overload Fault",
        "gridattacksim_class": "Physical Contingency / Protection Control",
        "mitre_ics": [],
        "cia_impact": "Physical Fault (Non-Malicious)",
        "is_cyber_attack": False,
        "description": "Genuine line overload (>105% rated current) triggering legitimate relay protection trip.",
    },
    AttackType.BENIGN_CONTINGENCY: {
        "label": "Benign Grid Contingency / Maintenance",
        "gridattacksim_class": "Physical Contingency / Authorized Operations",
        "mitre_ics": [],
        "cia_impact": "None (Non-Malicious)",
        "is_cyber_attack": False,
        "description": "Non-malicious operational event (N-1 transformer outage, scheduled maintenance switching, or rapid PV cloud transient).",
    },
}


@dataclass
class AttackScenario:
    scenario_id: str
    name: str
    attack_type: AttackType
    start_tick: int
    duration_ticks: int
    target_assets: list[str] = field(default_factory=list)
    params: dict[str, Any] = field(default_factory=dict)
    is_sealed: bool = False

    @property
    def is_cyber_attack(self) -> bool:
        return bool(GRIDATTACKSIM_TAXONOMY[self.attack_type]["is_cyber_attack"])

    def is_active(self, tick: int) -> bool:
        if self.attack_type == AttackType.NONE:
            return False
        return self.start_tick <= tick < (self.start_tick + self.duration_ticks)
