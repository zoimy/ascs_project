import { useState } from "react";
import { Award, Dices, Download, Loader2, PlayCircle } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { BenchmarkReport } from "../types";

interface BenchmarkViewProps {
  report: BenchmarkReport | null;
  running: boolean;
  onRunBenchmark: (seed: number) => void;
}

export function BenchmarkView({ report, running, onRunBenchmark }: BenchmarkViewProps) {
  const [seed, setSeed] = useState<number>(2026);
  const s = report?.summary;

  const chartData = report
    ? Object.entries(report.per_attack_type).map(([atype, m]) => ({
        attack: atype.replace("_", " "),
        noDetector: m.mwh_shed_no_detector,
        withDetector: m.mwh_shed_with_detector,
      }))
    : [];

  const handleDownloadJson = () => {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `benchmark_report_seed_${report.master_seed}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const protectionPct = s?.load_protection_pct ?? 0;
  const arcLen = Math.PI * 64;
  const arcOffset = arcLen * (1 - protectionPct / 100);

  return (
    <div className="space-y-4">
      <div className="soc-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-medium text-zinc-100 flex items-center gap-2">
            <Award className="h-4 w-4 text-emerald-400" />
            Sealed Attack Benchmark &amp; Judging Scorecard
          </h2>
          <p className="text-xs text-zinc-400">
            Paired A/B evaluation across {s?.cyber_scenarios ?? 17} hidden attacks +{" "}
            {s?.benign_control_scenarios ?? 4} benign/overload controls. Detector trained solely on clean baseline.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="soc-pill flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs">
            <span className="text-zinc-400">Seed:</span>
            <input
              type="number"
              value={seed}
              onChange={(e) => setSeed(Number(e.target.value) || 2026)}
              className="w-16 bg-transparent font-mono text-zinc-100 focus:outline-none"
            />
            <button
              onClick={() => setSeed(Math.floor(1000 + Math.random() * 9000))}
              className="text-zinc-400 hover:text-blue-400 cursor-pointer"
              title="Randomize evaluation seed"
            >
              <Dices className="h-3.5 w-3.5" />
            </button>
          </div>

          {report && (
            <button
              onClick={handleDownloadJson}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg soc-pill text-zinc-200 hover:text-white text-xs font-medium cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" /> Export JSON
            </button>
          )}

          <button
            onClick={() => onRunBenchmark(seed)}
            disabled={running}
            className="flex items-center gap-2 px-4 py-2 rounded-lg soc-btn-primary text-xs font-medium cursor-pointer disabled:opacity-50"
          >
            {running ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Running Paired Episodes...
              </>
            ) : (
              <>
                <PlayCircle className="h-4 w-4" /> Run Sealed Evaluation
              </>
            )}
          </button>
        </div>
      </div>

      {!report || !s ? (
        <div className="soc-card p-10 text-center text-zinc-400 text-sm">
          Click "Run Sealed Evaluation" to execute the full paired A/B benchmark and compute TPR, FPR, F1, detection latency, and MWh saved.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="soc-card p-4">
              <div className="text-[11px] text-zinc-400">True Positive Rate</div>
              <div className="text-2xl font-medium font-mono text-emerald-400 mt-1.5">
                {(s.overall_tpr * 100).toFixed(1)}%
              </div>
              <div className="text-[11px] text-zinc-500 mt-1">{s.cyber_scenarios} hidden attacks</div>
            </div>

            <div className="soc-card p-4">
              <div className="text-[11px] text-zinc-400">False Positive Rate</div>
              <div className="text-2xl font-medium font-mono text-blue-400 mt-1.5">
                {(s.overall_fpr * 100).toFixed(2)}%
              </div>
              <div className="text-[11px] text-zinc-500 mt-1">
                Benign: {(s.benign_control_fpr * 100).toFixed(2)}%
              </div>
            </div>

            <div className="soc-card p-4">
              <div className="text-[11px] text-zinc-400">F1 / Classification</div>
              <div className="text-2xl font-medium font-mono text-zinc-100 mt-1.5">
                {((s.f1_score ?? 1) * 100).toFixed(1)}%
              </div>
              <div className="text-[11px] text-zinc-500 mt-1">
                Prec {((s.precision ?? 1) * 100).toFixed(0)}% · Cls{" "}
                {((s.classification_accuracy ?? 1) * 100).toFixed(0)}%
              </div>
            </div>

            <div className="soc-card p-4">
              <div className="text-[11px] text-zinc-400">Mean Latency</div>
              <div className="text-2xl font-medium font-mono text-amber-400 mt-1.5">
                {s.mean_detection_latency_ticks ?? "-"} ticks
              </div>
              <div className="text-[11px] text-zinc-500 mt-1">
                {s.mean_detection_latency_sim_min ?? "-"} sim-min (seed {report.master_seed})
              </div>
            </div>

            <div className="soc-card p-4">
              <div className="text-[11px] text-zinc-400">MWh Shed (No Det)</div>
              <div className="text-2xl font-medium font-mono text-red-400 mt-1.5">
                {s.mwh_shed_no_detector.toFixed(2)}
              </div>
              <div className="text-[11px] text-zinc-500 mt-1">Defense bypassed baseline</div>
            </div>

            <div className="soc-card p-4 flex items-center justify-between gap-2">
              <div>
                <div className="text-[11px] text-emerald-400">MWh Saved</div>
                <div className="text-2xl font-medium font-mono text-emerald-400 mt-1">
                  {s.mwh_saved.toFixed(1)}
                </div>
                <div className="text-[11px] text-zinc-400 mt-0.5">
                  Shed: {s.mwh_shed_with_detector.toFixed(2)} MWh
                </div>
              </div>
              <svg viewBox="0 0 160 95" className="w-20 h-auto shrink-0">
                <path
                  d="M 16 80 A 64 64 0 0 1 144 80"
                  fill="none"
                  stroke="#1e2027"
                  strokeWidth="9"
                  strokeLinecap="round"
                />
                <path
                  d="M 16 80 A 64 64 0 0 1 144 80"
                  fill="none"
                  stroke="#10b981"
                  strokeWidth="9"
                  strokeLinecap="round"
                  strokeDasharray={arcLen}
                  strokeDashoffset={arcOffset}
                />
                <text x="80" y="72" textAnchor="middle" fill="#f4f4f5" fontSize="18" fontWeight="600">
                  {protectionPct.toFixed(0)}%
                </text>
              </svg>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="soc-card p-4">
              <h3 className="text-[13px] font-medium text-zinc-200 mb-3">
                MWh Shed: Without Detector vs With Physics+ML Detector
              </h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1d1f26" vertical={false} />
                    <XAxis dataKey="attack" stroke="#71717a" fontSize={10} tickLine={false} axisLine={false} />
                    <YAxis stroke="#71717a" fontSize={10} tickLine={false} axisLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#111215",
                        borderColor: "#272932",
                        borderRadius: "8px",
                        fontSize: "12px",
                      }}
                    />
                    <Legend />
                    <Bar dataKey="noDetector" name="No Detector (MWh Shed)" fill="#ef4444" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="withDetector" name="With Detector (MWh Shed)" fill="#10b981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="soc-card p-4 overflow-x-auto">
              <h3 className="text-[13px] font-medium text-zinc-200 mb-3">
                Breakdown Per Hidden Attack Type
              </h3>
              <table className="w-full text-xs text-left">
                <thead className="text-[10px] uppercase tracking-wider text-zinc-500 border-b border-[#1d1f26]">
                  <tr>
                    <th className="py-2 pr-2">Attack Type</th>
                    <th className="py-2 px-2">TPR</th>
                    <th className="py-2 px-2">Pre-FPR</th>
                    <th className="py-2 px-2">Latency</th>
                    <th className="py-2 px-2">No Det</th>
                    <th className="py-2 pl-2">Saved</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1a1c22] font-mono">
                  {Object.entries(report.per_attack_type).map(([atype, m]) => (
                    <tr key={atype}>
                      <td className="py-2.5 pr-2 text-zinc-200 font-sans font-medium">{atype}</td>
                      <td className="py-2.5 px-2 text-emerald-400">
                        {(m.scenario_tpr * 100).toFixed(0)}%
                      </td>
                      <td className="py-2.5 px-2 text-blue-400">
                        {(m.pre_attack_fpr * 100).toFixed(2)}%
                      </td>
                      <td className="py-2.5 px-2 text-amber-400">
                        {m.mean_latency_ticks ?? "-"} t
                      </td>
                      <td className="py-2.5 px-2 text-red-400">
                        {m.mwh_shed_no_detector.toFixed(2)}
                      </td>
                      <td className="py-2.5 pl-2 text-emerald-400 font-semibold">
                        +{m.mwh_saved.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="soc-card p-4 overflow-x-auto">
            <h3 className="text-[13px] font-medium text-zinc-200 mb-3">
              All {report.scenarios.length} Sealed &amp; Control Scenario Runs
            </h3>
            <table className="w-full text-xs text-left">
              <thead className="text-[10px] uppercase tracking-wider text-zinc-500 border-b border-[#1d1f26]">
                <tr>
                  <th className="py-2">Scenario</th>
                  <th className="py-2">Type</th>
                  <th className="py-2">Outcome</th>
                  <th className="py-2">Latency</th>
                  <th className="py-2">FP Ticks</th>
                  <th className="py-2">MWh (No Det → Det)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1a1c22]">
                {report.scenarios.map((sc) => (
                  <tr key={sc.scenario_id} className="hover:bg-[#16181d]">
                    <td className="py-2 pr-3 text-zinc-200 font-medium">{sc.name}</td>
                    <td className="py-2 pr-3 font-mono text-zinc-400">{sc.attack_type}</td>
                    <td className="py-2 pr-3">
                      {sc.is_cyber_attack ? (
                        <span
                          className={`px-2 py-0.5 rounded-md border font-mono text-[10px] ${
                            sc.detected
                              ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                              : "bg-red-500/10 text-red-400 border-red-500/30"
                          }`}
                        >
                          {sc.detected ? "DETECTED" : "MISSED"}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-md border border-[#272932] font-mono text-[10px] bg-[#181a20] text-zinc-300">
                          BENIGN CONTROL
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3 font-mono text-zinc-300">
                      {sc.detection_latency_ticks !== null ? `${sc.detection_latency_ticks} t` : "-"}
                    </td>
                    <td className="py-2 pr-3 font-mono text-zinc-300">{sc.fp_ticks}</td>
                    <td className="py-2 font-mono text-zinc-300">
                      {sc.mwh_shed_no_detector.toFixed(2)} →{" "}
                      <span className="text-emerald-400">{sc.mwh_shed_with_detector.toFixed(2)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
