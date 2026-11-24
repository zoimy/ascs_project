"""Static topology metadata & SVG layout for the synthetic Moldova-like 110/10 kV feeder.

Scope notice: This is an entirely synthetic defensive testbed modeled on a typical
Moldovan 110/10 kV urban-suburban distribution substation (Chisinau-Est profile) with
critical civic, residential, and industrial+PV feeders. No real utility data, protocol
stacks, or field devices are connected.
"""

from __future__ import annotations

from dataclasses import dataclass, asdict


@dataclass(frozen=True)
class BusMeta:
    bus_id: str
    label: str
    vn_kv: float
    feeder: str
    rtu_id: str
    criticality: str  # "transmission" | "substation" | "critical" | "priority" | "standard"
    load_name: str | None
    base_p_mw: float
    base_q_mvar: float
    has_pv: bool
    pv_peak_mw: float
    x: float
    y: float


@dataclass(frozen=True)
class LineMeta:
    line_id: str
    from_bus: str
    to_bus: str
    breaker_id: str
    rtu_id: str
    length_km: float
    r_ohm_per_km: float
    x_ohm_per_km: float
    c_nf_per_km: float
    max_i_ka: float
    normally_closed: bool
    label: str


BUSES: tuple[BusMeta, ...] = (
    BusMeta(
        bus_id="B0_110kV_Moldelectrica",
        label="110 kV Moldelectrica Grid",
        vn_kv=110.0,
        feeder="GRID",
        rtu_id="RTU-SUB",
        criticality="transmission",
        load_name=None,
        base_p_mw=0.0,
        base_q_mvar=0.0,
        has_pv=False,
        pv_peak_mw=0.0,
        x=480,
        y=52,
    ),
    BusMeta(
        bus_id="B1_10kV_Chisinau_Est",
        label="10 kV Chisinau-Est Main Bus",
        vn_kv=10.0,
        feeder="SUB",
        rtu_id="RTU-SUB",
        criticality="substation",
        load_name=None,
        base_p_mw=0.0,
        base_q_mvar=0.0,
        has_pv=False,
        pv_peak_mw=0.0,
        x=480,
        y=168,
    ),
    # Feeder A: Critical Civic (Hospital + District Heating / Water Pump)
    BusMeta(
        bus_id="B2_10kV_Spital_Nod",
        label="Spital Junction",
        vn_kv=10.0,
        feeder="FA",
        rtu_id="RTU-FA",
        criticality="critical",
        load_name="Civic Auxiliary",
        base_p_mw=0.45,
        base_q_mvar=0.14,
        has_pv=False,
        pv_peak_mw=0.0,
        x=185,
        y=295,
    ),
    BusMeta(
        bus_id="B3_10kV_Spital_Regional",
        label="Spitalul Regional",
        vn_kv=10.0,
        feeder="FA",
        rtu_id="RTU-FA",
        criticality="critical",
        load_name="Regional Hospital",
        base_p_mw=2.75,
        base_q_mvar=0.85,
        has_pv=False,
        pv_peak_mw=0.0,
        x=95,
        y=435,
    ),
    BusMeta(
        bus_id="B4_10kV_Termoelectrica_Pump",
        label="Termoelectrica / Apa-Canal",
        vn_kv=10.0,
        feeder="FA",
        rtu_id="RTU-FA",
        criticality="critical",
        load_name="District Heating & Water",
        base_p_mw=2.20,
        base_q_mvar=0.72,
        has_pv=False,
        pv_peak_mw=0.0,
        x=275,
        y=435,
    ),
    # Feeder B: Urban Residential + Commercial + Telecom
    BusMeta(
        bus_id="B5_10kV_Riscani_Nord",
        label="Riscani Nord",
        vn_kv=10.0,
        feeder="FB",
        rtu_id="RTU-FB",
        criticality="standard",
        load_name="Residential Block N",
        base_p_mw=2.45,
        base_q_mvar=0.76,
        has_pv=False,
        pv_peak_mw=0.0,
        x=480,
        y=295,
    ),
    BusMeta(
        bus_id="B6_10kV_Centru_Comercial",
        label="Centru Comercial",
        vn_kv=10.0,
        feeder="FB",
        rtu_id="RTU-FB",
        criticality="standard",
        load_name="Commercial District",
        base_p_mw=1.75,
        base_q_mvar=0.58,
        has_pv=False,
        pv_peak_mw=0.0,
        x=480,
        y=435,
    ),
    BusMeta(
        bus_id="B7_10kV_Moldtelecom_POP",
        label="Telecom POP",
        vn_kv=10.0,
        feeder="FB",
        rtu_id="RTU-FB",
        criticality="priority",
        load_name="Telecom Core Node",
        base_p_mw=1.35,
        base_q_mvar=0.38,
        has_pv=False,
        pv_peak_mw=0.0,
        x=480,
        y=545,
    ),
    # Feeder C: Industrial + Cold Storage + Solar PV
    BusMeta(
        bus_id="B8_10kV_Zona_Industriala",
        label="Zona Industriala",
        vn_kv=10.0,
        feeder="FC",
        rtu_id="RTU-FC",
        criticality="priority",
        load_name="Industrial Park",
        base_p_mw=2.85,
        base_q_mvar=1.05,
        has_pv=False,
        pv_peak_mw=0.0,
        x=775,
        y=295,
    ),
    BusMeta(
        bus_id="B9_10kV_Depozit_Frigorific",
        label="Depozit Frigorific",
        vn_kv=10.0,
        feeder="FC",
        rtu_id="RTU-FC",
        criticality="standard",
        load_name="Agro Cold Storage",
        base_p_mw=1.60,
        base_q_mvar=0.55,
        has_pv=False,
        pv_peak_mw=0.0,
        x=695,
        y=435,
    ),
    BusMeta(
        bus_id="B10_10kV_Parc_Fotovoltaic",
        label="Parc Fotovoltaic 1.8 MW",
        vn_kv=10.0,
        feeder="FC",
        rtu_id="RTU-FC",
        criticality="standard",
        load_name="PV Aux Load",
        base_p_mw=0.08,
        base_q_mvar=0.02,
        has_pv=True,
        pv_peak_mw=1.80,
        x=865,
        y=435,
    ),
)

# 10 kV XLPE underground/overhead hybrid feeder parameters (typical 150-240 mm2 Al)
LINES: tuple[LineMeta, ...] = (
    LineMeta(
        line_id="L_FA_HEAD",
        from_bus="B1_10kV_Chisinau_Est",
        to_bus="B2_10kV_Spital_Nod",
        breaker_id="CB_FA",
        rtu_id="RTU-FA",
        length_km=1.4,
        r_ohm_per_km=0.162,
        x_ohm_per_km=0.115,
        c_nf_per_km=210.0,
        max_i_ka=0.45,
        normally_closed=True,
        label="Feeder A Head",
    ),
    LineMeta(
        line_id="L_FA_HOSP",
        from_bus="B2_10kV_Spital_Nod",
        to_bus="B3_10kV_Spital_Regional",
        breaker_id="CB_HOSP",
        rtu_id="RTU-FA",
        length_km=1.1,
        r_ohm_per_km=0.195,
        x_ohm_per_km=0.118,
        c_nf_per_km=195.0,
        max_i_ka=0.35,
        normally_closed=True,
        label="Hospital Lateral",
    ),
    LineMeta(
        line_id="L_FA_HEAT",
        from_bus="B2_10kV_Spital_Nod",
        to_bus="B4_10kV_Termoelectrica_Pump",
        breaker_id="CB_HEAT",
        rtu_id="RTU-FA",
        length_km=1.3,
        r_ohm_per_km=0.195,
        x_ohm_per_km=0.118,
        c_nf_per_km=195.0,
        max_i_ka=0.35,
        normally_closed=True,
        label="Heating Pump Lateral",
    ),
    LineMeta(
        line_id="L_FB_HEAD",
        from_bus="B1_10kV_Chisinau_Est",
        to_bus="B5_10kV_Riscani_Nord",
        breaker_id="CB_FB",
        rtu_id="RTU-FB",
        length_km=1.6,
        r_ohm_per_km=0.162,
        x_ohm_per_km=0.115,
        c_nf_per_km=210.0,
        max_i_ka=0.45,
        normally_closed=True,
        label="Feeder B Head",
    ),
    LineMeta(
        line_id="L_FB_COMM",
        from_bus="B5_10kV_Riscani_Nord",
        to_bus="B6_10kV_Centru_Comercial",
        breaker_id="CB_COMM",
        rtu_id="RTU-FB",
        length_km=1.2,
        r_ohm_per_km=0.206,
        x_ohm_per_km=0.120,
        c_nf_per_km=190.0,
        max_i_ka=0.34,
        normally_closed=True,
        label="Commercial Section",
    ),
    LineMeta(
        line_id="L_FB_TELECOM",
        from_bus="B6_10kV_Centru_Comercial",
        to_bus="B7_10kV_Moldtelecom_POP",
        breaker_id="CB_TELECOM",
        rtu_id="RTU-FB",
        length_km=0.9,
        r_ohm_per_km=0.206,
        x_ohm_per_km=0.120,
        c_nf_per_km=190.0,
        max_i_ka=0.30,
        normally_closed=True,
        label="Telecom Lateral",
    ),
    LineMeta(
        line_id="L_FC_HEAD",
        from_bus="B1_10kV_Chisinau_Est",
        to_bus="B8_10kV_Zona_Industriala",
        breaker_id="CB_FC",
        rtu_id="RTU-FC",
        length_km=1.8,
        r_ohm_per_km=0.148,
        x_ohm_per_km=0.112,
        c_nf_per_km=220.0,
        max_i_ka=0.48,
        normally_closed=True,
        label="Feeder C Head",
    ),
    LineMeta(
        line_id="L_FC_AGRO",
        from_bus="B8_10kV_Zona_Industriala",
        to_bus="B9_10kV_Depozit_Frigorific",
        breaker_id="CB_AGRO",
        rtu_id="RTU-FC",
        length_km=1.2,
        r_ohm_per_km=0.206,
        x_ohm_per_km=0.120,
        c_nf_per_km=190.0,
        max_i_ka=0.34,
        normally_closed=True,
        label="Cold Storage Lateral",
    ),
    LineMeta(
        line_id="L_FC_PV",
        from_bus="B8_10kV_Zona_Industriala",
        to_bus="B10_10kV_Parc_Fotovoltaic",
        breaker_id="CB_PV",
        rtu_id="RTU-FC",
        length_km=1.0,
        r_ohm_per_km=0.195,
        x_ohm_per_km=0.118,
        c_nf_per_km=195.0,
        max_i_ka=0.32,
        normally_closed=True,
        label="Solar PV Tie",
    ),
    # Normally-open ring tie switch between Feeder A and Feeder B
    LineMeta(
        line_id="L_TIE_AB",
        from_bus="B4_10kV_Termoelectrica_Pump",
        to_bus="B7_10kV_Moldtelecom_POP",
        breaker_id="CB_TIE_AB",
        rtu_id="RTU-SUB",
        length_km=0.8,
        r_ohm_per_km=0.195,
        x_ohm_per_km=0.118,
        c_nf_per_km=195.0,
        max_i_ka=0.35,
        normally_closed=False,
        label="Ring Tie A-B (N.O.)",
    ),
)

BUS_BY_ID: dict[str, BusMeta] = {b.bus_id: b for b in BUSES}
LINE_BY_ID: dict[str, LineMeta] = {l.line_id: l for l in LINES}
LINE_BY_BREAKER: dict[str, LineMeta] = {l.breaker_id: l for l in LINES}


def export_topology_dict() -> dict:
    return {
        "name": "Chisinau-Est 110/10 kV Synthetic Defensive Testbed",
        "disclaimer": (
            "Synthetic Moldova-like distribution feeder for defensive OT/SCADA research. "
            "No real utility devices, data, or SCADA protocols are connected."
        ),
        "transformers": [
            {
                "trafo_id": "T1_25MVA",
                "hv_bus": "B0_110kV_Moldelectrica",
                "lv_bus": "B1_10kV_Chisinau_Est",
                "sn_mva": 25.0,
                "label": "25 MVA 110/10 kV (T1)",
            },
            {
                "trafo_id": "T2_25MVA",
                "hv_bus": "B0_110kV_Moldelectrica",
                "lv_bus": "B1_10kV_Chisinau_Est",
                "sn_mva": 25.0,
                "label": "25 MVA 110/10 kV (T2)",
            },
        ],
        "buses": [asdict(b) for b in BUSES],
        "lines": [asdict(l) for l in LINES],
    }
