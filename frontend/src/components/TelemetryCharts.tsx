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

type ChartTab = "power" | "signals" | "lines";

export function TelemetryCharts({ state, topology, isDark }: TelemetryChartsProps) {
  const [view, setView] = useState<ChartTab>("power");
  const history = state?.history ?? [];
  const mlThreshold = state?.detection.ml_threshold ?? 0.08;
  const linesList = topology?.lines ?? [];

  const gridStroke = isDark ? "#1d1f26" : "#e5e7eb";
  const axisColor = isDark ? "#52525b" : "#9ca3af";
  const tooltipStyle = {
    backgroundColor: isDark ? "#111318" : "#ffffff",
    borderColor: isDark ? "#262b36" : "#e2e5e9",
    color: isDark ? "#f4f4f5" : "#111827",
    borderRadius: "8px",
    fontSize: "11px",
  };
  const forest = isDark ? "#10b981" : "#15803d";

  return (
    <div className="soc-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-[15px] font-semibold text-[var(--ink-1)]">
            {view === "power"
              ? "City Power & Solar History"
              : view === "signals"
              ? "Security Anomaly Signals"
              : "All Power Lines"}
          </h3>
          <p className="text-[11px] text-[var(--ink-3)]">
            {view === "power"
              ? "Live city electricity demand, solar generation, and any power lost during outages"
              : view === "signals"
              ? "Spikes above the dashed line indicate a cyber attack or frozen screen"
              : "Real electricity flow vs what appears on the operator screen"}
          </p>
        </div>

        <div className="soc-pill flex items-center rounded-lg p-0.5 text-[11px] font-medium">
          {(
            [
              { id: "power", label: "City Power" },
              { id: "signals", label: "Security Signals" },
              { id: "lines", label: "All Lines" },
            ] as { id: ChartTab; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setView(t.id)}
              className={`px-3 py-1 rounded-md cursor-pointer transition ${
                view === t.id
                  ? "bg-[var(--bg-pill-active)] text-[var(--ink-1)] font-semibold shadow-2xs"
                  : "text-[var(--ink-3)] hover:text-[var(--ink-1)]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {view === "power" && (
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-[11px]">
            <div className="flex items-center gap-4 text-[var(--ink-3)]">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-700 dark:bg-emerald-500" />
                Power Delivered (MW)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-600" />
                Solar Energy (MW)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-red-600" />
                Blackout Loss (MW)
              </span>
            </div>
            <span className="font-mono font-medium text-emerald-700 dark:text-emerald-400">
              Solar +{state?.kpis.pv_gen_mw.toFixed(2) ?? "0.00"} MW
            </span>
          </div>
          <div className="h-52">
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
                <YAxis stroke={axisColor} fontSize={10} tickLine={false} axisLine={false} width={32} />
                <Tooltip contentStyle={tooltipStyle} />
                <Area
                  type="monotone"
                  dataKey="total_served_mw"
                  name="Delivered (MW)"
                  stroke={forest}
                  fill="url(#servedGrad)"
                  strokeWidth={2}
                />
                <Area
                  type="monotone"
                  dataKey="pv_gen_mw"
                  name="Solar (MW)"
                  stroke="#d97706"
                  fill="none"
                  strokeWidth={1.75}
                />
                <Area
                  type="monotone"
                  dataKey="unsupplied_mw"
                  name="Blackout Loss (MW)"
                  stroke="#dc2626"
                  fill="url(#shedGrad)"
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {view === "signals" && (
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-[11px]">
            <div className="flex items-center gap-4 text-[var(--ink-3)]">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-blue-600" />
                AI Anomaly Score
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-600" />
                Screen Freeze (Replay)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 border-t border-dashed border-[var(--ink-3)]" />
                Alert Thresholds
              </span>
            </div>
            <span className="font-mono font-medium text-[var(--ink-2)]">
              AI={state?.detection.ml_anomaly_score.toFixed(2) ?? "0.00"} · Replay=
              {((state?.detection.replay_score ?? 0) * 100).toFixed(0)}%
            </span>
          </div>
          <div className="h-52">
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
                  name="AI Anomaly Score"
                  stroke="#2563eb"
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="replay_score"
                  name="Screen Freeze Score"
                  stroke="#d97706"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {view === "lines" && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-[10px] uppercase tracking-wider text-[var(--ink-3)] border-b border-[var(--border-subtle)]">
              <tr>
                <th className="py-2 pr-3">Power Line</th>
                <th className="py-2 px-2">Real → Screen (MW)</th>
                <th className="py-2 px-2">Risk Level</th>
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
                  ? "Fake Data"
                  : !ls.true_closed
                  ? "Off"
                  : "OK";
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
                      <div className="text-[10px] font-mono text-[var(--ink-3)]">
                        {lm.breaker_id.replace("CB_", "Switch ")}
                      </div>
                    </td>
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
                      </div>
                    </td>
                    <td className="py-2 pl-2 text-right">
                      <span
                        className={`inline-block text-[10px] font-medium px-2.5 py-0.5 rounded-md border ${statusCls}`}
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
