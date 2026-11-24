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
}

export function TelemetryCharts({ state, topology }: TelemetryChartsProps) {
  const [view, setView] = useState<"charts" | "matrix">("charts");
  const history = state?.history ?? [];
  const mlThreshold = state?.detection.ml_threshold ?? 0.08;
  const linesList = topology?.lines ?? [];

  return (
    <div className="soc-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-[14px] font-medium text-zinc-100">
            {view === "charts" ? "Live Telemetry & Residual Streams" : "Feeder Asset Risk Matrix"}
          </h3>
          <p className="text-[11px] text-zinc-500">
            {view === "charts"
              ? "AC power-flow continuity, IsolationForest score, and replay similarity over rolling window"
              : "Per-line physics residual severity, true vs observed flow, and breaker interlock status"}
          </p>
        </div>

        <div className="soc-pill flex items-center rounded-lg p-0.5 text-[11px] font-medium">
          <button
            onClick={() => setView("charts")}
            className={`px-2.5 py-1 rounded-md cursor-pointer transition ${
              view === "charts"
                ? "bg-[#22252e] text-zinc-100 font-semibold"
                : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            Live Charts
          </button>
          <button
            onClick={() => setView("matrix")}
            className={`px-2.5 py-1 rounded-md cursor-pointer transition ${
              view === "matrix"
                ? "bg-[#22252e] text-zinc-100 font-semibold"
                : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            Asset Risk Table
          </button>
        </div>
      </div>

      {view === "charts" ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="soc-card-inner p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-zinc-300">
                Load Served, Solar PV &amp; Unsupplied (MW)
              </span>
              <span className="text-[11px] font-mono text-emerald-400">
                PV +{state?.kpis.pv_gen_mw.toFixed(2) ?? "0.00"} MW
              </span>
            </div>
            <div className="h-40">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={history}>
                  <defs>
                    <linearGradient id="servedGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#10b981" stopOpacity={0.22} />
                      <stop offset="100%" stopColor="#10b981" stopOpacity={0.0} />
                    </linearGradient>
                    <linearGradient id="shedGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#ef4444" stopOpacity={0.3} />
                      <stop offset="100%" stopColor="#ef4444" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1d1f26" vertical={false} />
                  <XAxis dataKey="tick" stroke="#52525b" fontSize={10} tickLine={false} axisLine={false} />
                  <YAxis stroke="#52525b" fontSize={10} tickLine={false} axisLine={false} width={30} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#111215",
                      borderColor: "#272932",
                      borderRadius: "8px",
                      fontSize: "11px",
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="total_served_mw"
                    name="Served (MW)"
                    stroke="#10b981"
                    fill="url(#servedGrad)"
                    strokeWidth={1.8}
                  />
                  <Area
                    type="monotone"
                    dataKey="pv_gen_mw"
                    name="Solar PV (MW)"
                    stroke="#f59e0b"
                    fill="none"
                    strokeWidth={1.4}
                  />
                  <Area
                    type="monotone"
                    dataKey="unsupplied_mw"
                    name="Shed (MW)"
                    stroke="#ef4444"
                    fill="url(#shedGrad)"
                    strokeWidth={1.8}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="soc-card-inner p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-zinc-300">
                ML IsolationForest &amp; Replay Signature
              </span>
              <span className="text-[11px] font-mono text-blue-400">
                ML={state?.detection.ml_anomaly_score.toFixed(3) ?? "0.000"} · Rep=
                {state?.detection.replay_score.toFixed(2) ?? "0.00"}
              </span>
            </div>
            <div className="h-40">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={history}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1d1f26" vertical={false} />
                  <XAxis dataKey="tick" stroke="#52525b" fontSize={10} tickLine={false} axisLine={false} />
                  <YAxis stroke="#52525b" fontSize={10} domain={[-0.25, 1.05]} tickLine={false} axisLine={false} width={34} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#111215",
                      borderColor: "#272932",
                      borderRadius: "8px",
                      fontSize: "11px",
                    }}
                  />
                  <ReferenceLine y={mlThreshold} stroke="#f59e0b" strokeDasharray="3 3" />
                  <ReferenceLine y={0.5} stroke="#3b82f6" strokeDasharray="3 3" />
                  <Line
                    type="monotone"
                    dataKey="ml_anomaly_score"
                    name="IsolationForest"
                    stroke="#3b82f6"
                    strokeWidth={1.8}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="replay_score"
                    name="Replay Score"
                    stroke="#f59e0b"
                    strokeWidth={1.8}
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
            <thead className="text-[10px] uppercase tracking-wider text-zinc-500 border-b border-[#1d1f26]">
              <tr>
                <th className="py-2 pr-3">Feeder / Breaker</th>
                <th className="py-2 px-2">RTU</th>
                <th className="py-2 px-2">True → HMI (MW)</th>
                <th className="py-2 px-2">Physics Risk Level</th>
                <th className="py-2 pl-2 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1a1c22]">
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
                  ? "bg-red-500/10 text-red-400 border-red-500/30"
                  : isSpoofed
                  ? "bg-amber-500/10 text-amber-400 border-amber-500/30"
                  : !ls.true_closed
                  ? "bg-[#181a20] text-zinc-400 border-[#272932]"
                  : "bg-emerald-500/10 text-emerald-400 border-emerald-500/30";

                return (
                  <tr key={lm.line_id} className="hover:bg-[#16181d]">
                    <td className="py-2 pr-3">
                      <div className="font-medium text-zinc-200">{lm.label}</div>
                      <div className="text-[10px] font-mono text-zinc-500">{lm.breaker_id}</div>
                    </td>
                    <td className="py-2 px-2 font-mono text-zinc-400">{lm.rtu_id}</td>
                    <td className="py-2 px-2 font-mono text-zinc-300">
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
                                    ? "bg-amber-400"
                                    : "bg-emerald-500"
                                  : "bg-[#1e2027]"
                              }`}
                            />
                          ))}
                        </div>
                        <span className="text-[10px] font-mono text-zinc-500">
                          |z|={z.toFixed(1)}
                        </span>
                      </div>
                    </td>
                    <td className="py-2 pl-2 text-right">
                      <span
                        className={`inline-block text-[10px] font-medium px-2 py-0.5 rounded-md border ${statusCls}`}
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
