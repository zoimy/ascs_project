import { useState } from "react";
import { Code2 } from "lucide-react";
import type { TwinState } from "../types";
import { humanizeFrame } from "../utils/humanize";

interface Iec104InspectorProps {
  state: TwinState | null;
}

type FrameFilter = "ALL" | "ANOMALOUS" | "C_SC_NA_1" | "M_SP_NA_1" | "M_ME_NC_1";

export function Iec104Inspector({ state }: Iec104InspectorProps) {
  const [filter, setFilter] = useState<FrameFilter>("ALL");
  const [rtuFilter, setRtuFilter] = useState<string>("ALL");
  const [showRaw, setShowRaw] = useState(false);
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);

  const rawFrames = [...(state?.recent_frames ?? [])].reverse();
  const frames = rawFrames.filter((f) => {
    const p = f.payload;
    const asdu = String(p.asdu_type ?? "");
    const wireTag = p.wire_tag ? String(p.wire_tag) : null;
    if (rtuFilter !== "ALL" && String(p.rtu_id ?? "") !== rtuFilter) return false;
    if (filter === "ANOMALOUS") return Boolean(wireTag) || asdu === "C_SC_NA_1";
    if (filter !== "ALL" && asdu !== filter) return false;
    return true;
  });

  return (
    <div className="soc-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h2 className="text-[15px] font-semibold text-[var(--ink-1)]">Live Sensor Activity</h2>
          <p className="text-[11px] text-[var(--ink-3)] mt-0.5">
            {(state?.mqtt_published_count ?? 0).toLocaleString()} grid messages received · Click any row to inspect JSON
          </p>
        </div>

        <div className="flex items-center gap-2 text-[11px]">
          <select
            value={rtuFilter}
            onChange={(e) => setRtuFilter(e.target.value)}
            className="soc-btn-outline rounded-lg px-2.5 py-1 text-[var(--ink-1)] font-medium cursor-pointer"
          >
            <option value="ALL">All Areas</option>
            <option value="RTU-SUB">Main Substation</option>
            <option value="RTU-FA">Hospital Line</option>
            <option value="RTU-FB">City Line</option>
            <option value="RTU-FC">Industry &amp; Solar</option>
          </select>

          <button
            onClick={() => setShowRaw((v) => !v)}
            className={`soc-btn-outline flex items-center gap-1 px-2.5 py-1 rounded-lg cursor-pointer transition ${
              showRaw ? "border-zinc-900 dark:border-zinc-200 font-semibold" : "text-[var(--ink-2)]"
            }`}
            title="Toggle between plain English and raw IEC-104 protocol fields"
          >
            <Code2 className="h-3 w-3" /> {showRaw ? "Simple View" : "Raw IEC-104"}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 mb-3 text-[11px]">
        {(
          [
            { id: "ALL", label: "All" },
            { id: "ANOMALOUS", label: "Suspicious" },
            { id: "C_SC_NA_1", label: "Switch Commands" },
            { id: "M_SP_NA_1", label: "Switch Status" },
            { id: "M_ME_NC_1", label: "Meter Readings" },
          ] as { id: FrameFilter; label: string }[]
        ).map((pill) => (
          <button
            key={pill.id}
            onClick={() => setFilter(pill.id)}
            className={`px-3 py-1 rounded-lg border cursor-pointer transition font-medium ${
              filter === pill.id
                ? "bg-[var(--ink-1)] text-[var(--bg-card)] border-transparent"
                : "bg-[var(--bg-inset)] text-[var(--ink-2)] border-[var(--border-subtle)] hover:text-[var(--ink-1)]"
            }`}
          >
            {pill.label}
          </button>
        ))}
      </div>

      <div className="space-y-1.5 max-h-[540px] overflow-y-auto pr-1">
        {frames.length === 0 ? (
          <div className="text-xs text-[var(--ink-3)] py-10 text-center">
            No sensor messages match the selected filter.
          </div>
        ) : (
          frames.map((frame, i) => {
            const p = frame.payload;
            const summary = humanizeFrame(p);
            const isExpanded = expandedIdx === i;

            const badgeCls =
              summary.tone === "danger"
                ? "bg-red-500/12 text-red-700 dark:text-red-300 border-red-500/30"
                : summary.tone === "warn"
                ? "bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/30"
                : summary.tone === "info"
                ? "bg-sky-500/12 text-sky-800 dark:text-sky-300 border-sky-500/30"
                : "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border-emerald-500/25";

            const rowAccent =
              summary.tone === "danger"
                ? "border-l-[3px] border-l-red-600"
                : summary.tone === "warn"
                ? "border-l-[3px] border-l-amber-500"
                : summary.tone === "info"
                ? "border-l-[3px] border-l-sky-500"
                : "";

            return (
              <div
                key={i}
                onClick={() => setExpandedIdx(isExpanded ? null : i)}
                className={`rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3 py-2.5 cursor-pointer transition hover:border-[var(--border-strong)] ${rowAccent}`}
              >
                {showRaw ? (
                  <div className="font-mono text-[11px]">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-0.5">
                      <span className="text-[var(--ink-1)] font-medium truncate">{frame.topic}</span>
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] ${badgeCls}`}>
                        {String(p.asdu_type ?? "")} · IOA {String(p.ioa ?? "-")}
                      </span>
                    </div>
                    <div className="text-[var(--ink-2)] truncate">
                      {summary.title}: {summary.valueText} (tick {String(p.tick ?? "-")})
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--ink-1)] truncate">{summary.title}</div>
                      <div className="text-[11px] text-[var(--ink-3)] truncate">{summary.area}</div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono font-semibold text-[var(--ink-1)]">
                        {summary.valueText}
                      </span>
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] font-medium ${badgeCls}`}>
                        {summary.statusLabel}
                      </span>
                    </div>
                  </div>
                )}

                {isExpanded && (
                  <pre className="mt-2 p-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] font-mono text-[10px] text-[var(--ink-1)] overflow-x-auto">
                    {JSON.stringify({ topic: frame.topic, ...p }, null, 2)}
                  </pre>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
