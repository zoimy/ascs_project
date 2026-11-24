import {
  Gauge,
  Moon,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SkipForward,
  Sun,
  Wrench,
} from "lucide-react";
import type { TwinState } from "../types";

interface HeaderBarProps {
  state: TwinState | null;
  wsConnected: boolean;
  isDark: boolean;
  onToggleTheme: () => void;
  onControl: (
    action: "play" | "pause" | "step" | "reset" | "set_defense" | "set_speed" | "restore_breakers",
    extra?: { defense_armed?: boolean; speed_hz?: number }
  ) => void;
}

const SPEED_OPTIONS = [
  { label: "0.5×", hz: 0.5 },
  { label: "1×", hz: 1.0 },
  { label: "2×", hz: 2.0 },
  { label: "4×", hz: 4.0 },
];

export function HeaderBar({
  state,
  wsConnected,
  isDark,
  onToggleTheme,
  onControl,
}: HeaderBarProps) {
  const armed = state?.defense_armed ?? true;
  const running = state?.running ?? false;
  const speedHz = state?.speed_hz ?? 1.0;
  const det = state?.detection;
  const kpis = state?.kpis;

  const hasOpenFeederBreaker = state
    ? Object.values(state.lines).some((l) => l.line_id !== "L_TIE_AB" && !l.true_closed) ||
      (kpis?.unsupplied_mw ?? 0) > 0.05
    : false;

  return (
    <header className="px-4 lg:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-header)]">
      {/* Context Strip */}
      <div className="soc-pill rounded-full px-1.5 py-1 flex flex-wrap items-center gap-1 text-[11px] tabular-nums">
        <div
          className="px-3 py-1 rounded-full bg-[var(--bg-card)] flex items-center gap-1.5 shadow-2xs"
          title="Simulated 110/10 kV radial feeder topology"
        >
          <span className="text-[var(--ink-3)]">Feeder</span>
          <span className="text-[var(--ink-1)] font-medium">Chisinau-Est 110/10kV</span>
        </div>

        <div
          className="px-3 py-1 rounded-full bg-[var(--bg-card)] flex items-center gap-1.5 shadow-2xs"
          title="Live WebSocket stream & telemetry transport mode"
        >
          <span
            className={`h-2 w-2 rounded-full ${
              wsConnected ? "bg-emerald-600 dark:bg-emerald-500" : "bg-red-500"
            }`}
          />
          <span className="text-[var(--ink-3)]">Bus</span>
          <span className="text-[var(--ink-1)] font-mono">
            {state?.mqtt_mode === "mqtt-broker" ? "MQTT Live" : "MQTT In-Proc"}
          </span>
        </div>

        <div
          className="px-3 py-1 rounded-full bg-[var(--bg-card)] flex items-center gap-1.5 shadow-2xs"
          title="Simulated grid time (5 min per tick)"
        >
          <span className="text-[var(--ink-3)]">Clock</span>
          <span className="font-mono text-[var(--ink-1)] font-medium">
            {state?.sim_time_str ?? "--:--"}
          </span>
          <span className="text-[var(--ink-3)] font-mono">#{state?.tick ?? 0}</span>
        </div>

        <div
          className="px-3 py-1 rounded-full bg-[var(--bg-card)] flex items-center gap-1.5 shadow-2xs"
          title="Current Physics + ML detector status"
        >
          <span className="text-[var(--ink-3)]">Guard</span>
          <span
            className={`font-medium font-mono ${
              det?.is_alert ? "text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"
            }`}
          >
            {det?.is_alert ? det.predicted_attack : "Nominal"}
          </span>
        </div>
      </div>

      {/* Right Control Cluster */}
      <div className="flex flex-wrap items-center gap-2">
        {hasOpenFeederBreaker && (
          <button
            onClick={() => onControl("restore_breakers")}
            title="Clear active faults and re-close all open feeder breakers"
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium border border-amber-600/35 bg-amber-500/12 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer transition"
          >
            <Wrench className="h-3.5 w-3.5" /> Restore Grid
          </button>
        )}

        <button
          onClick={() => onControl("set_defense", { defense_armed: !armed })}
          title={
            armed
              ? "Physics Guard is armed and blocks unauthorized breaker trips. Click to bypass and test unprotected impact."
              : "Defense is bypassed — attacks will trip real breakers. Click to re-arm."
          }
          className={`flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-medium transition cursor-pointer ${
            armed
              ? "soc-btn-forest"
              : "bg-red-600 text-white border border-red-700 hover:bg-red-700"
          }`}
        >
          {armed ? (
            <>
              <ShieldCheck className="h-3.5 w-3.5" /> Defense Armed
            </>
          ) : (
            <>
              <ShieldAlert className="h-3.5 w-3.5" /> Defense Bypassed
            </>
          )}
        </button>

        {/* Speed Selector */}
        <div
          className="soc-pill flex items-center rounded-full p-0.5 pl-2.5 text-[11px] font-mono gap-0.5"
          title="Simulation tick speed"
        >
          <span className="flex items-center gap-1 text-[10px] font-sans font-medium text-[var(--ink-3)] mr-1">
            <Gauge className="h-3 w-3" /> Speed
          </span>
          {SPEED_OPTIONS.map((opt) => {
            const active = Math.abs(speedHz - opt.hz) < 0.15;
            return (
              <button
                key={opt.label}
                onClick={() => onControl("set_speed", { speed_hz: opt.hz })}
                title={`Set simulation speed to ${opt.label}`}
                className={`px-2.5 py-1 rounded-full cursor-pointer transition ${
                  active
                    ? "bg-[var(--bg-pill-active)] text-[var(--ink-1)] font-semibold shadow-2xs"
                    : "text-[var(--ink-3)] hover:text-[var(--ink-1)]"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Transport Controls */}
        <div className="soc-pill flex items-center rounded-full p-0.5 gap-0.5">
          <button
            onClick={() => onControl(running ? "pause" : "play")}
            className="px-2.5 py-1 rounded-full hover:bg-[var(--bg-pill-active)] text-[var(--ink-2)] hover:text-[var(--ink-1)] cursor-pointer transition text-[11px] font-medium flex items-center gap-1"
            title={running ? "Pause simulation loop" : "Resume simulation loop"}
          >
            {running ? (
              <>
                <Pause className="h-3.5 w-3.5" /> Pause
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" /> Resume
              </>
            )}
          </button>
          <button
            onClick={() => onControl("step")}
            className="p-1.5 rounded-full hover:bg-[var(--bg-pill-active)] text-[var(--ink-2)] hover:text-[var(--ink-1)] cursor-pointer transition"
            title="Advance simulation by 1 tick"
          >
            <SkipForward className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => onControl("reset")}
            className="p-1.5 rounded-full hover:bg-[var(--bg-pill-active)] text-[var(--ink-2)] hover:text-[var(--ink-1)] cursor-pointer transition"
            title="Reset simulation to tick #1"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Light / Dark Theme Toggle */}
        <button
          onClick={onToggleTheme}
          className="soc-btn-outline px-3 py-1.5 rounded-full flex items-center gap-1.5 text-xs font-medium cursor-pointer transition"
          title={isDark ? "Switch to Light (Donezo) theme" : "Switch to Dark theme"}
        >
          {isDark ? (
            <>
              <Sun className="h-3.5 w-3.5" /> Light
            </>
          ) : (
            <>
              <Moon className="h-3.5 w-3.5" /> Dark
            </>
          )}
        </button>
      </div>
    </header>
  );
}
