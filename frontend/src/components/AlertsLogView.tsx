import { useState } from "react";
import { Download, ShieldAlert } from "lucide-react";
import type { TwinState } from "../types";

interface AlertsLogViewProps {
  state: TwinState | null;
}

export function AlertsLogView({ state }: AlertsLogViewProps) {
  const [sevFilter, setSevFilter] = useState<"ALL" | "critical" | "warning">("ALL");
  const allAlerts = state?.alerts ?? [];
  const alerts =
    sevFilter === "ALL" ? allAlerts : allAlerts.filter((a) => a.severity === sevFilter);

  const exportAlerts = () => {
    const blob = new Blob([JSON.stringify(allAlerts, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `scada_forensic_alerts_tick_${state?.tick ?? 0}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="soc-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 className="text-[15px] font-semibold text-[var(--ink-1)] flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-red-600 dark:text-red-400" />
          Forensic Physics &amp; Command Alerts ({alerts.length})
        </h2>

        <div className="flex items-center gap-2 text-[11px]">
          <div className="soc-pill flex rounded-full p-0.5 font-mono">
            {(["ALL", "critical", "warning"] as const).map((s) => (
              <button
                key={s}
                onClick={() => setSevFilter(s)}
                className={`px-2.5 py-0.5 rounded-full cursor-pointer ${
                  sevFilter === s
                    ? "bg-[var(--bg-pill-active)] text-[var(--ink-1)] font-semibold shadow-2xs"
                    : "text-[var(--ink-3)]"
                }`}
              >
                {s.toUpperCase()}
              </button>
            ))}
          </div>

          {allAlerts.length > 0 && (
            <button
              onClick={exportAlerts}
              className="soc-btn-outline flex items-center gap-1 px-3 py-1 rounded-full cursor-pointer"
            >
              <Download className="h-3 w-3" /> Export
            </button>
          )}
        </div>
      </div>

      {alerts.length === 0 ? (
        <div className="text-xs text-[var(--ink-3)] py-10 text-center">
          No matching physics or command anomalies detected. Inject an attack or click a circuit breaker to trigger a rogue trip.
        </div>
      ) : (
        <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
          {alerts.map((al, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-red-500/30 bg-red-500/[0.06] p-3 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full bg-red-600/15 text-red-700 dark:text-red-300 font-mono font-semibold">
                    {al.predicted_attack}
                  </span>
                  <span className="font-mono text-[var(--ink-3)]">
                    Tick #{al.tick} ({al.sim_hour.toFixed(2)}h)
                  </span>
                </div>
                <span className="font-mono text-[var(--ink-2)]">
                  χ²={al.chi2_stat.toFixed(1)} · score={al.physics_score.toFixed(2)} · conf=
                  {(al.confidence * 100).toFixed(0)}%
                </span>
              </div>
              <ul className="space-y-1 font-mono text-[11px] text-red-800 dark:text-red-200">
                {al.evidence.map((e, i) => (
                  <li key={i}>• {e}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
