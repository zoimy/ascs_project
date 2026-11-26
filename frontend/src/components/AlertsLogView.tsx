import { useState } from "react";
import { CheckCircle2, Code2, Download, ShieldAlert } from "lucide-react";
import type { TwinState } from "../types";
import { ATTACK_META, formatSimHour, humanizeEvidence } from "../utils/humanize";

interface AlertsLogViewProps {
  state: TwinState | null;
}

export function AlertsLogView({ state }: AlertsLogViewProps) {
  const [sevFilter, setSevFilter] = useState<"ALL" | "critical" | "warning">("ALL");
  const [showTech, setShowTech] = useState(false);
  const allAlerts = state?.alerts ?? [];
  const alerts =
    sevFilter === "ALL" ? allAlerts : allAlerts.filter((a) => a.severity === sevFilter);

  const exportAlerts = () => {
    const blob = new Blob([JSON.stringify(allAlerts, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `gridshield_alerts_tick_${state?.tick ?? 0}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="soc-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div>
          <h2 className="text-[15px] font-semibold text-[var(--ink-1)] flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-red-600 dark:text-red-400" />
            Security Incidents ({alerts.length})
          </h2>
          <p className="text-[11px] text-[var(--ink-3)] mt-0.5">
            Plain-English summary of detected attacks and blocked commands
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <div className="soc-pill flex rounded-lg p-0.5 font-medium">
            {(
              [
                { id: "ALL", label: "All" },
                { id: "critical", label: "High" },
                { id: "warning", label: "Warning" },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                onClick={() => setSevFilter(s.id)}
                className={`px-2.5 py-1 rounded-md cursor-pointer transition ${
                  sevFilter === s.id
                    ? "bg-[var(--bg-pill-active)] text-[var(--ink-1)] font-semibold shadow-2xs"
                    : "text-[var(--ink-3)] hover:text-[var(--ink-1)]"
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <button
            onClick={() => setShowTech((v) => !v)}
            className={`soc-btn-outline flex items-center gap-1 px-2.5 py-1 rounded-lg cursor-pointer transition ${
              showTech ? "border-zinc-900 dark:border-zinc-200 font-semibold" : "text-[var(--ink-2)]"
            }`}
            title="Show raw physics chi-squared and detector strings"
          >
            <Code2 className="h-3 w-3" /> {showTech ? "Simple View" : "Tech Math"}
          </button>

          {allAlerts.length > 0 && (
            <button
              onClick={exportAlerts}
              className="soc-btn-outline flex items-center gap-1 px-2.5 py-1 rounded-lg cursor-pointer"
              title="Download alert log as JSON"
            >
              <Download className="h-3 w-3" /> Export
            </button>
          )}
        </div>
      </div>

      {alerts.length === 0 ? (
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] py-12 px-4 text-center space-y-1.5">
          <CheckCircle2 className="h-6 w-6 text-emerald-600 dark:text-emerald-400 mx-auto" />
          <div className="text-xs font-semibold text-[var(--ink-1)]">No security incidents recorded</div>
          <p className="text-[11px] text-[var(--ink-3)] max-w-sm mx-auto">
            All grid sensors match electrical physics. Run a test attack on the Live Power Grid tab to see incidents logged here.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
          {alerts.map((al, idx) => {
            const meta = ATTACK_META[al.predicted_attack] ?? {
              title: al.predicted_attack,
              summary: "Anomalous grid behavior detected.",
              tone: "danger" as const,
            };
            const isHigh = al.severity === "critical";
            const borderStripe = isHigh
              ? "border-l-[3px] border-l-red-600"
              : "border-l-[3px] border-l-amber-500";
            const reasons = Array.from(new Set(al.evidence.map((e) => humanizeEvidence(e))));

            return (
              <div
                key={idx}
                className={`rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5 text-xs ${borderStripe}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${
                        isHigh ? "bg-red-600" : "bg-amber-500"
                      }`}
                    />
                    <span className="font-semibold text-[var(--ink-1)] truncate">{meta.title}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] shrink-0">
                    <span className="px-2 py-0.5 rounded-md bg-[var(--bg-inset)] border border-[var(--border-subtle)] text-[var(--ink-2)] font-medium">
                      {(al.confidence * 100).toFixed(0)}% sure
                    </span>
                    <span className="font-mono text-[var(--ink-3)]">{formatSimHour(al.sim_hour)}</span>
                  </div>
                </div>

                <ul className="space-y-1 text-[11.5px] text-[var(--ink-2)] leading-relaxed pl-4">
                  {reasons.map((reason, i) => (
                    <li key={i} className="list-disc">
                      {reason}
                    </li>
                  ))}
                </ul>

                {showTech && (
                  <div className="mt-2.5 pt-2 border-t border-[var(--border-subtle)] font-mono text-[10.5px] text-[var(--ink-3)] space-y-1">
                    <div>
                      [{al.predicted_attack}] Tick #{al.tick} · χ²={al.chi2_stat.toFixed(1)} · score=
                      {al.physics_score.toFixed(2)}
                    </div>
                    {al.evidence.map((raw, i) => (
                      <div key={i} className="truncate" title={raw}>
                        • {raw}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
