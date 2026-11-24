import { useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { TopologyData, TwinState } from "../types";

interface TelemetryChartsProps {
  state: TwinState | null;
  topology: TopologyData | null;
  isDark: boolean;
}

export function TelemetryCharts({ state, topology, isDark }: TelemetryChartsProps) {
  const [view, setView] = useState<"charts" | "matrix">("charts");
  const history = state?.history ?? [];
  const mlThreshold = state?.detection.ml_threshold ?? 0.08;
  const linesList = topology?.lines ?? [];

  const gridStroke = isDark ? "#1d1f26" : "#e5e7eb";
  const axisColor = isDark ? "#52525b" : "#9ca3af";
  const tooltipStyle = {
    backgroundColor: isDark ? "#111215" : "#ffffff",
    borderColor: isDark ? "#272932" : "#e5e7eb",
    color: isDark ? "#f4f4f5" : "#111827",
    borderRadius: "10px",
    fontSize: "11px",
  };
  const forest = isDark ? "#10b981" : "#15803d";

  return (
    <div className="soc-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-[15px] font-semibold text-[var(--ink-1)]">
            {view === "charts" ? "Live Telemetry & Residual Streams" : "Feeder Asset Risk Matrix"}
          </h3>
          <p className="text-[11px] text-[var(--ink-3)]">
            {view === "charts"
              ? "AC power-flow continuity, IsolationForest score, and replay similarity over rolling window"
              : "Per-line physics residual severity, true vs observed flow, and breaker interlock status"}
          </p>
        </div>

        <div className="soc-pill flex items-center rounded-full p-0.5 text-[11px] font-medium">
          <button
            onClick={() => setView("charts")}
            className={`px-3 py-1 rounded-full cursor-pointer transition ${
              view === "charts"
                ? "bg-[var(--bg-pill-active)] text-[var(--ink-1)] font-semibold shadow-2xs"
                : "text-[var(--ink-3)] hover:text-[var(--ink-1)]"
            }`}
          >
            Live Charts
          </button>
          <button
            onClick={() => setView("matrix")}
            className={`px-3 py-1 rounded-full cursor-pointer transition ${
              view === "matrix"
                ? "bg-[var(--bg-pill-active)] text-[var(--ink-1)] font-semibold shadow-2xs"
                : "text-[var(--ink-3)] hover:text-[var(--ink-1)]"
            }`}
          >
            Asset Risk Table
          </button>
        </div>
      </div>

      {view === "charts" ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="soc-card-inner p-3.5">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-semibold text-[var(--ink-1)]">
                Load Served, Solar PV &amp; Unsupplied (MW)
              </span>
              <span className="text-[11px] font-mono font-medium text-emerald-700 dark:text-emerald-400">
                PV +{state?.kpis.pv_gen_mw.toFixed(2) ?? "0.00"} MW
              </span>
            </div>
            <div className="flex items-center gap-3 text-[10px] text-[var(--ink-3)] mb-2">
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-emerald-700 dark:bg-emerald-500" />
                Served
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-amber-600" />
                Solar PV
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-red-600" />
                Unsupplied
              </span>
            </div>
            <div className="h-40">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={history}>
                  <defs>
                    <linearGradient id="servedGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={forest} stopOpacity={0.24} />
                      <stop offset="100%" stopColor={forest} stopOpacity={0.0} />
                    </linearGradient>
                    <linearGradient id="shedGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#dc2626" stopOpacity={0.28} />
                      <stop offset="100%" stopColor="#dc2626" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis dataKey="tick" stroke={axisColor} fontSize={10} tickLine={false} axisLine={false} />
                  <YAxis stroke={axisColor} fontSize={10} tickLine={false} axisLine={false} width={30} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Area
                    type="monotone"
                    dataKey="total_served_mw"
                    name="Served (MW)"
                    stroke={forest}
                    fill="url(#servedGrad)"
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="pv_gen_mw"
                    name="Solar PV (MW)"
                    stroke="#d97706"
                    fill="none"
                    strokeWidth={1.5}
                  />
                  <Area
                    type="monotone"
                    dataKey="unsupplied_mw"
                    name="Shed (MW)"
                    stroke="#dc2626"
                    fill="url(#shedGrad)"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="soc-card-inner p-3.5">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-semibold text-[var(--ink-1)]">
                ML IsolationForest &amp; Replay Signature
              </span>
              <span className="text-[11px] font-mono font-medium text-emerald-700 dark:text-emerald-400">
                ML={state?.detection.ml_anomaly_score.toFixed(3) ?? "0.000"} · Rep=
                {state?.detection.replay_score.toFixed(2) ?? "0.00"}
              </span>
            </div>
            <div className="flex items-center gap-3 text-[10px] text-[var(--ink-3)] mb-2">
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-blue-600" />
                ML Score
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-amber-600" />
                Replay
              </span>
              <span className="flex items-center gap-1">
                <span className="w-3 border-t border-dashed border-[var(--ink-3)]" />
                Thresholds
              </span>
            </div>
            <div className="h-40">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={history}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis dataKey="tick" stroke={axisColor} fontSize={10} tickLine={false} axisLine={false} />
                  <YAxis stroke={axisColor} fontSize={10} domain={[-0.25, 1.05]} tickLine={false} axisLine={false} width={34} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <ReferenceLine y={mlThreshold} stroke="#d97706" strokeDasharray="3 3" />
                  <ReferenceLine y={0.5} stroke="#2563eb" strokeDasharray="3 3" />
                  <Line
                    type="monotone"
                    dataKey="ml_anomaly_score"
                    name="IsolationForest"
                    stroke="#2563eb"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="replay_score"
                    name="Replay Score"
                    stroke="#d97706"
                    strokeWidth={2}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-[10px] uppercase tracking-wider text-[var(--ink-3)] border-b border-[var(--border-subtle)]">
              <tr>
                <th className="py-2 pr-3">Feeder / Breaker</th>
                <th className="py-2 px-2">RTU</th>
                <th className="py-2 px-2">True → HMI (MW)</th>
                <th className="py-2 px-2">Physics Risk Level</th>
                <th className="py-2 pl-2 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {linesList.map((lm) => {
                const ls = state?.lines[lm.line_id];
                if (!ls) return null;
                const z = state?.detection.line_max_z?.[lm.line_id] ?? 0;
                const bars = Math.min(8, Math.max(1, Math.round((z / 6.0) * 8)));
                const isBlocked = ls.blocked_recently;
                const isSpoofed =
                  ls.obs_closed !== ls.true_closed ||
                  Math.abs(ls.obs_p_from_mw - ls.true_p_from_mw) > 0.18;

                const statusLabel = isBlocked
                  ? "Blocked"
                  : isSpoofed
                  ? "Spoofed"
                  : !ls.true_closed
                  ? "Open"
                  : "Normal";
                const statusCls = isBlocked
                  ? "bg-red-500/12 text-red-700 dark:text-red-400 border-red-500/30"
                  : isSpoofed
                  ? "bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/30"
                  : !ls.true_closed
                  ? "bg-[var(--bg-inset)] text-[var(--ink-3)] border-[var(--border-subtle)]"
                  : "bg-emerald-700/10 dark:bg-emerald-500/12 text-emerald-800 dark:text-emerald-400 border-emerald-700/25";

                return (
                  <tr key={lm.line_id} className="hover:bg-[var(--bg-inset)]">
                    <td className="py-2 pr-3">
                      <div className="font-medium text-[var(--ink-1)]">{lm.label}</div>
                      <div className="text-[10px] font-mono text-[var(--ink-3)]">{lm.breaker_id}</div>
                    </td>
                    <td className="py-2 px-2 font-mono text-[var(--ink-2)]">{lm.rtu_id}</td>
                    <td className="py-2 px-2 font-mono text-[var(--ink-1)]">
                      {ls.true_p_from_mw.toFixed(2)} → {ls.obs_p_from_mw.toFixed(2)}
                    </td>
                    <td className="py-2 px-2">
                      <div className="flex items-center gap-1.5">
                        <div className="flex gap-0.5">
                          {Array.from({ length: 8 }).map((_, idx) => (
                            <span
                              key={idx}
                              className={`h-2.5 w-1.5 rounded-[2px] ${
                                idx < bars
                                  ? z >= 4.2 || isBlocked
                                    ? "bg-red-500"
                                    : z >= 2.6 || isSpoofed
                                    ? "bg-amber-500"
                                    : "bg-emerald-600 dark:bg-emerald-500"
                                  : isDark
                                  ? "bg-[#1e2027]"
                                  : "bg-[#e5e7eb]"
                              }`}
                            />
                          ))}
                        </div>
                        <span className="text-[10px] font-mono text-[var(--ink-3)]">
                          |z|={z.toFixed(1)}
                        </span>
                      </div>
                    </td>
                    <td className="py-2 pl-2 text-right">
                      <span
                        className={`inline-block text-[10px] font-medium px-2.5 py-0.5 rounded-full border ${statusCls}`}
                      >
                        {statusLabel}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
