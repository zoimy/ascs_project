"""CyberBattleSim-style Purdue-model IT->OT lateral movement graph feeding SCADA attacks.

Models enterprise IT -> DMZ -> OT SCADA -> Field RTU kill-chain progression with
MITRE ATT&CK for ICS techniques. When the adversary reaches `ot-scada-hmi` or a field RTU,
it triggers an OT breaker/blind-trip payload inside the SimPy digital twin unless the
defender isolates the pivot node first.
"""

from __future__ import annotations

from dataclasses import dataclass, field, asdict
from typing import Literal

from src.attacks.taxonomy import AttackScenario, AttackType


NodeState = Literal["clean", "scanned", "compromised", "isolated"]


@dataclass
class CyberNode:
    node_id: str
    label: str
    purdue_level: str  # "L4_IT" | "L35_DMZ" | "L3_OT" | "L1_RTU"
    subnet: str
    role: str
    state: NodeState = "clean"
    mitre_technique: str = ""
    x: int = 0
    y: int = 0


@dataclass
class CyberEdge:
    source: str
    target: str
    protocol: str
    mitre_id: str


@dataclass
class CyberEvent:
    tick: int
    step_num: int
    source: str
    target: str
    technique: str
    outcome: str
    detail: str


class CyberKillChainEnv:
    """Deterministic/policy-driven IT->OT kill-chain environment inspired by CyberBattleSim."""

    def __init__(self) -> None:
        self.nodes: dict[str, CyberNode] = {}
        self.edges: list[CyberEdge] = []
        self.intrusion_active: bool = False
        self.profile: str = "industroyer_apt"
        self.step_count: int = 0
        self.events: list[CyberEvent] = []
        self.payload_launched: bool = False
        self._tick_cadence: int = 2
        self._last_step_tick: int = -10
        self.reset()

    def reset(self) -> None:
        self.nodes = {
            "corp-phish-ws": CyberNode(
                "corp-phish-ws", "Corporate Workstation", "L4_IT", "10.10.4.21",
                "Initial Spearphish Foothold", "clean", "T0865 - Spearphishing", x=90, y=100
            ),
            "corp-ad-dc": CyberNode(
                "corp-ad-dc", "Enterprise Active Directory", "L4_IT", "10.10.4.10",
                "Credential Harvest", "clean", "T0859 - Valid Accounts", x=90, y=240
            ),
            "dmz-jump-host": CyberNode(
                "dmz-jump-host", "IT/OT DMZ Jump Server", "L35_DMZ", "172.16.35.12",
                "Dual-Homed Pivot", "clean", "T0886 - Remote Services", x=310, y=100
            ),
            "dmz-historian": CyberNode(
                "dmz-historian", "PI/SCADA Historian Mirror", "L35_DMZ", "172.16.35.20",
                "Telemetry Read Access", "clean", "T0882 - Theft of Operational Info", x=310, y=240
            ),
            "ot-eng-ws": CyberNode(
                "ot-eng-ws", "OT Engineering Workstation", "L3_OT", "192.168.100.15",
                "IEC-104 Config & Keys", "clean", "T0866 - Exploitation of Remote Services", x=540, y=100
            ),
            "ot-scada-hmi": CyberNode(
                "ot-scada-hmi", "Chisinau-Est SCADA HMI", "L3_OT", "192.168.100.5",
                "Master Control Station", "clean", "T0855 - Unauthorized Command", x=540, y=240
            ),
            "rtu-feeder-a": CyberNode(
                "rtu-feeder-a", "RTU-FA (Hospital / Heating)", "L1_RTU", "192.168.104.11",
                "Feeder A Field RTU", "clean", "T0831 - Manipulation of Control", x=780, y=75
            ),
            "rtu-feeder-b": CyberNode(
                "rtu-feeder-b", "RTU-FB (Urban Residential)", "L1_RTU", "192.168.104.12",
                "Feeder B Field RTU", "clean", "T0856 - Spoof Reporting Message", x=780, y=175
            ),
            "rtu-feeder-c": CyberNode(
                "rtu-feeder-c", "RTU-FC (Industrial + PV)", "L1_RTU", "192.168.104.13",
                "Feeder C Field RTU", "clean", "T0856 - Spoof Reporting Message", x=780, y=275
            ),
        }
        self.edges = [
            CyberEdge("corp-phish-ws", "corp-ad-dc", "Kerberos/LDAP", "T0859"),
            CyberEdge("corp-phish-ws", "dmz-jump-host", "RDP/SSH", "T0886"),
            CyberEdge("corp-ad-dc", "dmz-jump-host", "Cached Admin Token", "T0859"),
            CyberEdge("corp-ad-dc", "dmz-historian", "SQL/SMB", "T0882"),
            CyberEdge("dmz-jump-host", "ot-eng-ws", "SSH Pivot", "T0886"),
            CyberEdge("dmz-historian", "ot-scada-hmi", "OPC-UA/ODBC", "T0866"),
            CyberEdge("ot-eng-ws", "ot-scada-hmi", "WinRM/RDP", "T0859"),
            CyberEdge("ot-scada-hmi", "rtu-feeder-a", "IEC-104 (TCP/2404)", "T0855"),
            CyberEdge("ot-scada-hmi", "rtu-feeder-b", "IEC-104 (TCP/2404)", "T0856"),
            CyberEdge("ot-scada-hmi", "rtu-feeder-c", "IEC-104 (TCP/2404)", "T0856"),
        ]
        self.intrusion_active = False
        self.step_count = 0
        self.events = []
        self.payload_launched = False
        self._last_step_tick = -10

    def start_intrusion(self, tick: int, profile: str = "industroyer_apt") -> None:
        self.reset()
        self.profile = profile
        self.intrusion_active = True
        self._last_step_tick = tick
        node = self.nodes["corp-phish-ws"]
        node.state = "compromised"
        self.step_count = 1
        self.events.append(
            CyberEvent(
                tick=tick,
                step_num=1,
                source="external-c2",
                target="corp-phish-ws",
                technique="T0865 - Spearphishing Attachment",
                outcome="COMPROMISED",
                detail="Initial foothold established on Corporate Workstation (L4 IT).",
            )
        )

    def isolate_node(self, node_id: str, tick: int) -> bool:
        if node_id not in self.nodes:
            return False
        self.nodes[node_id].state = "isolated"
        self.events.append(
            CyberEvent(
                tick=tick,
                step_num=self.step_count + 1,
                source="soc-defender",
                target=node_id,
                technique="SOAR Containment",
                outcome="ISOLATED",
                detail=f"Defender isolated {node_id}; lateral edges severed.",
            )
        )
        return True

    def step(self, tick: int, force: bool = False) -> AttackScenario | None:
        """Advance adversary one hop along reachable un-isolated edges."""
        if not self.intrusion_active:
            return None
        if not force and (tick - self._last_step_tick) < self._tick_cadence:
            return None
        self._last_step_tick = tick

        # Preferred lateral movement progression order (Purdue L4 -> L3.5 -> L3 -> L1)
        priority_targets = [
            "corp-ad-dc",
            "dmz-jump-host",
            "dmz-historian",
            "ot-eng-ws",
            "ot-scada-hmi",
            "rtu-feeder-a",
            "rtu-feeder-b",
        ]

        # Find highest-priority uncompromised, non-isolated node reachable from a compromised node
        chosen_edge: CyberEdge | None = None
        for target_id in priority_targets:
            tgt = self.nodes[target_id]
            if tgt.state in ("compromised", "isolated"):
                continue
            for edge in self.edges:
                if edge.target == target_id and self.nodes[edge.source].state == "compromised":
                    chosen_edge = edge
                    break
            if chosen_edge is not None:
                break

        if chosen_edge is None:
            # Check if attacker is completely blocked by isolation before reaching OT
            if self.nodes["ot-scada-hmi"].state != "compromised" and self.nodes["rtu-feeder-a"].state != "compromised":
                self.intrusion_active = False
                self.events.append(
                    CyberEvent(
                        tick=tick,
                        step_num=self.step_count + 1,
                        source="kill-chain-monitor",
                        target="dmz-perimeter",
                        technique="Containment Verified",
                        outcome="BLOCKED",
                        detail="Adversary path to OT SCADA/RTUs severed by node isolation.",
                    )
                )
            return None

        self.step_count += 1
        tgt_node = self.nodes[chosen_edge.target]
        tgt_node.state = "compromised"
        self.events.append(
            CyberEvent(
                tick=tick,
                step_num=self.step_count,
                source=chosen_edge.source,
                target=chosen_edge.target,
                technique=f"{chosen_edge.mitre_id} ({chosen_edge.protocol})",
                outcome="COMPROMISED",
                detail=f"Lateral movement from {chosen_edge.source} -> {chosen_edge.target}.",
            )
        )

        # Once OT SCADA HMI or RTU-FA is compromised, automatically inject OT blind-trip payload!
        if not self.payload_launched and chosen_edge.target in ("ot-scada-hmi", "rtu-feeder-a"):
            self.payload_launched = True
            return AttackScenario(
                scenario_id=f"apt_payload_{tick}",
                name="APT Lateral Movement -> Coordinated Blind-Trip",
                attack_type=AttackType.COORDINATED_BLIND_TRIP,
                start_tick=tick + 1,
                duration_ticks=14,
                target_assets=["CB_FA", "CB_FB"],
                params={
                    "breakers": ["CB_FA", "CB_FB"],
                    "stagger_ticks": 1,
                    "target_rtus": ["RTU-FA", "RTU-FB"],
                    "lookback_ticks": 6,
                    "loop_window": 3,
                    "source_host": chosen_edge.target,
                    "operator_id": "apt-stolen-cert",
                },
                is_sealed=False,
            )

        return None

    def to_dict(self) -> dict:
        return {
            "intrusion_active": self.intrusion_active,
            "profile": self.profile,
            "step_count": self.step_count,
            "payload_launched": self.payload_launched,
            "nodes": [asdict(n) for n in self.nodes.values()],
            "edges": [asdict(e) for e in self.edges],
            "events": [asdict(ev) for ev in self.events[-20:]],
        }
