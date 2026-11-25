import { useEffect, useState } from "react";
import { Cpu, Maximize2, Minimize2, ShieldAlert, ShieldCheck, X } from "lucide-react";
import type { BusMeta, LineMeta, TopologyData, TwinState } from "../types";

type DiagramMode = "split" | "physics" | "hmi";

interface SingleLineDiagramProps {
  topology: TopologyData | null;
  state: TwinState | null;
  isDark: boolean;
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
    sprite: "/assets/scada/air-conditioner.png",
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
  isDark,
  onBreakerCommand,
}: SingleLineDiagramProps) {
  const [selectedBreaker, setSelectedBreaker] = useState<LineMeta | null>(null);
  const [selectedBus, setSelectedBus] = useState<BusMeta | null>(null);
  const [viewMode, setViewMode] = useState<DiagramMode>("split");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [zoomPct, setZoomPct] = useState<100 | 125 | 150>(100);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (selectedBreaker || selectedBus) {
          setSelectedBreaker(null);
          setSelectedBus(null);
        } else if (isFullscreen) {
          setIsFullscreen(false);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedBreaker, selectedBus, isFullscreen]);

  useEffect(() => {
    if (!isFullscreen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isFullscreen]);

  if (!topology || !state) {
    return (
      <div className="soc-card p-6 h-[500px] flex items-center justify-center text-[var(--ink-3)] text-sm">
        Initializing Digital-Twin SCADA Mimic HMI...
      </div>
    );
  }

  // Theme-adaptive SVG palette
  const pal = isDark
    ? {
        canvasBg: "#0a0b0e",
        gridStroke: "rgba(255, 255, 255, 0.025)",
        sheath: "#181a20",
        energizedCore: "#10b981",
        flowTick: "#a7f3d0",
        openCore: "#3f3f46",
        alertCore: "#ef4444",
        tileBg: "#13151a",
        tileAlertBg: "#241114",
        tileStroke: "#272a32",
        hudBg: "#121318",
        hudStroke: "#23252d",
        hudText: "#a1a1aa",
        cbBg: "#15171c",
        cbStroke: "#2f333e",
        cbText: "#e4e4e7",
        labelMain: "#f4f4f5",
        labelSub: "#a1a1aa",
        busFill: "#14161b",
        busStroke: "#2a2d37",
        imgFilter: "saturate(0.55) contrast(1.06) brightness(0.92)",
      }
    : {
        canvasBg: "#f8faf9",
        gridStroke: "rgba(15, 23, 42, 0.045)",
        sheath: "#e2ece6",
        energizedCore: "#15803d",
        flowTick: "#86efac",
        openCore: "#9ca3af",
        alertCore: "#dc2626",
        tileBg: "#ffffff",
        tileAlertBg: "#fef2f2",
        tileStroke: "#d8e0dc",
        hudBg: "#ffffff",
        hudStroke: "#d1d5db",
        hudText: "#374151",
        cbBg: "#ffffff",
        cbStroke: "#cbd5e1",
        cbText: "#111827",
        labelMain: "#111827",
        labelSub: "#4b5563",
        busFill: "#eef3f0",
        busStroke: "#cbd5e1",
        imgFilter: "saturate(0.95) contrast(1.03)",
      };

  const affected = new Set(state.detection.affected_assets);
  const spoofedLineCount = Object.values(state.lines).filter(
    (l) =>
      l.true_closed !== l.obs_closed ||
      Math.abs(l.true_p_from_mw - l.obs_p_from_mw) > 0.12 ||
      Math.abs(l.true_i_from_ka - l.obs_i_from_ka) > 0.015
  ).length;
  const spoofedBusCount = Object.values(state.buses).filter(
    (b) => Math.abs(b.true_vm_pu - b.obs_vm_pu) > 0.015
  ).length;
  const totalDiscrepancies = spoofedLineCount + spoofedBusCount;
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
    <div
      className={
        isFullscreen
          ? "fixed inset-0 z-50 bg-[var(--bg-canvas)]/95 backdrop-blur-sm p-4 lg:p-6 flex flex-col gap-3 overflow-hidden"
          : "soc-card p-5 relative overflow-hidden"
      }
    >
      {/* Header + Mode Switcher + Fullscreen Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1 shrink-0">
        <div>
          <h2 className="text-[15px] font-semibold text-[var(--ink-1)]">
            Chisinau-Est 110/10 kV SCADA Process Mimic
          </h2>
          <p className="text-[11px] text-[var(--ink-3)]">
            Click any breaker (<span className="font-mono text-[var(--ink-2)]">CB_*</span>) to test switching or any unit to inspect KCL &amp; voltage residuals.
          </p>
          <p className="text-[10.5px] text-emerald-800 dark:text-emerald-400 font-medium mt-0.5">
            {viewMode === "split"
              ? "Split Diff: Shows true physical flow and highlights spoofed HMI values."
              : viewMode === "physics"
              ? "Physics: True physical pandapower AC power flow (ground truth)."
              : "What the HMI Sees (Wire): Raw operator view from wire telemetry (vulnerable to spoofing/replay)."}
          </p>
          {totalDiscrepancies > 0 && (
            <div className="mt-1.5 inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-amber-500/12 border border-amber-500/35 text-[10.5px] text-amber-800 dark:text-amber-300 font-medium">
              <span>
                HMI Blindness Active: {totalDiscrepancies} channel{totalDiscrepancies > 1 ? "s" : ""} diverging between Wire HMI and True Physics
              </span>
              <button
                onClick={() => setViewMode(viewMode === "hmi" ? "physics" : "hmi")}
                className="underline font-semibold cursor-pointer"
              >
                {viewMode === "hmi" ? "Reveal True Physics" : "Preview Blind HMI"}
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isFullscreen && (
            <div className="soc-pill flex items-center rounded-full p-0.5 text-[11px] font-mono">
              {([100, 125, 150] as const).map((pct) => (
                <button
                  key={pct}
                  onClick={() => setZoomPct(pct)}
                  className={`px-2.5 py-1 rounded-full cursor-pointer transition ${
                    zoomPct === pct
                      ? "bg-[var(--bg-pill-active)] text-[var(--ink-1)] font-semibold shadow-2xs"
                      : "text-[var(--ink-3)] hover:text-[var(--ink-1)]"
                  }`}
                >
                  {pct === 100 ? "Fit" : `${pct}%`}
                </button>
              ))}
            </div>
          )}

          <div className="soc-pill flex items-center rounded-full p-0.5 text-[11px] font-medium">
            {(
              [
                {
                  id: "split",
                  label: "Split Diff",
                  tip: "Compare true physical grid flow vs spoofed wire HMI measurements",
                },
                {
                  id: "physics",
                  label: "Physics",
                  tip: "Show ground-truth AC power flow from pandapower",
                },
                {
                  id: "hmi",
                  label: "Wire HMI",
                  tip: "Show raw telemetry received on the wire (can be spoofed)",
                },
              ] as { id: DiagramMode; label: string; tip: string }[]
            ).map((m) => (
              <button
                key={m.id}
                onClick={() => setViewMode(m.id)}
                title={m.tip}
                className={`px-3 py-1 rounded-full cursor-pointer transition ${
                  viewMode === m.id
                    ? "bg-[var(--bg-pill-active)] text-[var(--ink-1)] font-semibold shadow-2xs"
                    : "text-[var(--ink-3)] hover:text-[var(--ink-1)]"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <button
            onClick={() => {
              setIsFullscreen((v) => !v);
              setZoomPct(100);
            }}
            className="soc-btn-outline flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium cursor-pointer transition"
            title={isFullscreen ? "Exit Full Size (Esc)" : "Open Full Size"}
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" /> Exit Full Size
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5" /> Full Size
              </>
            )}
          </button>
        </div>
      </div>

      {/* Top Row: Clean 5-Cell Feeder Status Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mb-1 shrink-0">
        {statusBadges.map((b) => {
          const isAlert = b.status === "alert";
          const isWarn = b.status === "warn";
          return (
            <div
              key={b.title}
              className={`rounded-xl px-3 py-2 border flex items-center justify-between gap-2 ${
                isAlert
                  ? "bg-red-500/[0.08] border-red-500/35"
                  : isWarn
                  ? "bg-amber-500/[0.08] border-amber-500/35"
                  : "bg-[var(--bg-inset)] border-[var(--border-subtle)]"
              }`}
            >
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-[var(--ink-2)] truncate">{b.title}</div>
                <div
                  className={`text-[10px] font-mono font-semibold truncate ${
                    isAlert
                      ? "text-red-600 dark:text-red-400"
                      : isWarn
                      ? "text-amber-600 dark:text-amber-400"
                      : "text-emerald-700 dark:text-emerald-400"
                  }`}
                >
                  {b.sub}
                </div>
              </div>
              <span
                className={`h-2 w-2 rounded-full shrink-0 ${
                  isAlert
                    ? "bg-red-500"
                    : isWarn
                    ? "bg-amber-500"
                    : "bg-emerald-600 dark:bg-emerald-500"
                }`}
              />
            </div>
          );
        })}
      </div>

      {/* Process Mimic SVG */}
      <div
        className={
          isFullscreen
            ? "flex-1 min-h-0 overflow-auto rounded-xl border border-[var(--border-subtle)] flex items-center justify-center"
            : ""
        }
        style={isFullscreen ? { backgroundColor: pal.canvasBg } : undefined}
      >
        <svg
          viewBox="0 0 1080 470"
          className={
            isFullscreen
              ? zoomPct === 100
                ? "w-full h-full max-w-full max-h-full"
                : "h-auto shrink-0"
              : "w-full h-auto max-h-[450px] rounded-xl border border-[var(--border-subtle)]"
          }
          style={isFullscreen && zoomPct > 100 ? { width: `${zoomPct}%` } : undefined}
        >
          <defs>
            <pattern id="mimicGrid" width="24" height="24" patternUnits="userSpaceOnUse">
              <path d="M 24 0 L 0 0 0 24" fill="none" stroke={pal.gridStroke} strokeWidth="1" />
            </pattern>
          </defs>

          <rect width="1080" height="470" fill={pal.canvasBg} />
          <rect width="1080" height="470" fill="url(#mimicGrid)" />

          {/* Clean Top-Right Legend */}
          <g transform="translate(866, 8)">
            <rect x="0" y="0" width="202" height="20" rx="6" fill={pal.hudBg} stroke={pal.hudStroke} />
            <circle cx="13" cy="10" r="3" fill={pal.alertCore} />
            <text x="21" y="13" fill={pal.hudText} fontSize="9">Attack</text>
            <circle cx="70" cy="10" r="3" fill={pal.energizedCore} />
            <text x="78" y="13" fill={pal.hudText} fontSize="9">Energized</text>
            <circle cx="144" cy="10" r="3" fill={pal.openCore} />
            <text x="152" y="13" fill={pal.hudText} fontSize="9">Open</text>
          </g>

          {/* HV Pipe Conduits + Dual 110/10 kV 25 MVA Transformers */}
          {[192, 278].map((ty, idx) => {
            const d = `M 98 ${idx === 0 ? 224 : 246} L 122 ${idx === 0 ? 224 : 246} L 122 ${ty} L 282 ${ty}`;
            return (
              <g key={ty}>
                <path d={d} fill="none" stroke={pal.sheath} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
                <path d={d} fill="none" stroke={pal.energizedCore} strokeWidth="2.2" />
                <path d={d} fill="none" stroke={pal.flowTick} strokeWidth="1.2" className="animate-power-flow" />

                <rect x="157" y={ty - 27} width="54" height="54" rx="9" fill={pal.tileBg} stroke={pal.tileStroke} />
                <circle cx="204" cy={ty - 20} r="2.2" fill={pal.energizedCore} />
                <image
                  href="/assets/scada/energy-meter.png"
                  x={184 - 22}
                  y={ty - 22}
                  width={44}
                  height={44}
                  preserveAspectRatio="xMidYMid meet"
                  style={{ filter: pal.imgFilter }}
                />
              </g>
            );
          })}

          {/* Transformer HUD pill */}
          <g transform="translate(184, 336)">
            <rect x="-56" y="-11" width="112" height="22" rx="6" fill={pal.hudBg} stroke={pal.hudStroke} />
            <text x="0" y="3.5" textAnchor="middle" fill={pal.hudText} fontSize="9.2" fontWeight="500" fontFamily="JetBrains Mono, monospace">
              2×25 MVA · {(viewMode === "hmi" ? state.kpis.obs_trafo_p_mw : state.kpis.trafo_p_mw).toFixed(1)} MW
            </text>
          </g>

          {/* Precision Conduits + Breaker Couplings */}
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

            const coreColor = isSuspect ? pal.alertCore : closed ? pal.energizedCore : pal.openCore;
            const isTie = line.line_id === "L_TIE_AB";
            const shortCode = line.breaker_id.replace("CB_", "");
            const halfW = shortCode.length > 5 ? 39 : 31;

            return (
              <g key={line.line_id}>
                <path
                  d={spec.pathD}
                  fill="none"
                  stroke={pal.sheath}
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
                    stroke={isSuspect ? "#fca5a5" : pal.flowTick}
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
                      rx="6"
                      fill={pal.hudBg}
                      stroke={isSuspect ? "rgba(220, 38, 38, 0.5)" : pal.hudStroke}
                    />
                    <text
                      x="0"
                      y="3"
                      textAnchor="middle"
                      fill={isSuspect ? pal.alertCore : pal.hudText}
                      fontSize="9"
                      fontWeight="500"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {displayP.toFixed(2)} MW · {displayLoad.toFixed(0)}%
                    </text>
                  </g>
                )}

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
                    rx="6"
                    fill={
                      lstate.blocked_recently
                        ? isDark
                          ? "#2b1215"
                          : "#fef2f2"
                        : pal.cbBg
                    }
                    stroke={
                      lstate.blocked_recently
                        ? pal.alertCore
                        : closed
                        ? pal.cbStroke
                        : pal.openCore
                    }
                    strokeWidth={lstate.blocked_recently ? "1.5" : "1"}
                  />
                  <circle
                    cx={spec.cbX - halfW + 11}
                    cy={spec.cbY}
                    r="2.5"
                    fill={
                      lstate.blocked_recently
                        ? pal.alertCore
                        : closed
                        ? pal.energizedCore
                        : pal.openCore
                    }
                  />
                  <text
                    x={spec.cbX + 4}
                    y={spec.cbY + 3.2}
                    textAnchor="middle"
                    fill={lstate.blocked_recently ? pal.alertCore : pal.cbText}
                    fontSize="8.5"
                    fontWeight="600"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {shortCode}
                  </text>

                  {lstate.blocked_recently && (
                    <g transform={`translate(${spec.cbX}, ${spec.cbY + 18})`}>
                      <rect x="-28" y="-6" width="56" height="12" rx="3" fill="#dc2626" />
                      <text x="0" y="2.5" textAnchor="middle" fill="#ffffff" fontSize="7.2" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                        BLOCKED
                      </text>
                    </g>
                  )}

                  {viewMode === "split" && isDiverged && !lstate.blocked_recently && (
                    <g transform={`translate(${spec.cbX}, ${spec.cbY + 18})`}>
                      <rect x="-27" y="-6" width="54" height="12" rx="3" fill="#d97706" />
                      <text x="0" y="2.5" textAnchor="middle" fill="#ffffff" fontSize="7.2" fontWeight="700" fontFamily="JetBrains Mono, monospace">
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
            <rect x="284" y="66" width="16" height="338" rx="5" fill={pal.busFill} stroke={pal.busStroke} strokeWidth="1.2" />
            <line x1="292" y1="78" x2="292" y2="392" stroke={pal.energizedCore} strokeWidth="2.5" />
            {[92, 235, 378].map((py) => (
              <circle key={py} cx="292" cy={py} r="4" fill={pal.tileBg} stroke={pal.energizedCore} strokeWidth="1.5" />
            ))}
            <rect x="224" y="22" width="136" height="22" rx="6" fill={pal.hudBg} stroke={pal.hudStroke} />
            <text x="292" y="36.5" textAnchor="middle" fill={pal.labelMain} fontSize="9.5" fontWeight="600" fontFamily="JetBrains Mono, monospace">
              10 kV BUS · {b1Vm.toFixed(3)} pu
            </text>
          </g>

          {/* 3D PNG Equipment Tiles */}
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
                ? pal.alertCore
                : is110
                ? "#2563eb"
                : bus.has_pv
                ? "#d97706"
                : pal.energizedCore;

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
                <rect
                  x={pos.x - 28}
                  y={pos.y - 28}
                  width="56"
                  height="56"
                  rx="10"
                  fill={isBusSuspect ? pal.tileAlertBg : pal.tileBg}
                  stroke={isBusSuspect || !energized ? pal.alertCore : pal.tileStroke}
                  strokeWidth={isBusSuspect || !energized ? "1.6" : "1"}
                />
                <circle cx={pos.x + 21} cy={pos.y - 21} r="2.4" fill={ledColor} />

                <image
                  href={pos.sprite}
                  x={pos.x - 23}
                  y={pos.y - 23}
                  width={46}
                  height={46}
                  preserveAspectRatio="xMidYMid meet"
                  opacity={energized ? 0.98 : 0.35}
                  style={{
                    filter: energized ? pal.imgFilter : "grayscale(1) brightness(0.75)",
                  }}
                />

                <text x={textX} y={textY} textAnchor={anchor} fill={pal.labelMain} fontSize="10.2" fontWeight="600">
                  {pos.shortLabel}
                </text>
                <text
                  x={textX}
                  y={textY + 12}
                  textAnchor={anchor}
                  fill={energized ? pal.labelSub : pal.alertCore}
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
                    <rect x="-25" y="-6" width="50" height="12" rx="3" fill="#d97706" />
                    <text x="0" y="2.5" textAnchor="middle" fill="#ffffff" fontSize="7.2" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                      SPOOFED
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Breaker Interactive Command Modal */}
      {selectedBreaker && selectedLineState && (
        <div className="absolute bottom-5 right-5 w-80 soc-card p-4 z-20 shadow-2xl">
          <div className="flex items-start justify-between mb-2">
            <div>
              <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-mono font-medium">
                {selectedBreaker.breaker_id} · {selectedBreaker.rtu_id}
              </div>
              <div className="text-sm font-semibold text-[var(--ink-1)]">{selectedBreaker.label}</div>
            </div>
            <button onClick={() => setSelectedBreaker(null)} className="text-[var(--ink-3)] hover:text-[var(--ink-1)] cursor-pointer">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="soc-card-inner p-2.5 text-[11px] text-[var(--ink-2)] space-y-1 mb-3 font-mono">
            <div>
              True:{" "}
              <span className={selectedLineState.true_closed ? "text-emerald-700 dark:text-emerald-400 font-semibold" : "text-red-600 dark:text-red-400 font-semibold"}>
                {selectedLineState.true_closed ? "CLOSED" : "OPEN"}
              </span>{" "}
              | Wire HMI:{" "}
              <span className={selectedLineState.obs_closed ? "text-emerald-700 dark:text-emerald-300" : "text-red-600 dark:text-red-300"}>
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
              <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                {(state.detection.line_max_z?.[selectedBreaker.line_id] ?? 0).toFixed(2)}
              </span>
            </div>
          </div>

          <p className="text-[10.5px] text-[var(--ink-3)] mb-2.5 leading-snug">
            Rogue OPEN tests if Physics Guard blocks an unauthorized trip; Auth OPEN simulates approved maintenance.
          </p>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <button
              onClick={() => {
                onBreakerCommand(selectedBreaker.breaker_id, "OPEN", false);
                setSelectedBreaker(null);
              }}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-full bg-red-600/12 text-red-700 dark:text-red-300 border border-red-600/30 hover:bg-red-600/20 font-medium cursor-pointer"
            >
              <ShieldAlert className="h-3.5 w-3.5" /> Rogue OPEN
            </button>
            <button
              onClick={() => {
                onBreakerCommand(selectedBreaker.breaker_id, "OPEN", true);
                setSelectedBreaker(null);
              }}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-full bg-amber-500/12 text-amber-800 dark:text-amber-300 border border-amber-500/35 hover:bg-amber-500/20 font-medium cursor-pointer"
            >
              <ShieldCheck className="h-3.5 w-3.5" /> Auth OPEN
            </button>
            <button
              onClick={() => {
                onBreakerCommand(selectedBreaker.breaker_id, "CLOSE", true);
                setSelectedBreaker(null);
              }}
              className="col-span-2 flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-full soc-btn-forest font-medium cursor-pointer"
            >
              Authorized CLOSE / Restore
            </button>
          </div>
        </div>
      )}

      {/* Bus Physics Inspector Modal */}
      {selectedBus && selectedBusState && (
        <div className="absolute bottom-5 right-5 w-80 soc-card p-4 z-20 shadow-2xl">
          <div className="flex items-start justify-between mb-2">
            <div>
              <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-mono flex items-center gap-1.5 font-medium">
                <Cpu className="h-3.5 w-3.5" /> {selectedBus.bus_id}
              </div>
              <div className="text-sm font-semibold text-[var(--ink-1)]">{selectedBus.label}</div>
            </div>
            <button onClick={() => setSelectedBus(null)} className="text-[var(--ink-3)] hover:text-[var(--ink-1)] cursor-pointer">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="soc-card-inner p-2.5 text-[11px] text-[var(--ink-2)] space-y-1.5 font-mono">
            <div>
              RTU: <span className="text-[var(--ink-1)] font-semibold">{selectedBus.rtu_id}</span> · Tier:{" "}
              <span className="uppercase text-emerald-700 dark:text-emerald-400 font-semibold">{selectedBus.criticality}</span>
            </div>
            <div>
              Voltage True vs Obs:{" "}
              <span className="text-emerald-700 dark:text-emerald-400">{selectedBusState.true_vm_pu.toFixed(4)}</span> /{" "}
              <span className="text-blue-600 dark:text-blue-400">{selectedBusState.obs_vm_pu.toFixed(4)}</span> pu
            </div>
            <div>
              Load True vs Obs:{" "}
              <span className="text-emerald-700 dark:text-emerald-400">{selectedBusState.true_p_load_mw.toFixed(3)}</span> /{" "}
              <span className="text-blue-600 dark:text-blue-400">{selectedBusState.obs_p_load_mw.toFixed(3)}</span> MW
            </div>
            {selectedBus.has_pv && (
              <div>
                Solar PV Gen:{" "}
                <span className="text-amber-600 dark:text-amber-400">{selectedBusState.true_p_gen_mw.toFixed(3)} MW</span>
              </div>
            )}
            <div>
              Bus KCL Imbalance (ΔP):{" "}
              <span
                className={
                  Math.abs(state.detection.bus_kcl_mw?.[selectedBus.bus_id] ?? 0) > 0.25
                    ? "text-red-600 dark:text-red-400 font-bold"
                    : "text-emerald-700 dark:text-emerald-400 font-semibold"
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
