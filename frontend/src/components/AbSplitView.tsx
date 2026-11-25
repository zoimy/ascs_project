import { useEffect, useState } from "react";
import { Loader2, Pause, Play, ShieldAlert, ShieldCheck, SplitSquareHorizontal } from "lucide-react";
import type { AbComparisonResult } from "../types";

export function AbSplitView() {
  const [kind, setKind] = useState<string>("COORDINATED_BLIND_TRIP");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AbComparisonResult | null>(null);
  const [frameIdx, setFrameIdx] = useState(0);
  const [playing, setPlaying] = useState(false);

  const handleRun = async () => {
    setLoading(true);
    setPlaying(false);
    try {
      const res = await fetch("/api/ab/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, seed: 2026, ticks: 20 }),
      });
      if (res.ok) {
        const data: AbComparisonResult = await res.json();
        setResult(data);
        setFrameIdx(0);
        setPlaying(true);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!playing || !result || result.frames.length === 0) return;
    const timer = window.setInterval(() => {
      setFrameIdx((prev) => {
        if (prev + 1 >= result.frames.length) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 450);
    return () => window.clearInterval(timer);
  }, [playing, result]);

  const frame = result?.frames[frameIdx] ?? null;

  return (
    <div className="soc-card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-[14px] font-semibold text-[var(--ink-1)] flex items-center gap-2">
            <SplitSquareHorizontal className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
            Live Side-by-Side A/B Split Replay
          </h3>
          <p className="text-xs text-[var(--ink-3)]">
            Run the exact same attack simultaneously on an unprotected SCADA feeder vs. the physics-guarded twin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            aria-label="A/B attack scenario"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
            className="soc-btn-outline px-3 py-1.5 rounded-full bg-[var(--bg-inset)] text-[var(--ink-1)] cursor-pointer"
          >
            <option value="COORDINATED_BLIND_TRIP">Coordinated Blind-Trip (Replay + Dual Trip)</option>
            <option value="ROGUE_BREAKER_CMD">Rogue Breaker Trip (Hospital CB_FA)</option>
            <option value="FDI_MEASUREMENT">Stealthy FDI Measurement Spoof</option>
            <option value="REPLAY_TELEMETRY">RTU Telemetry Replay</option>
          </select>

          <button
            onClick={handleRun}
            disabled={loading}
            className="soc-btn-forest flex items-center gap-1.5 px-3.5 py-1.5 rounded-full font-medium cursor-pointer disabled:opacity-50"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            Run A/B Split
          </button>
        </div>
      </div>

      {frame && result && (
        <>
          <div className="flex items-center gap-3 text-xs">
            <button
              onClick={() => setPlaying((p) => !p)}
              className="soc-btn-outline flex items-center gap-1 px-2.5 py-1 rounded-full cursor-pointer"
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {playing ? "Pause" : "Play"}
            </button>
            <input
              type="range"
              min={0}
              max={Math.max(0, result.frames.length - 1)}
              value={frameIdx}
              onChange={(e) => {
                setPlaying(false);
                setFrameIdx(Number(e.target.value));
              }}
              className="flex-1 accent-emerald-600 cursor-pointer"
            />
            <span className="font-mono text-[var(--ink-2)] shrink-0">
              Tick {frame.tick} · {frame.sim_time_str}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* Unprotected SCADA */}
            <div className="p-4 rounded-xl border border-red-500/30 bg-red-500/5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-red-700 dark:text-red-400 flex items-center gap-1.5">
                  <ShieldAlert className="h-4 w-4" /> Unprotected SCADA
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold ${
                    frame.unprotected.hospital_energized
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      : "bg-red-600 text-white"
                  }`}
                >
                  {frame.unprotected.hospital_energized ? "HOSPITAL OK" : "HOSPITAL BLACKOUT"}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs font-mono pt-1">
                <div>
                  <div className="text-[10px] text-[var(--ink-3)] font-sans">CB_FA / CB_FB</div>
                  <div className="text-[var(--ink-1)]">
                    {frame.unprotected.cb_fa_closed ? "CLOSED" : "OPEN"} /{" "}
                    {frame.unprotected.cb_fb_closed ? "CLOSED" : "OPEN"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--ink-3)] font-sans">MWh Shed</div>
                  <div className="text-red-600 dark:text-red-400 font-bold">
                    {frame.unprotected.cumulative_mwh_shed.toFixed(3)} MWh
                  </div>
                </div>
              </div>
            </div>

            {/* Live MWh Saved Delta */}
            <div className="soc-card-forest p-4 flex flex-col items-center justify-center text-center">
              <div className="text-[11px] text-emerald-100/90 font-medium">Live MWh Saved by Physics Guard</div>
              <div className="text-3xl font-bold font-mono text-white mt-1">
                +{frame.mwh_saved_so_far.toFixed(3)}
              </div>
              <div className="text-[11px] text-emerald-100/80 mt-1">
                Blocked rogue commands: {frame.protected.blocked_commands_total}
              </div>
            </div>

            {/* Physics-Guarded Twin */}
            <div className="p-4 rounded-xl border border-emerald-600/30 bg-emerald-600/5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4" /> Physics-Guarded Twin
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold ${
                    frame.protected.hospital_energized
                      ? "bg-emerald-600 text-white"
                      : "bg-red-600 text-white"
                  }`}
                >
                  {frame.protected.hospital_energized ? "HOSPITAL PROTECTED" : "HOSPITAL LOST"}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs font-mono pt-1">
                <div>
                  <div className="text-[10px] text-[var(--ink-3)] font-sans">CB_FA / CB_FB</div>
                  <div className="text-[var(--ink-1)]">
                    {frame.protected.cb_fa_closed ? "CLOSED" : "OPEN"} /{" "}
                    {frame.protected.cb_fb_closed ? "CLOSED" : "OPEN"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--ink-3)] font-sans">MWh Shed</div>
                  <div className="text-emerald-700 dark:text-emerald-400 font-bold">
                    {frame.protected.cumulative_mwh_shed.toFixed(3)} MWh
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
