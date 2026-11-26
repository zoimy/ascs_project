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
    pathD: "M 302 114 L 486 114",
    cbX: 396,
    cbY: 114,
    hudX: 396,
    hudY: 78,
  },
  L_FA_HOSP: {
    pathD: "M 544 106 L 594 106 Q 604 106 604 96 L 604 82 Q 604 72 614 72 L 822 72",
    cbX: 704,
    cbY: 72,
    hudX: 704,
    hudY: 38,
  },
  L_FA_HEAT: {
    pathD: "M 544 122 L 594 122 Q 604 122 604 132 L 604 146 Q 604 156 614 156 L 822 156",
    cbX: 704,
    cbY: 156,
    hudX: 704,
    hudY: 190,
  },
  L_FB_HEAD: {
    pathD: "M 302 266 L 438 266",
    cbX: 370,
    cbY: 266,
    hudX: 370,
    hudY: 230,
  },
  L_FB_COMM: {
    pathD: "M 494 266 L 620 266",
    cbX: 557,
    cbY: 266,
    hudX: 557,
    hudY: 230,
  },
  L_FB_TELECOM: {
    pathD: "M 676 266 L 822 266",
    cbX: 750,
    cbY: 266,
    hudX: 750,
    hudY: 230,
  },
  L_FC_HEAD: {
    pathD: "M 302 410 L 486 410",
    cbX: 396,
    cbY: 410,
    hudX: 396,
    hudY: 374,
  },
  L_FC_AGRO: {
    pathD: "M 544 402 L 594 402 Q 604 402 604 392 L 604 378 Q 604 368 614 368 L 822 368",
    cbX: 704,
    cbY: 368,
    hudX: 704,
    hudY: 334,
  },
  L_FC_PV: {
    pathD: "M 544 418 L 594 418 Q 604 418 604 428 L 604 438 Q 604 448 614 448 L 822 448",
    cbX: 704,
    cbY: 448,
    hudX: 704,
    hudY: 482,
  },
  L_TIE_AB: {
    pathD: "M 854 186 L 854 236",
    cbX: 854,
    cbY: 211,
    hudX: 854,
    hudY: 211,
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
    y: 266,
    shortLabel: "110 kV Grid",
    labelSide: "bottom",
    sprite: "/assets/scada/transmission-tower.png",
  },
  B2_10kV_Spital_Nod: {
    x: 516,
    y: 114,
    shortLabel: "Spital Nod",
    labelSide: "bottom",
    sprite: "/assets/scada/control-panel.png",
  },
  B3_10kV_Spital_Regional: {
    x: 854,
    y: 72,
    shortLabel: "Spitalul Regional",
    labelSide: "right",
    sprite: "/assets/scada/hospital.png",
  },
  B4_10kV_Termoelectrica_Pump: {
    x: 854,
    y: 156,
    shortLabel: "Termoelectrica",
    labelSide: "right",
    sprite: "/assets/scada/pump.png",
  },
  B5_10kV_Riscani_Nord: {
    x: 466,
    y: 266,
    shortLabel: "Riscani Nord",
    labelSide: "bottom",
    sprite: "/assets/scada/city-buildings.png",
  },
  B6_10kV_Centru_Comercial: {
    x: 648,
    y: 266,
    shortLabel: "Centru Comercial",
    labelSide: "bottom",
    sprite: "/assets/scada/shop.png",
  },
  B7_10kV_Moldtelecom_POP: {
    x: 854,
    y: 266,
    shortLabel: "Telecom POP",
    labelSide: "right",
    sprite: "/assets/scada/server.png",
  },
  B8_10kV_Zona_Industriala: {
    x: 516,
    y: 410,
    shortLabel: "Zona Industriala",
    labelSide: "bottom",
    sprite: "/assets/scada/factory.png",
  },
  B9_10kV_Depozit_Frigorific: {
    x: 854,
    y: 368,
    shortLabel: "Depozit Frigorific",
    labelSide: "right",
    sprite: "/assets/scada/air-conditioner.png",
  },
  B10_10kV_Parc_Fotovoltaic: {
    x: 854,
    y: 448,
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

  // Theme-adaptive SVG Palette
  const pal = isDark
    ? {
        canvasBg: "#0b0d11",
        gridStroke: "rgba(255, 255, 255, 0.025)",
        sheath: "#171a22",
        energizedCore: "#10b981",
        flowTick: "#a7f3d0",
        openCore: "#4b5563",
        alertCore: "#ef4444",
        warnCore: "#f59e0b",
        flisrCore: "#38bdf8",
        tileBg: "#12151c",
        tileAlertBg: "#241114",
        tileStroke: "#262b36",
        hudBg: "#12151c",
        hudStroke: "#262b36",
        hudText: "#a1a1aa",
        cbBg: "#161922",
        cbStroke: "#323846",
        cbText: "#e4e4e7",
        labelMain: "#f4f4f5",
        labelSub: "#9ca3af",
        busFill: "#14171f",
        busStroke: "#2a2f3c",
        imgFilter: "saturate(0.55) contrast(1.06) brightness(0.92)",
      }
    : {
        canvasBg: "#f8faf9",
        gridStroke: "rgba(15, 23, 42, 0.04)",
        sheath: "#e3ebe6",
        energizedCore: "#15803d",
        flowTick: "#86efac",
        openCore: "#9ca3af",
        alertCore: "#dc2626",
        warnCore: "#d97706",
        flisrCore: "#0284c7",
        tileBg: "#ffffff",
        tileAlertBg: "#fef2f2",
        tileStroke: "#cfd7d3",
        hudBg: "#ffffff",
        hudStroke: "#d1d5db",
        hudText: "#374151",
        cbBg: "#ffffff",
        cbStroke: "#cbd5e1",
        cbText: "#111827",
        labelMain: "#111827",
        labelSub: "#4b5563",
        busFill: "#edf2ef",
        busStroke: "#cbd5e1",
        imgFilter: "saturate(0.95) contrast(1.03)",
      };

  const affected = new Set(state.detection.affected_assets);
  const hasActiveAlert = state.detection.is_alert && affected.size > 0;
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
      title: "Main Grid",
      sub: `${(b0State?.true_vm_pu ?? 1.015).toFixed(3)} pu`,
      status: "ok" as const,
    },
    {
      title: "Transformers",
      sub: `${state.kpis.trafo_p_mw.toFixed(1)} MW`,
      status: "ok" as const,
    },
    {
      title: "Hospital Line",
      sub: state.lines["L_FA_HEAD"]?.blocked_recently
        ? "Attack Blocked"
        : state.lines["L_FA_HEAD"]?.true_closed
        ? `${state.lines["L_FA_HEAD"].true_p_from_mw.toFixed(2)} MW`
        : "Off",
      status: faAlert ? ("alert" as const) : ("ok" as const),
    },
    {
      title: "City Line",
      sub: state.lines["L_FB_HEAD"]?.blocked_recently
        ? "Attack Blocked"
        : state.lines["L_FB_HEAD"]?.true_closed
        ? `${state.lines["L_FB_HEAD"].true_p_from_mw.toFixed(2)} MW`
        : "Off",
      status: fbAlert ? ("alert" as const) : ("ok" as const),
    },
    {
      title: "Industry & Solar",
      sub: state.lines["L_FC_HEAD"]?.true_closed
        ? `${state.lines["L_FC_HEAD"].true_p_from_mw.toFixed(2)} MW`
        : "Off",
      status: fcAlert ? ("warn" as const) : ("ok" as const),
    },
  ];

  return (
    <div
      className={
        isFullscreen
          ? "fixed inset-0 z-50 bg-[var(--bg-canvas)]/95 backdrop-blur-sm p-4 lg:p-6 flex flex-col gap-3 overflow-hidden"
          : "soc-card p-4 lg:p-5 relative overflow-hidden"
      }
    >
      {/* Clean Card Header + Mode Switcher + External Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2 shrink-0">
        <div>
          <h2 className="text-[15px] font-semibold text-[var(--ink-1)]">
            Chisinau-Est 110/10 kV Grid
          </h2>
          <p className="text-[11px] text-[var(--ink-3)]">
            Click any switch or building to inspect power flow or test protection
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="hidden sm:flex items-center gap-3 px-2.5 py-1 rounded-lg bg-[var(--bg-inset)] border border-[var(--border-subtle)] text-[10.5px] text-[var(--ink-2)]">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-600" /> Powered
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-sky-500" /> Backup
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-zinc-400" /> Off
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-red-600" /> Alert
            </span>
          </div>

          {isFullscreen && (
            <div className="soc-pill flex items-center rounded-lg p-0.5 text-[11px] font-mono">
              {([100, 125, 150] as const).map((pct) => (
                <button
                  key={pct}
                  onClick={() => setZoomPct(pct)}
                  className={`px-2.5 py-1 rounded-md cursor-pointer transition ${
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

          <div className="soc-pill flex items-center rounded-lg p-0.5 text-[11px] font-medium">
            {(
              [
                {
                  id: "split",
                  label: "Compare",
                  tip: "Compare real electricity flow vs operator screen readings",
                },
                {
                  id: "physics",
                  label: "Real Grid",
                  tip: "Show true physical electricity flow",
                },
                {
                  id: "hmi",
                  label: "Screen",
                  tip: "Show raw readings received by the operator (can be faked)",
                },
              ] as { id: DiagramMode; label: string; tip: string }[]
            ).map((m) => (
              <button
                key={m.id}
                onClick={() => setViewMode(m.id)}
                title={m.tip}
                className={`px-2.5 py-1 rounded-md cursor-pointer transition ${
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
            className="soc-btn-outline flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer transition"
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

      {totalDiscrepancies > 0 && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-300 font-medium">
          <span>
            Fake Data Detected: {totalDiscrepancies} sensor reading
            {totalDiscrepancies > 1 ? "s don't" : " doesn't"} match real electricity flow
          </span>
          <button
            onClick={() => setViewMode(viewMode === "hmi" ? "physics" : "hmi")}
            className="underline font-semibold cursor-pointer"
          >
            {viewMode === "hmi" ? "See Real Grid" : "See Fake Screen"}
          </button>
        </div>
      )}

      {/* Top Row: Clean 5-Cell Feeder Status Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mb-2 shrink-0">
        {statusBadges.map((b) => {
          const isAlert = b.status === "alert";
          const isWarn = b.status === "warn";
          return (
            <div
              key={b.title}
              className={`rounded-lg px-2.5 py-1.5 border flex items-center justify-between gap-1.5 ${
                isAlert
                  ? "bg-red-500/[0.08] border-red-500/35"
                  : isWarn
                  ? "bg-amber-500/[0.08] border-amber-500/35"
                  : "bg-[var(--bg-inset)] border-[var(--border-subtle)]"
              }`}
            >
              <div className="min-w-0">
                <div className="text-[10.5px] font-medium text-[var(--ink-2)] whitespace-nowrap">{b.title}</div>
                <div
                  className={`text-[11px] font-mono font-semibold whitespace-nowrap ${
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
              {(isAlert || isWarn) && (
                <span
                  className={`h-2 w-2 rounded-full shrink-0 ${
                    isAlert ? "bg-red-500" : "bg-amber-500"
                  }`}
                />
              )}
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
          viewBox="0 0 1080 510"
          className={
            isFullscreen
              ? zoomPct === 100
                ? "w-full h-full max-w-full max-h-full"
                : "h-auto shrink-0"
              : "w-full h-auto max-h-[490px] rounded-xl border border-[var(--border-subtle)]"
          }
          style={isFullscreen && zoomPct > 100 ? { width: `${zoomPct}%` } : undefined}
        >
          <defs>
            <pattern id="mimicGrid" width="24" height="24" patternUnits="userSpaceOnUse">
              <path d="M 24 0 L 0 0 0 24" fill="none" stroke={pal.gridStroke} strokeWidth="1" />
            </pattern>
          </defs>

          <rect width="1080" height="510" fill={pal.canvasBg} />
          <rect width="1080" height="510" fill="url(#mimicGrid)" />

          {/* HV Pipe Conduits + Dual 110/10 kV 25 MVA Transformers */}
          {[222, 310].map((ty, idx) => {
            const d = `M 98 ${idx === 0 ? 254 : 278} L 122 ${idx === 0 ? 254 : 278} L 122 ${ty} L 282 ${ty}`;
            return (
              <g key={ty} opacity={hasActiveAlert ? 0.5 : 1}>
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
          <g transform="translate(184, 368)" opacity={hasActiveAlert ? 0.55 : 1}>
            <rect x="-56" y="-11" width="112" height="22" rx="5" fill={pal.hudBg} stroke={pal.hudStroke} />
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
            const isTie = line.line_id === "L_TIE_AB";
            const isFlisrBackfeed = isTie && closed;

            const coreColor = isSuspect
              ? pal.alertCore
              : isFlisrBackfeed
              ? pal.flisrCore
              : closed
              ? pal.energizedCore
              : pal.openCore;
            const shortCode = line.breaker_id.replace("CB_", "");
            const halfW = shortCode.length > 5 ? 39 : 31;
            const branchOpacity =
              hasActiveAlert && !isSuspect && !isDiverged && closed && !isFlisrBackfeed ? 0.38 : 1;

            return (
              <g key={line.line_id} opacity={branchOpacity}>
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
                    stroke={isSuspect ? "#fca5a5" : isFlisrBackfeed ? "#bae6fd" : pal.flowTick}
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
                      fill={pal.hudBg}
                      stroke={isSuspect ? "rgba(220, 38, 38, 0.5)" : isDiverged ? pal.warnCore : pal.hudStroke}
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
                    {viewMode === "split" && isDiverged && (
                      <text
                        x="0"
                        y="-13"
                        textAnchor="middle"
                        fill={pal.warnCore}
                        fontSize="7.6"
                        fontWeight="700"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        HMI {lstate.obs_p_from_mw.toFixed(1)} ≠ {lstate.true_p_from_mw.toFixed(1)} MW
                      </text>
                    )}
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
                    rx="5"
                    fill={
                      lstate.blocked_recently
                        ? isDark
                          ? "#2b1215"
                          : "#fef2f2"
                        : isFlisrBackfeed
                        ? isDark
                          ? "#0f2233"
                          : "#e0f2fe"
                        : pal.cbBg
                    }
                    stroke={
                      lstate.blocked_recently
                        ? pal.alertCore
                        : isFlisrBackfeed
                        ? pal.flisrCore
                        : closed
                        ? pal.cbStroke
                        : pal.openCore
                    }
                    strokeWidth={lstate.blocked_recently || isFlisrBackfeed ? "1.5" : "1"}
                  />
                  <circle
                    cx={spec.cbX - halfW + 11}
                    cy={spec.cbY}
                    r="2.5"
                    fill={
                      lstate.blocked_recently
                        ? pal.alertCore
                        : isFlisrBackfeed
                        ? pal.flisrCore
                        : closed
                        ? pal.energizedCore
                        : pal.openCore
                    }
                  />
                  <text
                    x={spec.cbX + 4}
                    y={spec.cbY + 3.2}
                    textAnchor="middle"
                    fill={
                      lstate.blocked_recently
                        ? pal.alertCore
                        : isFlisrBackfeed
                        ? pal.flisrCore
                        : pal.cbText
                    }
                    fontSize="8.5"
                    fontWeight="600"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {shortCode}
                  </text>

                  {isFlisrBackfeed && (
                    <g transform={`translate(${spec.cbX - 80}, ${spec.cbY})`}>
                      <rect x="-40" y="-8" width="80" height="16" rx="4" fill={pal.flisrCore} />
                      <text x="0" y="3" textAnchor="middle" fill="#ffffff" fontSize="7.2" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                        AUTO-BACKUP
                      </text>
                    </g>
                  )}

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
            <rect x="284" y="88" width="16" height="346" rx="5" fill={pal.busFill} stroke={pal.busStroke} strokeWidth="1.2" />
            <line x1="292" y1="100" x2="292" y2="422" stroke={pal.energizedCore} strokeWidth="2.5" />
            {[114, 266, 410].map((py) => (
              <circle key={py} cx="292" cy={py} r="4" fill={pal.tileBg} stroke={pal.energizedCore} strokeWidth="1.5" />
            ))}
            <rect x="224" y="36" width="136" height="22" rx="6" fill={pal.hudBg} stroke={pal.hudStroke} />
            <text x="292" y="50.5" textAnchor="middle" fill={pal.labelMain} fontSize="9.5" fontWeight="600" fontFamily="JetBrains Mono, monospace">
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

            const accentColor =
              !energized || isBusSuspect
                ? pal.alertCore
                : busDiverged
                ? pal.warnCore
                : is110
                ? "#2563eb"
                : bus.has_pv
                ? "#d97706"
                : pal.energizedCore;
            const tileOpacity =
              hasActiveAlert && !isBusSuspect && !busDiverged && energized ? 0.48 : 1;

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
                opacity={tileOpacity}
                className="cursor-pointer"
              >
                <rect
                  x={pos.x - 28}
                  y={pos.y - 28}
                  width="56"
                  height="56"
                  rx="10"
                  fill={isBusSuspect ? pal.tileAlertBg : pal.tileBg}
                  stroke={isBusSuspect || !energized ? pal.alertCore : busDiverged ? pal.warnCore : pal.tileStroke}
                  strokeWidth={isBusSuspect || !energized || busDiverged ? "1.6" : "1"}
                />
                <circle cx={pos.x + 21} cy={pos.y - 21} r="2.4" fill={accentColor} />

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
            Test whether our defense stops an unauthorized hacker cut, or switch the line off intentionally.
          </p>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <button
              onClick={() => {
                onBreakerCommand(selectedBreaker.breaker_id, "OPEN", false);
                setSelectedBreaker(null);
              }}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-red-600/12 text-red-700 dark:text-red-300 border border-red-600/30 hover:bg-red-600/20 font-medium cursor-pointer"
            >
              <ShieldAlert className="h-3.5 w-3.5" /> Simulate Hacker Cut
            </button>
            <button
              onClick={() => {
                onBreakerCommand(selectedBreaker.breaker_id, "OPEN", true);
                setSelectedBreaker(null);
              }}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-amber-500/12 text-amber-800 dark:text-amber-300 border border-amber-500/35 hover:bg-amber-500/20 font-medium cursor-pointer"
            >
              <ShieldCheck className="h-3.5 w-3.5" /> Planned Switch Off
            </button>
            <button
              onClick={() => {
                onBreakerCommand(selectedBreaker.breaker_id, "CLOSE", true);
                setSelectedBreaker(null);
              }}
              className="col-span-2 flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg soc-btn-forest font-medium cursor-pointer"
            >
              Turn Power Back On
            </button>
          </div>
        </div>
      )}

      {/* Building Inspector Modal */}
      {selectedBus && selectedBusState && (
        <div className="absolute bottom-5 right-5 w-88 soc-card p-4 z-20 shadow-2xl">
          <div className="flex items-start justify-between mb-2">
            <div>
              <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-mono flex items-center gap-1.5 font-medium">
                <Cpu className="h-3.5 w-3.5" /> {selectedBus.rtu_id}
              </div>
              <div className="text-sm font-semibold text-[var(--ink-1)]">{selectedBus.label}</div>
            </div>
            <button onClick={() => setSelectedBus(null)} className="text-[var(--ink-3)] hover:text-[var(--ink-1)] cursor-pointer">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="border-y border-[var(--border-subtle)] py-2 mb-2.5 text-[11px] font-mono space-y-1">
            <div className="flex items-center justify-between text-[var(--ink-2)]">
              <span className="font-sans">Priority Tier</span>
              <span className="text-[var(--ink-1)] font-semibold uppercase">
                {selectedBus.criticality}
              </span>
            </div>
            <div className="flex items-center justify-between text-[var(--ink-2)]">
              <span className="font-sans">Physics Check</span>
              <span
                className={
                  state.detection.is_alert
                    ? "text-amber-600 dark:text-amber-400 font-semibold"
                    : "text-emerald-700 dark:text-emerald-400 font-semibold"
                }
              >
                {state.detection.is_alert
                  ? `Anomaly (χ²=${(state.detection.wls_chi2 ?? 0).toFixed(1)})`
                  : state.detection.wls_converged
                  ? `Verified (χ²=${(state.detection.wls_chi2 ?? 0).toFixed(1)})`
                  : "Normal"}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center soc-card-inner p-2.5 text-[11px] font-mono mb-2">
            <div>
              <div className="text-[9.5px] font-sans text-[var(--ink-3)]">Real Grid</div>
              <div className="font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                {selectedBusState.true_vm_pu.toFixed(4)} pu
              </div>
              <div className="text-[10px] text-[var(--ink-2)]">
                {selectedBusState.true_p_load_mw.toFixed(2)} MW
              </div>
            </div>
            <div>
              <div className="text-[9.5px] font-sans text-[var(--ink-3)]">Screen Reading</div>
              <div
                className={`font-semibold mt-0.5 ${
                  Math.abs(selectedBusState.obs_vm_pu - selectedBusState.true_vm_pu) > 0.015
                    ? "text-amber-600 dark:text-amber-400"
                    : "text-blue-600 dark:text-blue-400"
                }`}
              >
                {selectedBusState.obs_vm_pu.toFixed(4)} pu
              </div>
              <div className="text-[10px] text-[var(--ink-2)]">
                {selectedBusState.obs_p_load_mw.toFixed(2)} MW
              </div>
            </div>
            <div>
              <div className="text-[9.5px] font-sans text-[var(--ink-3)]">Physics Est.</div>
              <div className="font-semibold text-[var(--ink-1)] mt-0.5">
                {state.detection.estimated_buses?.[selectedBus.bus_id]?.vm_pu !== undefined
                  ? `${state.detection.estimated_buses[selectedBus.bus_id].vm_pu.toFixed(4)} pu`
                  : "--"}
              </div>
              <div className="text-[10px] text-[var(--ink-3)]">
                {state.detection.estimated_buses?.[selectedBus.bus_id]?.p_mw !== undefined
                  ? `${Math.abs(state.detection.estimated_buses[selectedBus.bus_id].p_mw ?? 0).toFixed(2)} MW`
                  : "Verified"}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] font-mono text-[var(--ink-2)]">
            <span className="font-sans">Power Balance Error</span>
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
          {selectedBus.has_pv && (
            <div className="flex items-center justify-between text-[11px] font-mono text-[var(--ink-2)] mt-1">
              <span>Solar PV Gen</span>
              <span className="text-amber-600 dark:text-amber-400 font-semibold">
                {selectedBusState.true_p_gen_mw.toFixed(3)} MW
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
