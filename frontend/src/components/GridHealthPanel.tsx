import type { TwinState } from "../types";

interface GridHealthPanelProps {
  state: TwinState | null;
  isDark: boolean;
}

export function GridHealthPanel({ state, isDark }: GridHealthPanelProps) {
  const det = state?.detection;
  const kpis = state?.kpis;
  const armed = state?.defense_armed ?? true;

  const demand = Math.max(0.1, kpis?.total_demand_mw ?? 12);
  const shedRatio = (kpis?.unsupplied_mw ?? 0) / demand;
  const chiPenalty = Math.min(28, Math.max(0, ((det?.chi2_stat ?? 0) - 25) * 0.45));
  const alertPenalty = det?.is_alert ? (det.severity === "critical" ? 18 : 10) : 0;
  const bypassPenalty = !armed ? 8 : 0;
  const score = Math.round(
    Math.max(0, Math.min(100, 100 - shedRatio * 65 - chiPenalty - alertPenalty - bypassPenalty))
  );

  const scoreLabel =
    score >= 90 ? "Optimal" : score >= 70 ? "Guarded" : score >= 45 ? "Degraded" : "Critical";
  const arcColor =
    score >= 85
      ? isDark
        ? "#10b981"
        : "#15803d"
      : score >= 65
      ? "#d97706"
      : "#dc2626";

  const radius = 74;
  const circumference = Math.PI * radius;
  const dashOffset = circumference * (1 - score / 100);
  const angleRad = Math.PI * (1 - score / 100);
  const dotX = 100 + radius * Math.cos(angleRad);
  const dotY = 92 - radius * Math.sin(angleRad);

  const chiPct = Math.min(100, ((det?.chi2_stat ?? 0) / 80) * 100);
  const kclPct = Math.min(100, ((det?.max_kcl_mw ?? 0) / 0.5) * 100);
  const repPct = Math.min(100, (det?.replay_score ?? 0) * 100);
  const mlNorm = Math.min(
    100,
    Math.max(0, (((det?.ml_anomaly_score ?? -0.1) + 0.15) / ((det?.ml_threshold ?? 0.08) + 0.25)) * 100)
  );

  const summaryText = det?.is_alert
    ? det.evidence[0] ?? "Physical state-estimation residual exceeded baseline."
    : "All Kirchhoff node balances, Ohm's-law drops, S=√3VI equations, and RTU noise floors are verified nominal.";

  return (
    <div className="space-y-4">
      {/* Top Card: Donezo-inspired Semicircular Grid Integrity Gauge */}
      <div className="soc-card p-5">
        <div className="flex items-center justify-between mb-1">
          <h3 className="text-[14px] font-semibold text-[var(--ink-1)]">Grid Integrity</h3>
          <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-emerald-700/10 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 font-medium">
            LIVE
          </span>
        </div>

        <div className="flex flex-col items-center my-2">
          <svg viewBox="0 0 200 108" className="w-52 h-auto overflow-visible">
            <defs>
              <pattern id="gaugeHatch" width="6" height="6" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
                <line x1="0" y1="0" x2="0" y2="6" stroke={isDark ? "#272932" : "#d1d5db"} strokeWidth="2.5" />
              </pattern>
            </defs>
            {/* Hatched Pending Track (echoing Donezo Project Progress) */}
            <path
              d="M 26 92 A 74 74 0 0 1 174 92"
              fill="none"
              stroke="url(#gaugeHatch)"
              strokeWidth="14"
              strokeLinecap="round"
            />
            <path
              d="M 26 92 A 74 74 0 0 1 174 92"
              fill="none"
              stroke={arcColor}
              strokeWidth="14"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              className="transition-all duration-500"
            />
            <circle
              cx={dotX}
              cy={dotY}
              r="5"
              fill={isDark ? "#111215" : "#ffffff"}
              stroke={arcColor}
              strokeWidth="2.5"
              className="transition-all duration-500"
            />

            <text
              x="100"
              y="74"
              textAnchor="middle"
              fill={isDark ? "#f4f4f5" : "#111827"}
              fontSize="28"
              fontWeight="700"
              fontFamily="Plus Jakarta Sans, sans-serif"
            >
              {score}
              <tspan fontSize="12" fill={isDark ? "#71717a" : "#6b7280"} fontWeight="500" dx="2">
                %
              </tspan>
            </text>
            <text
              x="100"
              y="93"
              textAnchor="middle"
              fill={arcColor}
              fontSize="11.5"
              fontWeight="600"
            >
              {scoreLabel}
            </text>
          </svg>
        </div>

        <div className="divide-y divide-[var(--border-subtle)] text-xs mt-1">
          <div className="py-2 flex items-center justify-between">
            <span className="text-[var(--ink-2)]">Served Load</span>
            <span className="font-mono font-medium text-[var(--ink-1)]">
              {kpis ? kpis.total_served_mw.toFixed(2) : "--"} MW
            </span>
          </div>
          <div className="py-2 flex items-center justify-between">
            <span className="text-[var(--ink-2)]">Cumulative Shed</span>
            <span
              className={`font-mono font-medium ${
                (kpis?.cumulative_mwh_shed ?? 0) > 0.01
                  ? "text-red-600 dark:text-red-400"
                  : "text-[var(--ink-1)]"
              }`}
            >
              {kpis ? kpis.cumulative_mwh_shed.toFixed(2) : "0.00"} MWh
            </span>
          </div>
          <div className="py-2 flex items-center justify-between">
            <span className="text-[var(--ink-2)]">Rogue Trips Blocked</span>
            <span className="font-mono font-medium text-[var(--ink-1)]">
              {kpis?.blocked_commands_total ?? 0}
            </span>
          </div>
          <div className="py-2 flex items-center justify-between">
            <span className="text-[var(--ink-2)]">Physics Guard</span>
            <span
              className={`flex items-center gap-1.5 font-semibold ${
                !armed
                  ? "text-red-600 dark:text-red-400"
                  : det?.is_alert
                  ? "text-amber-600 dark:text-amber-400"
                  : "text-emerald-700 dark:text-emerald-400"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  !armed
                    ? "bg-red-500"
                    : det?.is_alert
                    ? "bg-amber-500"
                    : "bg-emerald-600 dark:bg-emerald-500"
                }`}
              />
              {!armed ? "Bypassed" : det?.is_alert ? "Intercepting" : "Operational"}
            </span>
          </div>
        </div>
      </div>

      {/* Bottom Card: Physics Investigation */}
      <div className="soc-card p-5">
        <div className="flex items-center justify-between mb-2.5">
          <h3 className="text-[14px] font-semibold text-[var(--ink-1)]">Physics Investigation</h3>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full soc-pill text-[var(--ink-2)]">
            WLS + IF
          </span>
        </div>

        <div
          className={`soc-card-inner p-3 text-[11px] leading-relaxed mb-4 ${
            det?.is_alert
              ? "border-red-500/35 bg-red-500/[0.06] text-red-800 dark:text-red-200"
              : "text-[var(--ink-2)]"
          }`}
        >
          <span
            className={
              det?.is_alert
                ? "text-red-600 dark:text-red-400 font-semibold"
                : "text-emerald-700 dark:text-emerald-400 font-semibold"
            }
          >
            {det?.is_alert ? "Residual Alert: " : "SE Summary: "}
          </span>
          {summaryText}
        </div>

        <div className="text-[11px] text-[var(--ink-2)] mb-2.5 font-semibold">
          Residual Attribution
        </div>

        <div className="space-y-2.5 text-[11px]">
          {[
            {
              label: "Physics Fit (WLS χ²)",
              hint: "Alert > 65",
              tooltip: "Weighted least-squares check across all voltages, currents, and power flows",
              value: det ? det.chi2_stat.toFixed(1) : "0.0",
              pct: chiPct,
              color: chiPct > 75 ? "bg-red-600 dark:bg-red-500" : "bg-emerald-700 dark:bg-emerald-500",
            },
            {
              label: "Node Balance (KCL ΔP)",
              hint: "Alert > 0.26 MW",
              tooltip: "Kirchhoff power-in vs power-out mismatch at substations",
              value: `${det ? det.max_kcl_mw.toFixed(3) : "0.000"} MW`,
              pct: kclPct,
              color: kclPct > 52 ? "bg-amber-500" : "bg-emerald-700 dark:bg-emerald-500",
            },
            {
              label: "Replay Match",
              hint: "Alert > 50%",
              tooltip: "Detects frozen or replayed telemetry streams with unnatural noise floor",
              value: `${repPct.toFixed(0)}%`,
              pct: repPct,
              color: repPct > 45 ? "bg-red-600 dark:bg-red-500" : "bg-emerald-600",
            },
            {
              label: "ML Anomaly (IF)",
              hint: "Clean baseline",
              tooltip: "IsolationForest score trained only on clean normal grid operation",
              value: det ? det.ml_anomaly_score.toFixed(3) : "0.000",
              pct: mlNorm,
              color:
                (det?.ml_anomaly_score ?? -1) >= (det?.ml_threshold ?? 0.08)
                  ? "bg-amber-500"
                  : "bg-emerald-600",
            },
          ].map((item) => (
            <div key={item.label} title={item.tooltip}>
              <div className="flex items-center justify-between mb-1 gap-2">
                <div className="min-w-0">
                  <span className="text-[var(--ink-2)] font-medium">{item.label}</span>
                  <span className="ml-1.5 text-[9.5px] text-[var(--ink-3)]">{item.hint}</span>
                </div>
                <span className="font-mono font-medium text-[var(--ink-1)] shrink-0">{item.value}</span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#e5e7eb] dark:bg-[#1e2027] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${item.color}`}
                  style={{ width: `${Math.max(4, item.pct)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
