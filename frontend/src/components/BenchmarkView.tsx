import { useState } from "react";
import { Award, Dices, Download, FlaskConical, Loader2, PlayCircle } from "lucide-react";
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
import type { AblationReport, BenchmarkReport } from "../types";
import { AbSplitView } from "./AbSplitView";

interface BenchmarkViewProps {
  report: BenchmarkReport | null;
  running: boolean;
  isDark: boolean;
  onRunBenchmark: (seed: number) => void;
}

const MODE_LABELS: Record<string, string> = {
  physics_only: "Physics Only (WLS + KCL)",
  ml_only: "ML Only (IsolationForest)",
  hybrid: "Hybrid (Physics + ML)",
};

export function BenchmarkView({ report, running, isDark, onRunBenchmark }: BenchmarkViewProps) {
  const [seed, setSeed] = useState<number>(2026);
  const [ablation, setAblation] = useState<AblationReport | null>(null);
  const [ablationRunning, setAblationRunning] = useState(false);
  const [ablationError, setAblationError] = useState<string | null>(null);
  const s = report?.summary;

  const handleRunAblation = async () => {
    setAblationRunning(true);
    setAblationError(null);
    try {
      const res = await fetch("/api/benchmark/ablation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seed }),
      });
      if (res.ok) {
        setAblation(await res.json());
      } else if (res.status === 409) {
        setAblationError("Another test run is in progress. Try again when it finishes.");
      } else {
        setAblationError(`Comparison failed (HTTP ${res.status}).`);
      }
    } catch {
      setAblationError("Backend unreachable.");
    } finally {
      setAblationRunning(false);
    }
  };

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

  const handleDownloadCsv = () => {
    if (!report) return;
    const header = [
      "scenario_id",
      "name",
      "attack_type",
      "is_cyber_attack",
      "detected",
      "detection_latency_ticks",
      "tp_ticks",
      "fp_ticks",
      "fn_ticks",
      "tn_ticks",
      "mwh_shed_no_detector",
      "mwh_shed_with_detector",
      "mwh_saved",
      "blocked_commands",
    ];
    const rows = report.scenarios.map((sc) =>
      [
        sc.scenario_id,
        `"${sc.name.replace(/"/g, '""')}"`,
        sc.attack_type,
        sc.is_cyber_attack,
        sc.detected,
        sc.detection_latency_ticks ?? "",
        sc.tp_ticks,
        sc.fp_ticks,
        sc.fn_ticks ?? 0,
        sc.tn_ticks ?? 0,
        sc.mwh_shed_no_detector,
        sc.mwh_shed_with_detector,
        sc.mwh_saved,
        sc.blocked_commands,
      ].join(",")
    );
    const csv = [header.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `benchmark_report_seed_${report.master_seed}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const confusionByAttack = report
    ? Object.keys(report.per_attack_type).map((atype) => {
        const subset = report.scenarios.filter((sc) => sc.attack_type === atype);
        const tp = subset.reduce((acc, sc) => acc + sc.tp_ticks, 0);
        const fp = subset.reduce((acc, sc) => acc + sc.fp_ticks, 0);
        const fn = subset.reduce((acc, sc) => acc + (sc.fn_ticks ?? 0), 0);
        const tn = subset.reduce((acc, sc) => acc + (sc.tn_ticks ?? 0), 0);
        const m = report.per_attack_type[atype];
        return {
          attackType: atype,
          tp,
          fp,
          fn,
          tn,
          meanLat: m.mean_latency_ticks,
          maxLat: m.max_latency_ticks,
        };
      })
    : [];

  const protectionPct = s?.load_protection_pct ?? 0;
  const arcLen = Math.PI * 64;
  const arcOffset = arcLen * (1 - protectionPct / 100);

  const forest = isDark ? "#10b981" : "#15803d";

  return (
    <div className="space-y-4">
      <div className="soc-card p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold text-[var(--ink-1)] flex items-center gap-2">
            <Award className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
            Before vs. After Proof &amp; Full Test Results
          </h2>
          <p className="text-xs text-[var(--ink-3)]">
            Tests {s?.cyber_scenarios ?? 25} hidden cyber attacks +{" "}
            {s?.benign_control_scenarios ?? 7} normal-day controls (incl. a real overload trip) to prove zero false alarms.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="soc-pill flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs">
            <span className="text-[var(--ink-3)]">Seed:</span>
            <input
              type="number"
              value={seed}
              onChange={(e) => setSeed(Number(e.target.value) || 2026)}
              className="w-16 bg-transparent font-mono text-[var(--ink-1)] focus:outline-none"
            />
            <button
              onClick={() => setSeed(Math.floor(1000 + Math.random() * 9000))}
              className="text-[var(--ink-3)] hover:text-emerald-700 dark:hover:text-emerald-400 cursor-pointer"
              title="Randomize evaluation seed"
            >
              <Dices className="h-3.5 w-3.5" />
            </button>
          </div>

          {report && (
            <>
              <button
                onClick={handleDownloadJson}
                className="soc-btn-outline flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" /> Export JSON
              </button>
              <button
                onClick={handleDownloadCsv}
                className="soc-btn-outline flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" /> Export CSV
              </button>
            </>
          )}

          <button
            onClick={handleRunAblation}
            disabled={ablationRunning}
            className="soc-btn-outline flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
          >
            {ablationRunning ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Comparing...
              </>
            ) : (
              <>
                <FlaskConical className="h-3.5 w-3.5" /> Compare Physics vs AI
              </>
            )}
          </button>

          <button
            onClick={() => onRunBenchmark(seed)}
            disabled={running}
            className="soc-btn-forest flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
          >
            {running ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Running Tests...
              </>
            ) : (
              <>
                <PlayCircle className="h-4 w-4" /> Run Full Test Suite
              </>
            )}
          </button>
        </div>
        {ablationError && (
          <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">{ablationError}</p>
        )}
      </div>

      <AbSplitView />

      {ablation && (
        <div className="soc-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[14px] font-semibold text-[var(--ink-1)]">
                Ablation Study: Physics-Only vs. ML-Only vs. Hybrid Defense (Seed {ablation.master_seed})
              </h3>
              <p className="text-xs text-[var(--ink-3)]">
                Quantifies why combining AC physics invariants with clean-trained IsolationForest outperforms either detector alone.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-[10px] uppercase tracking-wider text-[var(--ink-3)] border-b border-[var(--border-subtle)]">
                  <tr>
                    <th className="py-2 pr-2">Detector Mode</th>
                    <th className="py-2 px-2">Scenario TPR</th>
                    <th className="py-2 px-2">Tick TPR</th>
                    <th className="py-2 px-2">FPR</th>
                    <th className="py-2 pl-2">Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] font-mono">
                  {Object.entries(ablation.modes).map(([mode, m]) => {
                    const isHybrid = mode === "hybrid";
                    return (
                      <tr key={mode} className={isHybrid ? "bg-emerald-700/[0.06]" : ""}>
                        <td className="py-2.5 pr-2 font-sans font-semibold text-[var(--ink-1)]">
                          {MODE_LABELS[mode] ?? mode}
                        </td>
                        <td className="py-2.5 px-2 text-emerald-700 dark:text-emerald-400 font-semibold">
                          {(m.scenario_tpr * 100).toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-2 text-[var(--ink-1)]">
                          {(m.tick_tpr * 100).toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-2 text-blue-700 dark:text-blue-400">
                          {(m.fpr * 100).toFixed(2)}%
                        </td>
                        <td className="py-2.5 pl-2 text-amber-600 dark:text-amber-400">
                          {m.mean_latency_ticks !== null ? `${m.mean_latency_ticks} t` : "-"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-[10px] uppercase tracking-wider text-[var(--ink-3)] border-b border-[var(--border-subtle)]">
                  <tr>
                    <th className="py-2 pr-2">ROC z-Threshold</th>
                    <th className="py-2 px-2">Tick TPR</th>
                    <th className="py-2 pl-2">False Positive Rate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] font-mono">
                  {ablation.roc_sweep.map((pt) => {
                    const isDefault = Math.abs(pt.z_threshold - 4.6) < 0.05;
                    return (
                      <tr key={pt.z_threshold} className={isDefault ? "bg-emerald-700/[0.06]" : ""}>
                        <td className="py-2 pr-2 text-[var(--ink-1)] font-semibold">
                          z ≥ {pt.z_threshold.toFixed(1)}{" "}
                          {isDefault && (
                            <span className="ml-1.5 text-[10px] font-sans text-emerald-700 dark:text-emerald-400">
                              (Operating Point)
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-2 text-emerald-700 dark:text-emerald-400 font-semibold">
                          {(pt.tick_tpr * 100).toFixed(1)}%
                        </td>
                        <td className="py-2 pl-2 text-blue-700 dark:text-blue-400">
                          {(pt.fpr * 100).toFixed(2)}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {!report || !s ? (
        <div className="soc-card p-10 text-center text-[var(--ink-3)] text-sm">
          Click "Run Full Test Suite" to execute the full paired A/B benchmark and compute TPR, FPR, F1, detection latency, and MWh saved. It takes about 8–10 minutes.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="soc-card p-4">
              <div className="text-[11px] text-[var(--ink-3)] font-medium">Attacks Caught</div>
              <div className="text-2xl font-bold font-mono text-emerald-700 dark:text-emerald-400 mt-1.5">
                {(s.overall_tpr * 100).toFixed(1)}%
              </div>
              <div className="text-[11px] text-[var(--ink-3)] mt-1">{s.cyber_scenarios} attack tests</div>
            </div>

            <div className="soc-card p-4">
              <div className="text-[11px] text-[var(--ink-3)] font-medium">False Alarms</div>
              <div className="text-2xl font-bold font-mono text-blue-700 dark:text-blue-400 mt-1.5">
                {(s.overall_fpr * 100).toFixed(2)}%
              </div>
              <div className="text-[11px] text-[var(--ink-3)] mt-1">
                Safe tests: {(s.benign_control_fpr * 100).toFixed(2)}%
              </div>
            </div>

            <div className="soc-card p-4">
              <div className="text-[11px] text-[var(--ink-3)] font-medium">Overall Accuracy</div>
              <div className="text-2xl font-bold font-mono text-[var(--ink-1)] mt-1.5">
                {((s.f1_score ?? 1) * 100).toFixed(1)}%
              </div>
              <div className="text-[11px] text-[var(--ink-3)] mt-1">
                Prec {((s.precision ?? 1) * 100).toFixed(0)}% · Cls{" "}
                {((s.classification_accuracy ?? 1) * 100).toFixed(0)}%
              </div>
            </div>

            <div className="soc-card p-4">
              <div className="text-[11px] text-[var(--ink-3)] font-medium">Reaction Speed</div>
              <div className="text-2xl font-bold font-mono text-amber-600 dark:text-amber-400 mt-1.5">
                {s.mean_detection_latency_ticks ?? "-"} ticks
              </div>
              <div className="text-[11px] text-[var(--ink-3)] mt-1">
                {s.mean_detection_latency_sim_min ?? "-"} sim-min (seed {report.master_seed})
              </div>
            </div>

            <div className="soc-card p-4">
              <div className="text-[11px] text-[var(--ink-3)] font-medium">Lost (Unprotected)</div>
              <div className="text-2xl font-bold font-mono text-red-600 dark:text-red-400 mt-1.5">
                {s.mwh_shed_no_detector.toFixed(2)}
              </div>
              <div className="text-[11px] text-[var(--ink-3)] mt-1">MWh lost without protection</div>
            </div>

            {/* Donezo Forest Hero Card for Energy Saved */}
            <div className="soc-card-forest p-4 flex items-center justify-between gap-2">
              <div>
                <div className="text-[11px] text-emerald-100/90 font-medium">Energy Saved</div>
                <div className="text-2xl font-bold font-mono text-white mt-1">
                  {s.mwh_saved.toFixed(1)}
                </div>
                <div className="text-[11px] text-emerald-100/80 mt-0.5">
                  Lost: {s.mwh_shed_with_detector.toFixed(2)} MWh
                </div>
              </div>
              <svg viewBox="0 0 160 95" className="w-20 h-auto shrink-0">
                <path
                  d="M 16 80 A 64 64 0 0 1 144 80"
                  fill="none"
                  stroke="rgba(255,255,255,0.22)"
                  strokeWidth="9"
                  strokeLinecap="round"
                />
                <path
                  d="M 16 80 A 64 64 0 0 1 144 80"
                  fill="none"
                  stroke="#86efac"
                  strokeWidth="9"
                  strokeLinecap="round"
                  strokeDasharray={arcLen}
                  strokeDashoffset={arcOffset}
                />
                <text x="80" y="72" textAnchor="middle" fill="#ffffff" fontSize="18" fontWeight="700">
                  {protectionPct.toFixed(0)}%
                </text>
              </svg>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="soc-card p-5">
              <h3 className="text-[14px] font-semibold text-[var(--ink-1)] mb-3">
                MWh Shed: Without Detector vs With Physics+ML Detector
              </h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke={isDark ? "#1d1f26" : "#e5e7eb"} vertical={false} />
                    <XAxis dataKey="attack" stroke={isDark ? "#71717a" : "#6b7280"} fontSize={10} tickLine={false} axisLine={false} />
                    <YAxis stroke={isDark ? "#71717a" : "#6b7280"} fontSize={10} tickLine={false} axisLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: isDark ? "#111215" : "#ffffff",
                        borderColor: isDark ? "#272932" : "#e5e7eb",
                        color: isDark ? "#f4f4f5" : "#111827",
                        borderRadius: "10px",
                        fontSize: "12px",
                      }}
                    />
                    <Legend />
                    <Bar dataKey="noDetector" name="No Detector (MWh Shed)" fill="#dc2626" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="withDetector" name="With Detector (MWh Shed)" fill={forest} radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="soc-card p-5 overflow-x-auto">
              <h3 className="text-[14px] font-semibold text-[var(--ink-1)] mb-3">
                Breakdown Per Hidden Attack Type
              </h3>
              <table className="w-full text-xs text-left">
                <thead className="text-[10px] uppercase tracking-wider text-[var(--ink-3)] border-b border-[var(--border-subtle)]">
                  <tr>
                    <th className="py-2 pr-2">Attack Type</th>
                    <th className="py-2 px-2">TPR</th>
                    <th className="py-2 px-2">Pre-FPR</th>
                    <th className="py-2 px-2">Latency</th>
                    <th className="py-2 px-2">No Det</th>
                    <th className="py-2 pl-2">Saved</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] font-mono">
                  {Object.entries(report.per_attack_type).map(([atype, m]) => (
                    <tr key={atype}>
                      <td className="py-2.5 pr-2 text-[var(--ink-1)] font-sans font-medium">{atype}</td>
                      <td className="py-2.5 px-2 text-emerald-700 dark:text-emerald-400 font-semibold">
                        {(m.scenario_tpr * 100).toFixed(0)}%
                      </td>
                      <td className="py-2.5 px-2 text-blue-700 dark:text-blue-400">
                        {(m.pre_attack_fpr * 100).toFixed(2)}%
                      </td>
                      <td className="py-2.5 px-2 text-amber-600 dark:text-amber-400">
                        {m.mean_latency_ticks ?? "-"} t
                      </td>
                      <td className="py-2.5 px-2 text-red-600 dark:text-red-400">
                        {m.mwh_shed_no_detector.toFixed(2)}
                      </td>
                      <td className="py-2.5 pl-2 text-emerald-700 dark:text-emerald-400 font-semibold">
                        +{m.mwh_saved.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="soc-card p-5 overflow-x-auto">
            <h3 className="text-[14px] font-semibold text-[var(--ink-1)] mb-3">
              Per-Attack Confusion Matrix &amp; Latency Breakdown
            </h3>
            <table className="w-full text-xs text-left">
              <thead className="text-[10px] uppercase tracking-wider text-[var(--ink-3)] border-b border-[var(--border-subtle)]">
                <tr>
                  <th className="py-2 pr-2">Attack Type</th>
                  <th className="py-2 px-2">TP Ticks</th>
                  <th className="py-2 px-2">FP Ticks</th>
                  <th className="py-2 px-2">FN Ticks</th>
                  <th className="py-2 px-2">TN Ticks</th>
                  <th className="py-2 px-2">Mean Latency</th>
                  <th className="py-2 pl-2">Max Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] font-mono">
                {confusionByAttack.map((row) => (
                  <tr key={row.attackType}>
                    <td className="py-2 pr-2 text-[var(--ink-1)] font-sans font-medium">{row.attackType}</td>
                    <td className="py-2 px-2 text-emerald-700 dark:text-emerald-400 font-semibold">{row.tp}</td>
                    <td className="py-2 px-2 text-red-600 dark:text-red-400">{row.fp}</td>
                    <td className="py-2 px-2 text-amber-600 dark:text-amber-400">{row.fn}</td>
                    <td className="py-2 px-2 text-[var(--ink-2)]">{row.tn}</td>
                    <td className="py-2 px-2 text-[var(--ink-2)]">
                      {row.meanLat !== null ? `${row.meanLat} t` : "-"}
                    </td>
                    <td className="py-2 pl-2 text-[var(--ink-2)]">
                      {row.maxLat !== null ? `${row.maxLat} t` : "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="soc-card p-5 overflow-x-auto">
            <h3 className="text-[14px] font-semibold text-[var(--ink-1)] mb-3">
              All {report.scenarios.length} Sealed &amp; Control Scenario Runs
            </h3>
            <table className="w-full text-xs text-left">
              <thead className="text-[10px] uppercase tracking-wider text-[var(--ink-3)] border-b border-[var(--border-subtle)]">
                <tr>
                  <th className="py-2">Scenario</th>
                  <th className="py-2">Type</th>
                  <th className="py-2">Outcome</th>
                  <th className="py-2">Latency</th>
                  <th className="py-2">FP Ticks</th>
                  <th className="py-2">MWh (No Det → Det)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {report.scenarios.map((sc) => (
                  <tr key={sc.scenario_id} className="hover:bg-[var(--bg-inset)]">
                    <td className="py-2 pr-3 text-[var(--ink-1)] font-medium">{sc.name}</td>
                    <td className="py-2 pr-3 font-mono text-[var(--ink-3)]">{sc.attack_type}</td>
                    <td className="py-2 pr-3">
                      {sc.is_cyber_attack ? (
                        <span
                          className={`px-2.5 py-0.5 rounded-full border font-mono text-[10px] font-semibold ${
                            sc.detected
                              ? "bg-emerald-700/10 dark:bg-emerald-500/12 text-emerald-800 dark:text-emerald-400 border-emerald-700/25"
                              : "bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/30"
                          }`}
                        >
                          {sc.detected ? "DETECTED" : "MISSED"}
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full border border-[var(--border-subtle)] font-mono text-[10px] bg-[var(--bg-inset)] text-[var(--ink-2)]">
                          BENIGN CONTROL
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3 font-mono text-[var(--ink-2)]">
                      {sc.detection_latency_ticks !== null ? `${sc.detection_latency_ticks} t` : "-"}
                    </td>
                    <td className="py-2 pr-3 font-mono text-[var(--ink-2)]">{sc.fp_ticks}</td>
                    <td className="py-2 font-mono text-[var(--ink-2)]">
                      {sc.mwh_shed_no_detector.toFixed(2)} →{" "}
                      <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                        {sc.mwh_shed_with_detector.toFixed(2)}
                      </span>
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
