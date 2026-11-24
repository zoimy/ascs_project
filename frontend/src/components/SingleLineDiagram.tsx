import { useEffect, useState } from "react";
import { Cpu, ShieldAlert, ShieldCheck, X } from "lucide-react";
import type { BusMeta, LineMeta, TopologyData, TwinState } from "../types";

type DiagramMode = "split" | "physics" | "hmi";

interface SingleLineDiagramProps {
  topology: TopologyData | null;
  state: TwinState | null;
  onBreakerCommand: (
    breakerId: string,
    command: "OPEN" | "CLOSE",
    maintenanceAuthorized: boolean
  ) => void;
}

interface ConduitSpec {
  pathD: string;
  cbX: number;
  cbY: number;
  hudX: number;
  hudY: number;
  vertical?: boolean;
}

const CONDUIT_SPECS: Record<string, ConduitSpec> = {
  L_FA_HEAD: {
    pathD: "M 302 92 L 486 92",
    cbX: 396,
    cbY: 92,
    hudX: 396,
    hudY: 56,
  },
  L_FA_HOSP: {
    pathD: "M 544 84 L 594 84 Q 604 84 604 74 L 604 64 Q 604 54 614 54 L 822 54",
    cbX: 704,
    cbY: 54,
    hudX: 704,
    hudY: 22,
  },
  L_FA_HEAT: {
    pathD: "M 544 100 L 594 100 Q 604 100 604 110 L 604 120 Q 604 130 614 130 L 822 130",
    cbX: 704,
    cbY: 130,
    hudX: 704,
    hudY: 162,
  },
  L_FB_HEAD: {
    pathD: "M 302 235 L 438 235",
    cbX: 370,
    cbY: 235,
    hudX: 370,
    hudY: 199,
  },
  L_FB_COMM: {
    pathD: "M 494 235 L 620 235",
    cbX: 557,
    cbY: 235,
    hudX: 557,
    hudY: 199,
  },
  L_FB_TELECOM: {
    pathD: "M 676 235 L 822 235",
    cbX: 750,
    cbY: 235,
    hudX: 750,
    hudY: 199,
  },
  L_FC_HEAD: {
    pathD: "M 302 378 L 486 378",
    cbX: 396,
    cbY: 378,
    hudX: 396,
    hudY: 342,
  },
  L_FC_AGRO: {
    pathD: "M 544 370 L 594 370 Q 604 370 604 360 L 604 350 Q 604 340 614 340 L 822 340",
    cbX: 704,
    cbY: 340,
    hudX: 704,
    hudY: 308,
  },
  L_FC_PV: {
    pathD: "M 544 386 L 594 386 Q 604 386 604 396 L 604 406 Q 604 416 614 416 L 822 416",
    cbX: 704,
    cbY: 416,
    hudX: 704,
    hudY: 446,
  },
  L_TIE_AB: {
    pathD: "M 854 160 L 854 205",
    cbX: 854,
    cbY: 182,
    hudX: 854,
    hudY: 182,
    vertical: true,
  },
};

interface EquipPos {
  x: number;
  y: number;
  shortLabel: string;
  labelSide: "right" | "bottom";
  sprite: string;
}

const EQUIP_POS: Record<string, EquipPos> = {
  B0_110kV_Moldelectrica: {
    x: 68,
    y: 235,
    shortLabel: "110 kV Grid",
    labelSide: "bottom",
    sprite: "/assets/scada/transmission-tower.png",
  },
  B2_10kV_Spital_Nod: {
    x: 516,
    y: 92,
    shortLabel: "Spital Nod",
    labelSide: "bottom",
    sprite: "/assets/scada/control-panel.png",
  },
  B3_10kV_Spital_Regional: {
    x: 854,
    y: 54,
    shortLabel: "Spitalul Regional",
    labelSide: "right",
    sprite: "/assets/scada/hospital.png",
  },
  B4_10kV_Termoelectrica_Pump: {
    x: 854,
    y: 130,
    shortLabel: "Termoelectrica",
    labelSide: "right",
    sprite: "/assets/scada/pump.png",
  },
  B5_10kV_Riscani_Nord: {
    x: 466,
    y: 235,
    shortLabel: "Riscani Nord",
    labelSide: "bottom",
    sprite: "/assets/scada/city-buildings.png",
  },
  B6_10kV_Centru_Comercial: {
    x: 648,
    y: 235,
    shortLabel: "Centru Comercial",
    labelSide: "bottom",
    sprite: "/assets/scada/shop.png",
  },
  B7_10kV_Moldtelecom_POP: {
    x: 854,
    y: 235,
    shortLabel: "Telecom POP",
    labelSide: "right",
    sprite: "/assets/scada/server.png",
  },
  B8_10kV_Zona_Industriala: {
    x: 516,
    y: 378,
    shortLabel: "Zona Industriala",
    labelSide: "bottom",
    sprite: "/assets/scada/factory.png",
  },
  B9_10kV_Depozit_Frigorific: {
    x: 854,
    y: 340,
    shortLabel: "Depozit Frigorific",
    labelSide: "right",
    sprite: "/assets/scada/fan-2.png",
  },
  B10_10kV_Parc_Fotovoltaic: {
    x: 854,
    y: 416,
    shortLabel: "Parc Fotovoltaic",
    labelSide: "right",
    sprite: "/assets/scada/solar-panel.png",
  },
};

export function SingleLineDiagram({
  topology,
  state,
  onBreakerCommand,
}: SingleLineDiagramProps) {
  const [selectedBreaker, setSelectedBreaker] = useState<LineMeta | null>(null);
  const [selectedBus, setSelectedBus] = useState<BusMeta | null>(null);
  const [viewMode, setViewMode] = useState<DiagramMode>("split");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedBreaker(null);
        setSelectedBus(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!topology || !state) {
    return (
      <div className="soc-card p-6 h-[500px] flex items-center justify-center text-zinc-400 text-sm">
        Initializing Digital-Twin SCADA Mimic HMI...
      </div>
    );
  }

  const affected = new Set(state.detection.affected_assets);
  const b0State = state.buses["B0_110kV_Moldelectrica"];
  const b1State = state.buses["B1_10kV_Chisinau_Est"];
  const b1Vm = b1State ? (viewMode === "hmi" ? b1State.obs_vm_pu : b1State.true_vm_pu) : 1.0;

  const selectedLineState = selectedBreaker ? state.lines[selectedBreaker.line_id] : null;
  const selectedBusState = selectedBus ? state.buses[selectedBus.bus_id] : null;

  const faAlert =
    affected.has("L_FA_HEAD") ||
    affected.has("CB_FA") ||
    affected.has("RTU-FA") ||
    !state.lines["L_FA_HEAD"]?.true_closed;
  const fbAlert =
    affected.has("L_FB_HEAD") ||
    affected.has("CB_FB") ||
    affected.has("RTU-FB") ||
    !state.lines["L_FB_HEAD"]?.true_closed;
  const fcAlert =
    affected.has("L_FC_HEAD") ||
    affected.has("CB_FC") ||
    affected.has("RTU-FC") ||
    !state.lines["L_FC_HEAD"]?.true_closed;

  const statusBadges = [
    {
      title: "110 kV Grid",
      sub: `${(b0State?.true_vm_pu ?? 1.015).toFixed(3)} pu`,
      status: "ok" as const,
    },
    {
      title: "2×25 MVA Bank",
      sub: `${state.kpis.trafo_p_mw.toFixed(1)} MW`,
      status: "ok" as const,
    },
    {
      title: "Feeder A · Civic",
      sub: state.lines["L_FA_HEAD"]?.blocked_recently
        ? "Trip Blocked"
        : state.lines["L_FA_HEAD"]?.true_closed
        ? `${state.lines["L_FA_HEAD"].true_p_from_mw.toFixed(2)} MW`
        : "Open",
      status: faAlert ? ("alert" as const) : ("ok" as const),
    },
    {
      title: "Feeder B · Urban",
      sub: state.lines["L_FB_HEAD"]?.blocked_recently
        ? "Trip Blocked"
        : state.lines["L_FB_HEAD"]?.true_closed
        ? `${state.lines["L_FB_HEAD"].true_p_from_mw.toFixed(2)} MW`
        : "Open",
      status: fbAlert ? ("alert" as const) : ("ok" as const),
    },
    {
      title: "Feeder C · Ind+PV",
      sub: state.lines["L_FC_HEAD"]?.true_closed
        ? `${state.lines["L_FC_HEAD"].true_p_from_mw.toFixed(2)} MW`
        : "Open",
      status: fcAlert ? ("warn" as const) : ("ok" as const),
    },
  ];

  return (
    <div className="soc-card p-4 relative overflow-hidden">
      {/* Header + Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h2 className="text-[14px] font-medium text-zinc-100">
            Chisinau-Est 110/10 kV SCADA Process Mimic
          </h2>
          <p className="text-[11px] text-zinc-400">
            Click any breaker coupling (<span className="font-mono text-zinc-300">CB_*</span>) to switch or any equipment unit to inspect KCL &amp; voltage residuals.
          </p>
        </div>

        <div className="soc-pill flex items-center rounded-lg p-0.5 text-[11px] font-medium">
          {(
            [
              { id: "split", label: "Split Diff" },
              { id: "physics", label: "Physics" },
              { id: "hmi", label: "Wire HMI" },
            ] as { id: DiagramMode; label: string }[]
          ).map((m) => (
            <button
              key={m.id}
              onClick={() => setViewMode(m.id)}
              className={`px-2.5 py-1 rounded-md cursor-pointer transition ${
                viewMode === m.id
                  ? "bg-[#22252e] text-zinc-100 font-semibold"
                  : "text-zinc-500 hover:text-zinc-300"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Top Row: Clean Hairline 5-Cell Feeder Status Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mb-3">
        {statusBadges.map((b) => {
          const isAlert = b.status === "alert";
          const isWarn = b.status === "warn";
          return (
            <div
              key={b.title}
              className={`rounded-lg px-2.5 py-2 border flex items-center justify-between gap-2 ${
                isAlert
                  ? "bg-red-500/[0.07] border-red-500/35"
                  : isWarn
                  ? "bg-amber-500/[0.07] border-amber-500/35"
                  : "bg-[#0d0e12] border-[#1f2229]"
              }`}
            >
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-zinc-300 truncate">{b.title}</div>
                <div
                  className={`text-[10px] font-mono truncate ${
                    isAlert ? "text-red-400" : isWarn ? "text-amber-400" : "text-emerald-400"
                  }`}
                >
                  {b.sub}
                </div>
              </div>
              <span
                className={`h-2 w-2 rounded-full shrink-0 ${
                  isAlert ? "bg-red-500" : isWarn ? "bg-amber-400" : "bg-emerald-500"
                }`}
              />
            </div>
          );
        })}
      </div>

      {/* Precision Carbon-Graphite Process Mimic SVG */}
      <svg
        viewBox="0 0 1080 470"
        className="w-full h-auto max-h-[450px] rounded-lg bg-[#0a0b0e] border border-[#1d1f26]"
      >
        <defs>
          <pattern id="mimicGrid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke="rgba(255, 255, 255, 0.025)" strokeWidth="1" />
          </pattern>
        </defs>

        <rect width="1080" height="470" fill="#0a0b0e" />
        <rect width="1080" height="470" fill="url(#mimicGrid)" />

        {/* Clean Top-Right Legend */}
        <g transform="translate(866, 8)">
          <rect x="0" y="0" width="202" height="20" rx="5" fill="#111215" stroke="#22242a" />
          <circle cx="13" cy="10" r="3" fill="#ef4444" />
          <text x="21" y="13" fill="#a1a1aa" fontSize="9">Attack</text>
          <circle cx="70" cy="10" r="3" fill="#10b981" />
          <text x="78" y="13" fill="#a1a1aa" fontSize="9">Energized</text>
          <circle cx="144" cy="10" r="3" fill="#52525b" />
          <text x="152" y="13" fill="#a1a1aa" fontSize="9">Open</text>
        </g>

        {/* HV Pipe Conduits + Dual 110/10 kV 25 MVA Transformers */}
        {[192, 278].map((ty, idx) => {
          const d = `M 98 ${idx === 0 ? 224 : 246} L 122 ${idx === 0 ? 224 : 246} L 122 ${ty} L 282 ${ty}`;
          return (
            <g key={ty}>
              <path d={d} fill="none" stroke="#181a20" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
              <path d={d} fill="none" stroke="#10b981" strokeWidth="2.2" />
              <path d={d} fill="none" stroke="#a7f3d0" strokeWidth="1.2" className="animate-power-flow" />

              {/* Hardware Tile for Transformer */}
              <rect x="157" y={ty - 27} width="54" height="54" rx="8" fill="#13151a" stroke="#272a32" />
              <circle cx="204" cy={ty - 20} r="2.2" fill="#10b981" />
              <image
                href="/assets/scada/energy-meter.png"
                x={184 - 22}
                y={ty - 22}
                width={44}
                height={44}
                preserveAspectRatio="xMidYMid meet"
                style={{ filter: "saturate(0.55) contrast(1.06) brightness(0.92)" }}
              />
            </g>
          );
        })}

        {/* Transformer HUD pill */}
        <g transform="translate(184, 336)">
          <rect x="-56" y="-11" width="112" height="22" rx="5" fill="#121318" stroke="#272932" />
          <text x="0" y="3.5" textAnchor="middle" fill="#d4d4d8" fontSize="9.2" fontFamily="JetBrains Mono, monospace">
            2×25 MVA · {(viewMode === "hmi" ? state.kpis.obs_trafo_p_mw : state.kpis.trafo_p_mw).toFixed(1)} MW
          </text>
        </g>

        {/* Precision Conduits + Metallic Breaker Couplings */}
        {topology.lines.map((line) => {
          const lstate = state.lines[line.line_id];
          const spec = CONDUIT_SPECS[line.line_id];
          if (!lstate || !spec) return null;

          const closed = viewMode === "hmi" ? lstate.obs_closed : lstate.true_closed;
          const displayP = viewMode === "hmi" ? lstate.obs_p_from_mw : lstate.true_p_from_mw;
          const displayLoad =
            viewMode === "hmi" ? lstate.obs_loading_percent : lstate.true_loading_percent;

          const isDiverged =
            lstate.obs_closed !== lstate.true_closed ||
            Math.abs(lstate.obs_p_from_mw - lstate.true_p_from_mw) > 0.18 ||
            Math.abs(lstate.obs_loading_percent - lstate.true_loading_percent) > 8.0;

          const isSuspect =
            affected.has(line.line_id) ||
            affected.has(line.breaker_id) ||
            lstate.blocked_recently;
          const energizedFlow = closed && Math.abs(displayP) > 0.05;

          const coreColor = isSuspect ? "#ef4444" : closed ? "#10b981" : "#3f3f46";
          const isTie = line.line_id === "L_TIE_AB";
          const shortCode = line.breaker_id.replace("CB_", "");
          const halfW = shortCode.length > 5 ? 39 : 31;

          return (
            <g key={line.line_id}>
              <path
                d={spec.pathD}
                fill="none"
                stroke="#181a20"
                strokeWidth={isTie ? 5.5 : 7.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d={spec.pathD}
                fill="none"
                stroke={coreColor}
                strokeWidth={closed ? 2.2 : 1.5}
                strokeDasharray={closed ? undefined : "5 5"}
              />
              {energizedFlow && (
                <path
                  d={spec.pathD}
                  fill="none"
                  stroke={isSuspect ? "#fca5a5" : "#a7f3d0"}
                  strokeWidth="1.2"
                  className="animate-power-flow"
                />
              )}

              {!isTie && (
                <g transform={`translate(${spec.hudX}, ${spec.hudY})`}>
                  <rect
                    x="-46"
                    y="-10"
                    width="92"
                    height="20"
                    rx="5"
                    fill="#121318"
                    stroke={isSuspect ? "rgba(239, 68, 68, 0.5)" : "#23252d"}
                  />
                  <text
                    x="0"
                    y="3"
                    textAnchor="middle"
                    fill={isSuspect ? "#fca5a5" : "#a1a1aa"}
                    fontSize="9"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {displayP.toFixed(2)} MW · {displayLoad.toFixed(0)}%
                  </text>
                </g>
              )}

              {/* Precision Breaker Coupling */}
              <g
                onClick={() => {
                  setSelectedBus(null);
                  setSelectedBreaker(line);
                }}
                className="cursor-pointer"
              >
                <rect
                  x={spec.cbX - halfW}
                  y={spec.cbY - 11}
                  width={halfW * 2}
                  height="22"
                  rx="4"
                  fill={lstate.blocked_recently ? "#2b1215" : "#15171c"}
                  stroke={
                    lstate.blocked_recently
                      ? "#ef4444"
                      : closed
                      ? "#2f333e"
                      : "#3f3f46"
                  }
                  strokeWidth={lstate.blocked_recently ? "1.5" : "1"}
                />
                <circle
                  cx={spec.cbX - halfW + 11}
                  cy={spec.cbY}
                  r="2.5"
                  fill={lstate.blocked_recently ? "#ef4444" : closed ? "#10b981" : "#71717a"}
                />
                <text
                  x={spec.cbX + 4}
                  y={spec.cbY + 3.2}
                  textAnchor="middle"
                  fill={lstate.blocked_recently ? "#fecaca" : "#e4e4e7"}
                  fontSize="8.5"
                  fontWeight="600"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {shortCode}
                </text>

                {lstate.blocked_recently && (
                  <g transform={`translate(${spec.cbX}, ${spec.cbY + 18})`}>
                    <rect x="-28" y="-6" width="56" height="12" rx="3" fill="#450a0a" stroke="#ef4444" strokeWidth="0.9" />
                    <text x="0" y="2.5" textAnchor="middle" fill="#fecaca" fontSize="7.2" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                      BLOCKED
                    </text>
                  </g>
                )}

                {viewMode === "split" && isDiverged && !lstate.blocked_recently && (
                  <g transform={`translate(${spec.cbX}, ${spec.cbY + 18})`}>
                    <rect x="-27" y="-6" width="54" height="12" rx="3" fill="#451a03" stroke="#f59e0b" strokeWidth="0.9" />
                    <text x="0" y="2.5" textAnchor="middle" fill="#fde68a" fontSize="7.2" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                      HMI≠PHYS
                    </text>
                  </g>
                )}
              </g>
            </g>
          );
        })}

        {/* Vertical 10 kV Main Busbar Manifold (B1) */}
        <g
          onClick={() => {
            const b1Meta = topology.buses.find((b) => b.bus_id === "B1_10kV_Chisinau_Est");
            if (b1Meta) {
              setSelectedBreaker(null);
              setSelectedBus(b1Meta);
            }
          }}
          className="cursor-pointer"
        >
          <rect x="284" y="66" width="16" height="338" rx="4" fill="#14161b" stroke="#2a2d37" strokeWidth="1.2" />
          <line x1="292" y1="78" x2="292" y2="392" stroke="#10b981" strokeWidth="2.5" />
          {[92, 235, 378].map((py) => (
            <circle key={py} cx="292" cy={py} r="4" fill="#111215" stroke="#10b981" strokeWidth="1.5" />
          ))}
          <rect x="224" y="22" width="136" height="22" rx="5" fill="#121318" stroke="#272932" />
          <text x="292" y="36.5" textAnchor="middle" fill="#e4e4e7" fontSize="9.5" fontWeight="600" fontFamily="JetBrains Mono, monospace">
            10 kV BUS · {b1Vm.toFixed(3)} pu
          </text>
        </g>

        {/* Color-Graded 3D PNG Equipment Tiles */}
        {topology.buses.map((bus) => {
          if (bus.bus_id === "B1_10kV_Chisinau_Est") return null;
          const pos = EQUIP_POS[bus.bus_id];
          const bstate = state.buses[bus.bus_id];
          if (!pos || !bstate) return null;

          const isBusSuspect = affected.has(bus.bus_id) || affected.has(bus.rtu_id);
          const is110 = bus.vn_kv === 110;
          const displayVmPu = viewMode === "hmi" ? bstate.obs_vm_pu : bstate.true_vm_pu;
          const displayLoadMw =
            viewMode === "hmi" ? bstate.obs_p_load_mw : bstate.true_p_load_mw;
          const displayGenMw =
            viewMode === "hmi" ? bstate.obs_p_gen_mw : bstate.true_p_gen_mw;
          const energized = viewMode === "hmi" ? displayVmPu >= 0.15 : bstate.energized;
          const busDiverged =
            Math.abs(bstate.obs_vm_pu - bstate.true_vm_pu) > 0.015 ||
            Math.abs(bstate.obs_p_load_mw - bstate.true_p_load_mw) > 0.18;

          const ledColor =
            !energized || isBusSuspect
              ? "#ef4444"
              : is110
              ? "#3b82f6"
              : bus.has_pv
              ? "#f59e0b"
              : "#10b981";

          const subText = energized
            ? bus.has_pv
              ? `PV +${displayGenMw.toFixed(2)} MW`
              : is110
              ? `${displayVmPu.toFixed(3)} pu`
              : `${displayVmPu.toFixed(3)} pu · ${displayLoadMw.toFixed(2)} MW`
            : "DE-ENERGIZED";

          const textX = pos.labelSide === "right" ? pos.x + 36 : pos.x;
          const textY = pos.labelSide === "right" ? pos.y - 4 : pos.y + 40;
          const anchor = pos.labelSide === "right" ? "start" : "middle";

          return (
            <g
              key={bus.bus_id}
              onClick={() => {
                setSelectedBreaker(null);
                setSelectedBus(bus);
              }}
              className="cursor-pointer"
            >
              {/* Clean Graphite Hardware Frame */}
              <rect
                x={pos.x - 28}
                y={pos.y - 28}
                width="56"
                height="56"
                rx="8"
                fill={isBusSuspect ? "#241114" : "#13151a"}
                stroke={isBusSuspect || !energized ? "#ef4444" : "#272a32"}
                strokeWidth={isBusSuspect || !energized ? "1.6" : "1"}
              />
              {/* Status LED dot */}
              <circle cx={pos.x + 21} cy={pos.y - 21} r="2.4" fill={ledColor} />

              {/* Unified industrial color-graded 3D PNG */}
              <image
                href={pos.sprite}
                x={pos.x - 23}
                y={pos.y - 23}
                width={46}
                height={46}
                preserveAspectRatio="xMidYMid meet"
                opacity={energized ? 0.96 : 0.35}
                style={{
                  filter: energized
                    ? "saturate(0.55) contrast(1.06) brightness(0.92)"
                    : "grayscale(1) brightness(0.6)",
                }}
              />

              <text x={textX} y={textY} textAnchor={anchor} fill="#f4f4f5" fontSize="10.2" fontWeight="600">
                {pos.shortLabel}
              </text>
              <text
                x={textX}
                y={textY + 12}
                textAnchor={anchor}
                fill={energized ? "#a1a1aa" : "#f87171"}
                fontSize="9.2"
                fontFamily="JetBrains Mono, monospace"
              >
                {subText}
              </text>

              {viewMode === "split" && busDiverged && (
                <g
                  transform={`translate(${
                    pos.labelSide === "right" ? textX + 26 : pos.x
                  }, ${textY + 23})`}
                >
                  <rect x="-25" y="-6" width="50" height="12" rx="3" fill="#451a03" stroke="#f59e0b" strokeWidth="0.9" />
                  <text x="0" y="2.5" textAnchor="middle" fill="#fde68a" fontSize="7.2" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                    SPOOFED
                  </text>
                </g>
              )}
            </g>
          );
        })}
      </svg>

      {/* Breaker Interactive Command Modal */}
      {selectedBreaker && selectedLineState && (
        <div className="absolute bottom-5 right-5 w-80 soc-card p-4 z-20 border-[#323642] shadow-2xl">
          <div className="flex items-start justify-between mb-2">
            <div>
              <div className="text-[11px] text-blue-400 font-mono">
                {selectedBreaker.breaker_id} · {selectedBreaker.rtu_id}
              </div>
              <div className="text-sm font-semibold text-zinc-100">{selectedBreaker.label}</div>
            </div>
            <button onClick={() => setSelectedBreaker(null)} className="text-zinc-400 hover:text-white cursor-pointer">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="soc-card-inner p-2.5 text-[11px] text-zinc-300 space-y-1 mb-3 font-mono">
            <div>
              True:{" "}
              <span className={selectedLineState.true_closed ? "text-emerald-400" : "text-red-400"}>
                {selectedLineState.true_closed ? "CLOSED" : "OPEN"}
              </span>{" "}
              | Wire HMI:{" "}
              <span className={selectedLineState.obs_closed ? "text-emerald-300" : "text-red-300"}>
                {selectedLineState.obs_closed ? "CLOSED" : "OPEN"}
              </span>
            </div>
            <div>
              Phys Flow: {selectedLineState.true_p_from_mw.toFixed(2)} MW ·{" "}
              {selectedLineState.true_i_from_ka.toFixed(3)} kA (
              {selectedLineState.true_loading_percent.toFixed(1)}%)
            </div>
            <div>
              Line Physics Max |z|:{" "}
              <span className="text-blue-400">
                {(state.detection.line_max_z?.[selectedBreaker.line_id] ?? 0).toFixed(2)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <button
              onClick={() => {
                onBreakerCommand(selectedBreaker.breaker_id, "OPEN", false);
                setSelectedBreaker(null);
              }}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-red-500/12 text-red-300 border border-red-500/35 hover:bg-red-500/20 font-medium cursor-pointer"
            >
              <ShieldAlert className="h-3.5 w-3.5" /> Rogue OPEN
            </button>
            <button
              onClick={() => {
                onBreakerCommand(selectedBreaker.breaker_id, "OPEN", true);
                setSelectedBreaker(null);
              }}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-amber-500/12 text-amber-300 border border-amber-500/35 hover:bg-amber-500/20 font-medium cursor-pointer"
            >
              <ShieldCheck className="h-3.5 w-3.5" /> Auth OPEN
            </button>
            <button
              onClick={() => {
                onBreakerCommand(selectedBreaker.breaker_id, "CLOSE", true);
                setSelectedBreaker(null);
              }}
              className="col-span-2 flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg soc-btn-emerald font-medium cursor-pointer"
            >
              Authorized CLOSE / Restore
            </button>
          </div>
        </div>
      )}

      {/* Bus Physics Inspector Modal */}
      {selectedBus && selectedBusState && (
        <div className="absolute bottom-5 right-5 w-80 soc-card p-4 z-20 border-[#323642] shadow-2xl">
          <div className="flex items-start justify-between mb-2">
            <div>
              <div className="text-[11px] text-blue-400 font-mono flex items-center gap-1.5">
                <Cpu className="h-3.5 w-3.5" /> {selectedBus.bus_id}
              </div>
              <div className="text-sm font-semibold text-zinc-100">{selectedBus.label}</div>
            </div>
            <button onClick={() => setSelectedBus(null)} className="text-zinc-400 hover:text-white cursor-pointer">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="soc-card-inner p-2.5 text-[11px] text-zinc-300 space-y-1.5 font-mono">
            <div>
              RTU: <span className="text-zinc-100">{selectedBus.rtu_id}</span> · Tier:{" "}
              <span className="uppercase text-emerald-400">{selectedBus.criticality}</span>
            </div>
            <div>
              Voltage True vs Obs:{" "}
              <span className="text-emerald-400">{selectedBusState.true_vm_pu.toFixed(4)}</span> /{" "}
              <span className="text-blue-400">{selectedBusState.obs_vm_pu.toFixed(4)}</span> pu
            </div>
            <div>
              Load True vs Obs:{" "}
              <span className="text-emerald-400">{selectedBusState.true_p_load_mw.toFixed(3)}</span> /{" "}
              <span className="text-blue-400">{selectedBusState.obs_p_load_mw.toFixed(3)}</span> MW
            </div>
            {selectedBus.has_pv && (
              <div>
                Solar PV Gen:{" "}
                <span className="text-amber-400">{selectedBusState.true_p_gen_mw.toFixed(3)} MW</span>
              </div>
            )}
            <div>
              Bus KCL Imbalance (ΔP):{" "}
              <span
                className={
                  Math.abs(state.detection.bus_kcl_mw?.[selectedBus.bus_id] ?? 0) > 0.25
                    ? "text-red-400 font-bold"
                    : "text-emerald-400"
                }
              >
                {(state.detection.bus_kcl_mw?.[selectedBus.bus_id] ?? 0).toFixed(4)} MW
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
