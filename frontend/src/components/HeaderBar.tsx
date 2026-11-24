import {
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SkipForward,
  Wrench,
} from "lucide-react";
import type { TwinState } from "../types";

interface HeaderBarProps {
  state: TwinState | null;
  wsConnected: boolean;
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

export function HeaderBar({ state, wsConnected, onControl }: HeaderBarProps) {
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
    <header className="px-4 lg:px-6 pt-3 pb-2 flex flex-wrap items-center justify-between gap-3 border-b border-[#1c1e24] bg-[#0b0c0f]">
      {/* Context Strip */}
      <div className="soc-pill rounded-lg px-1.5 py-1 flex flex-wrap items-center gap-1 text-[11px] tabular-nums">
        <div className="px-2.5 py-1 rounded-md bg-[#0e1014] flex items-center gap-1.5">
          <span className="text-zinc-500">Feeder</span>
          <span className="text-zinc-200 font-medium">Chisinau-Est 110/10kV</span>
        </div>

        <div className="px-2.5 py-1 rounded-md bg-[#0e1014] flex items-center gap-1.5">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              wsConnected ? "bg-emerald-500" : "bg-red-500"
            }`}
          />
          <span className="text-zinc-500">Bus</span>
          <span className="text-zinc-200 font-mono">
            {state?.mqtt_mode === "mqtt-broker" ? "MQTT Live" : "MQTT In-Proc"}
          </span>
        </div>

        <div className="px-2.5 py-1 rounded-md bg-[#0e1014] flex items-center gap-1.5">
          <span className="text-zinc-500">Clock</span>
          <span className="font-mono text-zinc-100 font-medium">
            {state?.sim_time_str ?? "--:--"}
          </span>
          <span className="text-zinc-500 font-mono">#{state?.tick ?? 0}</span>
        </div>

        <div className="px-2.5 py-1 rounded-md bg-[#0e1014] flex items-center gap-1.5">
          <span className="text-zinc-500">Guard</span>
          <span
            className={`font-medium font-mono ${
              det?.is_alert ? "text-red-400" : "text-emerald-400"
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
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 cursor-pointer transition"
          >
            <Wrench className="h-3.5 w-3.5" /> Restore Grid
          </button>
        )}

        <button
          onClick={() => onControl("set_defense", { defense_armed: !armed })}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
            armed
              ? "soc-btn-emerald"
              : "bg-red-500/12 text-red-300 border-red-500/40 hover:bg-red-500/20"
          }`}
        >
          {armed ? (
            <>
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" /> Defense Armed
            </>
          ) : (
            <>
              <ShieldAlert className="h-3.5 w-3.5 text-red-400" /> Defense Bypassed
            </>
          )}
        </button>

        {/* Speed Selector */}
        <div className="soc-pill flex items-center rounded-lg p-0.5 text-[11px] font-mono">
          {SPEED_OPTIONS.map((opt) => {
            const active = Math.abs(speedHz - opt.hz) < 0.15;
            return (
              <button
                key={opt.label}
                onClick={() => onControl("set_speed", { speed_hz: opt.hz })}
                className={`px-2 py-1 rounded-md cursor-pointer transition ${
                  active
                    ? "bg-[#22252e] text-zinc-100 font-semibold"
                    : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Transport Controls */}
        <div className="soc-pill flex items-center rounded-lg p-0.5">
          <button
            onClick={() => onControl(running ? "pause" : "play")}
            className="p-1.5 rounded-md hover:bg-[#22252e] text-zinc-300 cursor-pointer transition"
            title={running ? "Pause simulation" : "Play simulation"}
          >
            {running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </button>
          <button
            onClick={() => onControl("step")}
            className="p-1.5 rounded-md hover:bg-[#22252e] text-zinc-300 cursor-pointer transition"
            title="Step 1 tick"
          >
            <SkipForward className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => onControl("reset")}
            className="p-1.5 rounded-md hover:bg-[#22252e] text-zinc-300 cursor-pointer transition"
            title="Reset twin"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}
