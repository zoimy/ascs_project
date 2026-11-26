import {
  Clock,
  FastForward,
  GitBranch,
  Moon,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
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
    action:
      | "play"
      | "pause"
      | "step"
      | "reset"
      | "set_defense"
      | "set_flisr"
      | "set_speed"
      | "restore_breakers",
    extra?: { defense_armed?: boolean; flisr_enabled?: boolean; speed_hz?: number }
  ) => void;
}

export function HeaderBar({
  state,
  wsConnected,
  isDark,
  onToggleTheme,
  onControl,
}: HeaderBarProps) {
  const armed = state?.defense_armed ?? true;
  const flisrEnabled = state?.flisr_enabled ?? true;
  const running = state?.running ?? false;
  const speedHz = state?.speed_hz ?? 1.0;
  const isFast = speedHz >= 1.8;
  const det = state?.detection;
  const kpis = state?.kpis;

  const hasOpenFeederBreaker = state
    ? Object.values(state.lines).some((l) => l.line_id !== "L_TIE_AB" && !l.true_closed) ||
      (kpis?.unsupplied_mw ?? 0) > 0.05
    : false;

  const hasOutage = (kpis?.unsupplied_mw ?? 0) > 0.05;
  const hasAlert = Boolean(det?.is_alert);

  const statusText = hasOutage
    ? "Power Outage"
    : hasAlert
    ? "Attack Detected"
    : !armed
    ? "Unprotected"
    : "Grid Safe";

  const statusDotCls = hasOutage || !armed
    ? "bg-red-500"
    : hasAlert
    ? "bg-amber-500"
    : "bg-emerald-600 dark:bg-emerald-500";

  const statusTextCls = hasOutage || !armed
    ? "text-red-700 dark:text-red-400"
    : hasAlert
    ? "text-amber-700 dark:text-amber-400"
    : "text-emerald-800 dark:text-emerald-400";

  return (
    <header className="px-4 lg:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-header)]">
      {/* Plain-English Live Status & Clock */}
      <div className="soc-pill rounded-lg px-1 py-1 flex items-center gap-1 text-xs tabular-nums">
        <div
          className="px-3 py-1 rounded-md bg-[var(--bg-card)] flex items-center gap-2"
          title={
            wsConnected
              ? `Live connection active · ${state?.mqtt_mode === "mqtt-broker" ? "MQTT Broker" : "In-Process Bus"}`
              : "Reconnecting to simulation server..."
          }
        >
          <span className={`h-2 w-2 rounded-full ${wsConnected ? statusDotCls : "bg-red-500"}`} />
          <span className={`font-semibold ${statusTextCls}`}>
            {wsConnected ? statusText : "Reconnecting..."}
          </span>
        </div>

        <div
          className="px-3 py-1 rounded-md bg-[var(--bg-card)] flex items-center gap-1.5 text-[var(--ink-2)]"
          title={`Simulated grid clock · Step #${state?.tick ?? 0} (5 min per tick)`}
        >
          <Clock className="h-3.5 w-3.5 text-[var(--ink-3)]" />
          <span className="font-mono font-medium text-[var(--ink-1)]">
            {state?.sim_time_str ?? "--:--"}
          </span>
        </div>
      </div>

      {/* Simple Right Control Cluster */}
      <div className="flex flex-wrap items-center gap-2">
        {hasOpenFeederBreaker && (
          <button
            onClick={() => onControl("restore_breakers")}
            title="Clear active faults and turn power back on across all lines"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-amber-600/35 bg-amber-500/12 text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer transition"
          >
            <Wrench className="h-3.5 w-3.5" /> Restore Power
          </button>
        )}

        <button
          onClick={() => onControl("set_flisr", { flisr_enabled: !flisrEnabled })}
          title="Automatically reroutes power through backup link TIE_AB if a line drops (FLISR)"
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition ${
            flisrEnabled
              ? "border-sky-600/35 bg-sky-500/10 text-sky-800 dark:text-sky-300 hover:bg-sky-500/18"
              : "soc-btn-outline text-[var(--ink-3)]"
          }`}
        >
          <GitBranch className="h-3.5 w-3.5" />
          Auto-Backup: {flisrEnabled ? "ON" : "OFF"}
        </button>

        <button
          onClick={() => onControl("set_defense", { defense_armed: !armed })}
          title={
            armed
              ? "Protection is ON and blocks hacker switch-off commands. Click to turn OFF for comparison."
              : "Protection is OFF — attacks can cut power. Click to turn ON."
          }
          className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
            armed
              ? "border-emerald-600/35 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/18"
              : "bg-red-600 text-white border-red-700 hover:bg-red-700"
          }`}
        >
          {armed ? (
            <>
              <ShieldCheck className="h-3.5 w-3.5" /> Protection: ON
            </>
          ) : (
            <>
              <ShieldAlert className="h-3.5 w-3.5" /> Protection: OFF
            </>
          )}
        </button>

        {/* Playback Strip */}
        <div className="soc-pill flex items-center rounded-lg p-0.5 gap-0.5">
          <button
            onClick={() => onControl(running ? "pause" : "play")}
            className="px-2.5 py-1 rounded-md hover:bg-[var(--bg-pill-active)] text-[var(--ink-1)] cursor-pointer transition text-xs font-medium flex items-center gap-1"
            title={running ? "Pause simulation" : "Resume simulation"}
          >
            {running ? (
              <>
                <Pause className="h-3.5 w-3.5" /> Pause
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" /> Play
              </>
            )}
          </button>
          <button
            onClick={() => onControl("set_speed", { speed_hz: isFast ? 1.0 : 2.0 })}
            className={`px-2.5 py-1 rounded-md cursor-pointer transition text-xs font-mono font-medium flex items-center gap-1 ${
              isFast
                ? "bg-[var(--bg-pill-active)] text-emerald-700 dark:text-emerald-400 font-semibold shadow-2xs"
                : "text-[var(--ink-2)] hover:text-[var(--ink-1)]"
            }`}
            title="Toggle simulation speed between 1× (normal) and 2× (fast)"
          >
            <FastForward className="h-3 w-3" /> {isFast ? "2×" : "1×"}
          </button>
          <button
            onClick={() => onControl("reset")}
            className="p-1.5 rounded-md hover:bg-[var(--bg-pill-active)] text-[var(--ink-2)] hover:text-[var(--ink-1)] cursor-pointer transition"
            title="Restart simulation from the beginning"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Light / Dark Theme Toggle */}
        <button
          onClick={onToggleTheme}
          className="soc-btn-outline px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 text-xs font-medium cursor-pointer transition"
          title={isDark ? "Switch to Light theme" : "Switch to Dark theme"}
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
