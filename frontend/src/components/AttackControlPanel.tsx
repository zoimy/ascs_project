import { ShieldOff } from "lucide-react";
import type { TwinState } from "../types";

interface AttackControlPanelProps {
  state: TwinState | null;
  isDark?: boolean;
  onTrigger: (kind: string) => void;
}

const SCENARIO_BUTTONS = [
  {
    kind: "FDI_MEASUREMENT",
    title: "Fake Sensor Readings",
    desc: "Alters meter numbers to trick operators",
    tag: "Spoof",
    dot: "bg-amber-500",
  },
  {
    kind: "REPLAY_TELEMETRY",
    title: "Freeze Operator Screen",
    desc: "Loops old data to hide live changes",
    tag: "Replay",
    dot: "bg-blue-500",
  },
  {
    kind: "ROGUE_BREAKER_CMD",
    title: "Cut Hospital Power",
    desc: "Sends an unauthorized switch-off command",
    tag: "Trip",
    dot: "bg-red-500",
  },
  {
    kind: "COORDINATED_BLIND_TRIP",
    title: "Stealth Blackout Attack",
    desc: "Hides the screen while cutting power",
    tag: "Combined",
    dot: "bg-red-600",
  },
  {
    kind: "BENIGN_OVERLOAD_FAULT",
    title: "Real Overload (Safe Test)",
    desc: "Real spike — should NOT trigger false alarm",
    tag: "Control",
    dot: "bg-emerald-600",
  },
];

export function AttackControlPanel({ state, onTrigger }: AttackControlPanelProps) {
  const active = state?.active_scenarios ?? [];
  const flisrEvents = (state?.flisr_events ?? []).slice(0, 2);

  return (
    <div className="soc-card p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-[15px] font-semibold text-[var(--ink-1)]">Try a Cyber Attack</h3>
          <p className="text-[11px] text-[var(--ink-3)]">
            Click any scenario to see how the grid reacts
          </p>
        </div>
        {active.length > 0 && (
          <button
            onClick={() => onTrigger("CLEAR")}
            className="soc-btn-outline flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-lg cursor-pointer shrink-0"
          >
            <ShieldOff className="h-3 w-3" /> Stop Attack
          </button>
        )}
      </div>

      <div className="space-y-1.5">
        {SCENARIO_BUTTONS.map((btn) => {
          const activeScenario = active.find((s) => s.attack_type === btn.kind);
          const isActive = Boolean(activeScenario);
          return (
            <button
              key={btn.kind}
              onClick={() => onTrigger(btn.kind)}
              className={`w-full text-left px-3 py-2 rounded-lg border transition cursor-pointer flex items-center justify-between gap-2 ${
                isActive
                  ? "bg-red-500/[0.08] border-red-500/40 text-[var(--ink-1)] font-semibold"
                  : "bg-[var(--bg-inset)] border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[var(--ink-2)] hover:text-[var(--ink-1)]"
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-medium text-[var(--ink-1)]">
                  <span className={`h-2 w-2 rounded-full shrink-0 ${btn.dot}`} />
                  <span className="truncate">{btn.title}</span>
                </div>
                <div className="text-[10.5px] text-[var(--ink-3)] mt-0.5 pl-4 leading-snug font-normal">
                  {btn.desc}
                </div>
              </div>
              <span
                className={`text-[10px] font-mono px-2 py-0.5 rounded-md border shrink-0 ${
                  isActive
                    ? "bg-emerald-700/15 dark:bg-emerald-500/15 border-emerald-700/35 text-emerald-800 dark:text-emerald-300"
                    : "bg-[var(--bg-card)] border-[var(--border-subtle)] text-[var(--ink-3)]"
                }`}
              >
                {activeScenario ? `Active · ${activeScenario.remaining_ticks}t` : btn.tag}
              </span>
            </button>
          );
        })}
      </div>

      {flisrEvents.length > 0 && (
        <div className="pt-3 border-t border-[var(--border-subtle)] space-y-1.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-700 dark:text-sky-400">
            Auto-Backup Activity
          </div>
          {flisrEvents.map((ev, idx) => (
            <div
              key={`${ev.tick}-${idx}`}
              className="text-[11px] font-mono text-[var(--ink-2)] flex items-start justify-between gap-2"
            >
              <span className="truncate" title={ev.reason}>
                {ev.action} · {ev.breaker_id}
              </span>
              <span className="shrink-0 text-sky-700 dark:text-sky-400 font-semibold">
                {ev.restored_mw > 0 ? `+${ev.restored_mw.toFixed(2)} MW` : ev.reason.slice(0, 18)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
