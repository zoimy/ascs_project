import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { TwinState } from "../types";
import { humanizeEvidence } from "../utils/humanize";

interface GridHealthPanelProps {
  state: TwinState | null;
  isDark: boolean;
}

export function GridHealthPanel({ state, isDark }: GridHealthPanelProps) {
  const [showTech, setShowTech] = useState(false);

  const det = state?.detection;
  const kpis = state?.kpis;
  const armed = state?.defense_armed ?? true;
  const flisrEnabled = state?.flisr_enabled ?? true;
  const flisrOps = kpis?.flisr_restorations_total ?? 0;
  const flisrSaved = kpis?.flisr_mwh_saved ?? 0;

  const demand = Math.max(0.1, kpis?.total_demand_mw ?? 12);
  const shedRatio = (kpis?.unsupplied_mw ?? 0) / demand;
  const chiPenalty = Math.min(28, Math.max(0, ((det?.chi2_stat ?? 0) - 25) * 0.45));
  const alertPenalty = det?.is_alert ? (det.severity === "critical" ? 18 : 10) : 0;
  const bypassPenalty = !armed ? 8 : 0;
  const score = Math.round(
    Math.max(0, Math.min(100, 100 - shedRatio * 65 - chiPenalty - alertPenalty - bypassPenalty))
  );

  const hasOutage = (kpis?.unsupplied_mw ?? 0) > 0.05;
  const scoreLabel = hasOutage
    ? "Power Outage"
    : det?.is_alert
    ? "Attack Blocked"
    : !armed
    ? "Unprotected"
    : score >= 85
    ? "Healthy"
    : "Warning";

  const barColor =
    hasOutage || score < 60
      ? "bg-red-600"
      : det?.is_alert || !armed || score < 85
      ? "bg-amber-500"
      : isDark
      ? "bg-emerald-500"
      : "bg-emerald-600";

  const badgeCls =
    hasOutage || score < 60
      ? "bg-red-500/12 text-red-700 dark:text-red-300 border-red-500/30"
      : det?.is_alert || !armed || score < 85
      ? "bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/30"
      : "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border-emerald-500/25";

  const chiPct = Math.min(100, ((det?.chi2_stat ?? 0) / 80) * 100);
  const kclPct = Math.min(100, ((det?.max_kcl_mw ?? 0) / 0.5) * 100);
  const repPct = Math.min(100, (det?.replay_score ?? 0) * 100);
  const mlNorm = Math.min(
    100,
    Math.max(0, (((det?.ml_anomaly_score ?? -0.1) + 0.15) / ((det?.ml_threshold ?? 0.08) + 0.25)) * 100)
  );
  const latencyMs = det?.detection_latency_ms ?? 0;

  return (
    <div className="soc-card p-5 space-y-3.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-[15px] font-semibold text-[var(--ink-1)]">Grid Status</h3>
          <p className="text-[11px] text-[var(--ink-3)]">Live grid safety and power continuity</p>
        </div>
        <span className={`text-[10.5px] px-2 py-0.5 rounded-md border font-medium ${badgeCls}`}>
          {scoreLabel}
        </span>
      </div>

      {/* Compact Tabular Health Bar */}
      <div>
        <div className="flex items-baseline justify-between mb-1.5">
          <span className="text-3xl font-bold tracking-tight text-[var(--ink-1)] tabular-nums">
            {score}
            <span className="text-sm font-medium text-[var(--ink-3)] ml-0.5">%</span>
          </span>
          <span className="text-[11px] font-mono text-[var(--ink-3)]">
            {kpis ? `${kpis.total_served_mw.toFixed(1)} MW served` : "--"}
          </span>
        </div>
        <div className="h-2 w-full rounded-full bg-[var(--bg-pill)] overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${barColor}`}
            style={{ width: `${Math.max(3, score)}%` }}
          />
        </div>
      </div>

      {/* Plain-English Summary */}
      <div
        className={`p-3 rounded-lg border text-xs leading-relaxed ${
          det?.is_alert
            ? "border-amber-500/35 bg-amber-500/[0.08] text-amber-900 dark:text-amber-200"
            : "border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--ink-2)]"
        }`}
      >
        {det?.is_alert ? (
          <>
            <span className="font-semibold text-red-700 dark:text-red-400">Attack Detected: </span>
            {det.evidence[0]
              ? humanizeEvidence(det.evidence[0])
              : "Sensor readings do not match real electricity flow."}
          </>
        ) : (
          "All lines are operating normally and sensor numbers match electrical physics."
        )}
      </div>

      {/* 3 Clean Rows */}
      <div className="divide-y divide-[var(--border-subtle)] text-xs">
        <div className="py-2 flex items-center justify-between">
          <span className="text-[var(--ink-2)]">Protection Shield</span>
          <span
            className={`font-semibold ${
              armed ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400"
            }`}
          >
            {armed ? "Active" : "Turned Off"}
          </span>
        </div>
        <div className="py-2 flex items-center justify-between">
          <span className="text-[var(--ink-2)]">Auto-Backup (FLISR)</span>
          <span className="font-medium text-[var(--ink-1)] text-right">
            {flisrEnabled ? "Ready" : "Off"}
            {flisrOps > 0 && (
              <span className="block text-[10px] font-mono text-sky-700 dark:text-sky-400">
                {flisrOps} backup op · +{flisrSaved.toFixed(2)} MWh
              </span>
            )}
          </span>
        </div>
        <div className="py-2 flex items-center justify-between">
          <span className="text-[var(--ink-2)]">Check Speed</span>
          <span className="font-mono font-semibold text-[var(--ink-1)]">
            {latencyMs.toFixed(0)} ms
          </span>
        </div>
      </div>

      {/* Collapsible Technical Details */}
      <div className="pt-1 border-t border-[var(--border-subtle)]">
        <button
          onClick={() => setShowTech((v) => !v)}
          className="w-full flex items-center justify-between py-1 text-xs font-medium text-[var(--ink-2)] hover:text-[var(--ink-1)] cursor-pointer transition"
        >
          <span>Technical Details (Physics &amp; AI)</span>
          {showTech ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>

        {showTech && (
          <div className="pt-2.5 space-y-2.5 text-[11px]">
            {[
              {
                label: "Physics Fit (χ²)",
                hint: "Alert > 65",
                value: det ? det.chi2_stat.toFixed(1) : "0.0",
                pct: chiPct,
                color: chiPct > 75 ? "bg-red-600 dark:bg-red-500" : "bg-emerald-600",
              },
              {
                label: "Power Balance (KCL)",
                hint: "Alert > 0.26 MW",
                value: `${det ? det.max_kcl_mw.toFixed(3) : "0.000"} MW`,
                pct: kclPct,
                color: kclPct > 52 ? "bg-amber-500" : "bg-emerald-600",
              },
              {
                label: "Replay Match",
                hint: "Alert > 50%",
                value: `${repPct.toFixed(0)}%`,
                pct: repPct,
                color: repPct > 45 ? "bg-red-600 dark:bg-red-500" : "bg-emerald-600",
              },
              {
                label: "AI Anomaly Score",
                hint: "Clean baseline",
                value: det ? det.ml_anomaly_score.toFixed(3) : "0.000",
                pct: mlNorm,
                color:
                  (det?.ml_anomaly_score ?? -1) >= (det?.ml_threshold ?? 0.08)
                    ? "bg-amber-500"
                    : "bg-emerald-600",
              },
            ].map((item) => (
              <div key={item.label}>
                <div className="flex items-center justify-between mb-1 gap-2">
                  <div className="min-w-0">
                    <span className="text-[var(--ink-2)] font-medium">{item.label}</span>
                    <span className="ml-1.5 text-[9.5px] text-[var(--ink-3)]">{item.hint}</span>
                  </div>
                  <span className="font-mono font-medium text-[var(--ink-1)] shrink-0">
                    {item.value}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-[var(--bg-pill)] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${item.color}`}
                    style={{ width: `${Math.max(4, item.pct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
