import type { TwinState } from "../types";

interface GridHealthPanelProps {
  state: TwinState | null;
}

export function GridHealthPanel({ state }: GridHealthPanelProps) {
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
  const arcColor = score >= 85 ? "#10b981" : score >= 65 ? "#f59e0b" : "#ef4444";

  const radius = 76;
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
      {/* Top Card: Crisp Grid Integrity Score Gauge */}
      <div className="soc-card p-4">
        <div className="flex items-center justify-between mb-1">
          <h3 className="text-[13px] font-medium text-zinc-200">Grid Integrity Score</h3>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-[#181a20] border border-[#272932] text-zinc-400">
            LIVE
          </span>
        </div>

        <div className="flex flex-col items-center my-1">
          <svg viewBox="0 0 200 108" className="w-48 h-auto overflow-visible">
            <path
              d="M 24 92 A 76 76 0 0 1 176 92"
              fill="none"
              stroke="#1e2027"
              strokeWidth="9"
              strokeLinecap="round"
            />
            <path
              d="M 24 92 A 76 76 0 0 1 176 92"
              fill="none"
              stroke={arcColor}
              strokeWidth="9"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              className="transition-all duration-500"
            />
            <circle
              cx={dotX}
              cy={dotY}
              r="4.5"
              fill="#111215"
              stroke={arcColor}
              strokeWidth="2.2"
              className="transition-all duration-500"
            />

            <text
              x="100"
              y="74"
              textAnchor="middle"
              fill="#f4f4f5"
              fontSize="26"
              fontWeight="500"
              fontFamily="Plus Jakarta Sans, sans-serif"
            >
              {score}
              <tspan fontSize="12" fill="#71717a" dx="2">
                /100
              </tspan>
            </text>
            <text
              x="100"
              y="92"
              textAnchor="middle"
              fill={arcColor}
              fontSize="11"
              fontWeight="500"
            >
              {scoreLabel}
            </text>
          </svg>
        </div>

        <div className="divide-y divide-[#1d1f26] text-xs mt-1">
          <div className="py-2 flex items-center justify-between">
            <span className="text-zinc-400">Served Load</span>
            <span className="font-mono text-zinc-100">
              {kpis ? kpis.total_served_mw.toFixed(2) : "--"} MW
            </span>
          </div>
          <div className="py-2 flex items-center justify-between">
            <span className="text-zinc-400">Cumulative Shed</span>
            <span
              className={`font-mono ${
                (kpis?.cumulative_mwh_shed ?? 0) > 0.01 ? "text-red-400" : "text-zinc-100"
              }`}
            >
              {kpis ? kpis.cumulative_mwh_shed.toFixed(2) : "0.00"} MWh
            </span>
          </div>
          <div className="py-2 flex items-center justify-between">
            <span className="text-zinc-400">Rogue Trips Blocked</span>
            <span className="font-mono text-zinc-100">{kpis?.blocked_commands_total ?? 0}</span>
          </div>
          <div className="py-2 flex items-center justify-between">
            <span className="text-zinc-400">Physics Guard</span>
            <span
              className={`flex items-center gap-1.5 font-medium ${
                !armed ? "text-red-400" : det?.is_alert ? "text-amber-400" : "text-emerald-400"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  !armed ? "bg-red-500" : det?.is_alert ? "bg-amber-400" : "bg-emerald-500"
                }`}
              />
              {!armed ? "Bypassed" : det?.is_alert ? "Intercepting" : "Operational"}
            </span>
          </div>
        </div>
      </div>

      {/* Bottom Card: Physics Investigation & Clean Residual Attribution */}
      <div className="soc-card p-4">
        <div className="flex items-center justify-between mb-2.5">
          <h3 className="text-[13px] font-medium text-zinc-200">Physics Investigation</h3>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-[#181a20] border border-[#272932] text-zinc-400">
            WLS + IF
          </span>
        </div>

        <div
          className={`soc-card-inner p-3 text-[11px] leading-relaxed mb-4 ${
            det?.is_alert ? "border-red-500/35 text-red-200" : "text-zinc-300"
          }`}
        >
          <span className={det?.is_alert ? "text-red-400 font-medium" : "text-emerald-400 font-medium"}>
            {det?.is_alert ? "Residual Alert: " : "SE Summary: "}
          </span>
          {summaryText}
        </div>

        <div className="text-[11px] text-zinc-400 mb-2.5 font-medium">Residual Attribution</div>

        <div className="space-y-2.5 text-[11px]">
          {[
            {
              label: "WLS χ² Stat",
              value: det ? det.chi2_stat.toFixed(1) : "0.0",
              pct: chiPct,
              color: chiPct > 75 ? "bg-red-500" : "bg-emerald-500",
            },
            {
              label: "Max KCL ΔP",
              value: `${det ? det.max_kcl_mw.toFixed(3) : "0.000"} MW`,
              pct: kclPct,
              color: kclPct > 52 ? "bg-amber-500" : "bg-emerald-500",
            },
            {
              label: "Replay Match",
              value: `${repPct.toFixed(0)}%`,
              pct: repPct,
              color: repPct > 45 ? "bg-red-500" : "bg-blue-500",
            },
            {
              label: "IsolationForest",
              value: det ? det.ml_anomaly_score.toFixed(3) : "0.000",
              pct: mlNorm,
              color:
                (det?.ml_anomaly_score ?? -1) >= (det?.ml_threshold ?? 0.08)
                  ? "bg-amber-500"
                  : "bg-blue-500",
            },
          ].map((item) => (
            <div key={item.label}>
              <div className="flex items-center justify-between mb-1">
                <span className="text-zinc-400">{item.label}</span>
                <span className="font-mono text-zinc-200">{item.value}</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#1e2027] overflow-hidden">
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
