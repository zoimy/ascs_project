import { useState } from "react";
import type { TwinState } from "../types";

interface Iec104InspectorProps {
  state: TwinState | null;
}

type FrameFilter = "ALL" | "ANOMALOUS" | "C_SC_NA_1" | "M_SP_NA_1" | "M_ME_NC_1";

export function Iec104Inspector({ state }: Iec104InspectorProps) {
  const [filter, setFilter] = useState<FrameFilter>("ALL");
  const [rtuFilter, setRtuFilter] = useState<string>("ALL");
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
          <h2 className="text-[15px] font-semibold text-[var(--ink-1)]">
            IEC 60870-5-104 JSON ASDU Stream ({state?.mqtt_mode ?? "mqtt"})
          </h2>
          <p className="text-xs text-[var(--ink-3)]">
            Published: {state?.mqtt_published_count ?? 0} frames ·{" "}
            <span className="font-mono text-emerald-700 dark:text-emerald-400">
              moldova/scada/iec104/#
            </span>
          </p>
        </div>

        <select
          value={rtuFilter}
          onChange={(e) => setRtuFilter(e.target.value)}
          className="text-xs soc-pill rounded-full px-3 py-1 text-[var(--ink-1)] font-mono"
        >
          <option value="ALL">All RTUs</option>
          <option value="RTU-SUB">RTU-SUB</option>
          <option value="RTU-FA">RTU-FA</option>
          <option value="RTU-FB">RTU-FB</option>
          <option value="RTU-FC">RTU-FC</option>
        </select>
      </div>

      <div className="flex flex-wrap gap-1.5 mb-3 text-[11px] font-mono">
        {(
          [
            { id: "ALL", label: "All" },
            { id: "ANOMALOUS", label: "Tampered / Cmds" },
            { id: "C_SC_NA_1", label: "C_SC_NA_1" },
            { id: "M_SP_NA_1", label: "M_SP_NA_1" },
            { id: "M_ME_NC_1", label: "M_ME_NC_1" },
          ] as { id: FrameFilter; label: string }[]
        ).map((pill) => (
          <button
            key={pill.id}
            onClick={() => setFilter(pill.id)}
            className={`px-3 py-1 rounded-full border cursor-pointer transition ${
              filter === pill.id
                ? "bg-emerald-800 text-white border-emerald-800 dark:bg-[#22252e] dark:border-[#343846]"
                : "bg-[var(--bg-inset)] text-[var(--ink-3)] border-[var(--border-subtle)] hover:text-[var(--ink-1)]"
            }`}
          >
            {pill.label}
          </button>
        ))}
      </div>

      <div className="space-y-1.5 max-h-[500px] overflow-y-auto pr-1 font-mono text-[11px]">
        {frames.length === 0 ? (
          <div className="text-xs text-[var(--ink-3)] py-8 text-center font-sans">
            No frames match the current ASDU / RTU filter.
          </div>
        ) : (
          frames.map((frame, i) => {
            const p = frame.payload;
            const asdu = String(p.asdu_type ?? "");
            const wireTag = p.wire_tag ? String(p.wire_tag) : null;
            const isCmd = asdu === "C_SC_NA_1";
            const isTampered = wireTag === "FDI_TAMPERED";
            const isReplayed = wireTag === "REPLAYED";
            const isExpanded = expandedIdx === i;

            const border = isCmd
              ? "border-red-500/35 bg-red-500/[0.06]"
              : isTampered
              ? "border-amber-500/35 bg-amber-500/[0.06]"
              : isReplayed
              ? "border-blue-500/35 bg-blue-500/[0.06]"
              : "border-[var(--border-subtle)] bg-[var(--bg-inset)]";

            return (
              <div
                key={i}
                onClick={() => setExpandedIdx(isExpanded ? null : i)}
                className={`rounded-xl border p-2.5 cursor-pointer transition hover:border-[var(--border-strong)] ${border}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                    {frame.topic}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--ink-2)] text-[10px]">
                      {asdu} · IOA {String(p.ioa ?? "-")}
                    </span>
                    {wireTag && (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          isTampered
                            ? "bg-amber-500/20 text-amber-800 dark:text-amber-300"
                            : "bg-blue-500/20 text-blue-700 dark:text-blue-300"
                        }`}
                      >
                        {wireTag}
                      </span>
                    )}
                  </div>
                </div>
                <div className="text-[var(--ink-2)] truncate">
                  {isCmd
                    ? `CMD ${String(p.command)} -> ${String(p.breaker_id)} (auth=${String(
                        p.maintenance_authorized
                      )}, host=${String(p.source_host)})`
                    : asdu === "M_SP_NA_1"
                    ? `BREAKER ${String(p.breaker_id)} = ${String(p.state_label)} (tick=${String(
                        p.tick
                      )})`
                    : `${String(p.asset_id)}.${String(p.metric)} = ${String(p.value)} ${String(
                        p.unit ?? ""
                      )} (tick=${String(p.tick)})`}
                </div>
                {isExpanded && (
                  <pre className="mt-2 p-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[10px] text-[var(--ink-1)] overflow-x-auto">
                    {JSON.stringify(p, null, 2)}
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
