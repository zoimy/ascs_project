import { useEffect, useState } from "react";
import {
  ArrowRight,
  Bug,
  Cpu,
  Database,
  Lock,
  Maximize2,
  Minimize2,
  Monitor,
  Play,
  Radio,
  RotateCcw,
  Server,
  Shield,
  StepForward,
} from "lucide-react";
import type { TwinState } from "../types";

interface CyberKillChainViewProps {
  state: TwinState | null;
  isDark: boolean;
  onCyberAction: (
    action: "start_intrusion" | "step" | "isolate_node" | "reset" | "set_soar",
    nodeId?: string,
    opts?: { profile?: string; soarAutoIsolate?: boolean }
  ) => void;
  onJumpToScada?: () => void;
}

const NODE_ICON: Record<string, typeof Monitor> = {
  "corp-phish-ws": Monitor,
  "corp-ad-dc": Server,
  "dmz-jump-host": Shield,
  "dmz-historian": Database,
  "ot-eng-ws": Cpu,
  "ot-scada-hmi": Cpu,
  "rtu-feeder-a": Radio,
  "rtu-feeder-b": Radio,
  "rtu-feeder-c": Radio,
};

export function CyberKillChainView({
  state,
  isDark,
  onCyberAction,
  onJumpToScada,
}: CyberKillChainViewProps) {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [selectedProfile, setSelectedProfile] = useState("industroyer_apt");

  useEffect(() => {
    if (!isFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsFullscreen(false);
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [isFullscreen]);

  const cyber = state?.cyber;
  if (!cyber) return null;

  const nodeMap = new Map(cyber.nodes.map((n) => [n.node_id, n]));

  const canvasBg = isDark ? "#0a0b0e" : "#f8faf9";
  const gridStroke = isDark ? "rgba(255,255,255,0.025)" : "rgba(15,23,42,0.045)";
  const edgeMuted = isDark ? "#272932" : "#cbd5e1";

  return (
    <div className="space-y-4">
      <div
        className={
          isFullscreen
            ? "fixed inset-0 z-50 bg-[var(--bg-canvas)]/95 backdrop-blur-sm p-4 lg:p-6 flex flex-col gap-3"
            : "soc-card p-5"
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-3 mb-2 shrink-0">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--ink-1)]">
              IT → OT Lateral Movement Topology (CyberBattleSim Stage)
            </h2>
            <p className="text-xs text-[var(--ink-3)]">
              Adversary path from L4 Corporate IT through DMZ into L3 SCADA &amp; L1 Field RTUs. Click any node to isolate it.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              aria-label="Adversary profile"
              value={selectedProfile}
              onChange={(e) => setSelectedProfile(e.target.value)}
              className="soc-btn-outline px-3 py-1.5 rounded-full text-xs bg-[var(--bg-inset)] text-[var(--ink-1)] cursor-pointer"
            >
              {Object.entries(
                cyber.available_profiles ?? {
                  industroyer_apt: { label: "Industroyer APT", description: "" },
                  ransomware_fast: { label: "Fast Ransomware", description: "" },
                  stealth_explorer: { label: "Stealth Explorer", description: "" },
                }
              ).map(([id, meta]) => (
                <option key={id} value={id}>
                  {meta.label}
                </option>
              ))}
            </select>
            <button
              onClick={() => onCyberAction("start_intrusion", undefined, { profile: selectedProfile })}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-red-600/12 text-red-700 dark:text-red-300 border border-red-600/30 hover:bg-red-600/20 font-medium cursor-pointer"
            >
              <Bug className="h-3.5 w-3.5" /> Launch Intrusion
            </button>
            <button
              onClick={() =>
                onCyberAction("set_soar", undefined, {
                  soarAutoIsolate: !cyber.soar_auto_isolate,
                })
              }
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-medium cursor-pointer ${
                cyber.soar_auto_isolate
                  ? "bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border-emerald-600/40"
                  : "soc-btn-outline"
              }`}
              title="Automatically isolate compromised OT pivot nodes when the physics detector blocks a rogue command"
            >
              <Shield className="h-3.5 w-3.5" /> SOAR Auto-Isolate: {cyber.soar_auto_isolate ? "ON" : "OFF"}
            </button>
            <button
              onClick={() => onCyberAction("step")}
              className="soc-btn-outline flex items-center gap-1.5 px-3 py-1.5 rounded-full cursor-pointer"
            >
              <StepForward className="h-3.5 w-3.5" /> Step Hop
            </button>
            <button
              onClick={() => onCyberAction("reset")}
              className="soc-btn-outline flex items-center gap-1.5 px-3 py-1.5 rounded-full cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset Graph
            </button>
            <button
              onClick={() => setIsFullscreen((v) => !v)}
              className="soc-btn-outline flex items-center gap-1.5 px-3 py-1.5 rounded-full cursor-pointer"
              title={isFullscreen ? "Exit Full Size (Esc)" : "Open Full Size"}
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" /> Exit
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5" /> Full Size
                </>
              )}
            </button>
          </div>
        </div>

        <svg
          viewBox="0 0 920 340"
          className={
            isFullscreen
              ? "w-full flex-1 min-h-0 rounded-xl border border-[var(--border-subtle)]"
              : "w-full h-auto max-h-[380px] rounded-xl border border-[var(--border-subtle)]"
          }
          style={{ backgroundColor: canvasBg }}
        >
          <defs>
            <pattern id="cyberGrid" width="24" height="24" patternUnits="userSpaceOnUse">
              <path d="M 24 0 L 0 0 0 24" fill="none" stroke={gridStroke} strokeWidth="1" />
            </pattern>
          </defs>

          <rect width="920" height="340" fill={canvasBg} />
          <rect width="920" height="340" fill="url(#cyberGrid)" />

          {[
            { x: 90, label: "LEVEL 4 · CORP IT" },
            { x: 310, label: "LEVEL 3.5 · DMZ" },
            { x: 540, label: "LEVEL 3 · OT SCADA" },
            { x: 780, label: "LEVEL 1 · FIELD RTUs" },
          ].map((z) => (
            <text
              key={z.label}
              x={z.x}
              y={26}
              textAnchor="middle"
              fill={isDark ? "#71717a" : "#6b7280"}
              fontSize="9.5"
              fontWeight="600"
              letterSpacing="0.08em"
            >
              {z.label}
            </text>
          ))}

          {cyber.edges.map((edge, idx) => {
            const s = nodeMap.get(edge.source);
            const t = nodeMap.get(edge.target);
            if (!s || !t) return null;

            const activeAttack = s.state === "compromised" && t.state === "compromised";
            const severed = s.state === "isolated" || t.state === "isolated";
            const stroke = severed
              ? "#2563eb"
              : activeAttack
              ? "#dc2626"
              : edgeMuted;

            const sameColumn = Math.abs(s.x - t.x) < 10;
            const pathD = sameColumn
              ? `M ${s.x} ${s.y + 24} L ${t.x} ${t.y - 24}`
              : `M ${s.x + 24} ${s.y} C ${(s.x + t.x) / 2} ${s.y}, ${(s.x + t.x) / 2} ${t.y}, ${t.x - 24} ${t.y}`;

            return (
              <path
                key={idx}
                d={pathD}
                fill="none"
                stroke={stroke}
                strokeWidth={activeAttack ? 2.2 : 1.6}
                strokeDasharray={severed ? "4 4" : undefined}
              />
            );
          })}

          {cyber.nodes.map((node) => {
            const Icon = NODE_ICON[node.node_id] ?? Cpu;
            const isComp = node.state === "compromised";
            const isIso = node.state === "isolated";
            const isScanned = node.state === "scanned";

            const ringColor = isComp
              ? "#dc2626"
              : isIso
              ? "#2563eb"
              : isScanned
              ? "#d97706"
              : isDark
              ? "#10b981"
              : "#15803d";
            const fillColor = isComp
              ? isDark
                ? "#261215"
                : "#fef2f2"
              : isIso
              ? isDark
                ? "#121a26"
                : "#eff6ff"
              : isScanned
              ? isDark
                ? "#261d0f"
                : "#fffbeb"
              : isDark
              ? "#13151a"
              : "#ffffff";

            return (
              <g
                key={node.node_id}
                onClick={() => onCyberAction("isolate_node", node.node_id)}
                className="cursor-pointer"
              >
                <circle
                  cx={node.x}
                  cy={node.y}
                  r="23"
                  fill={fillColor}
                  stroke={ringColor}
                  strokeWidth={isComp ? "2" : "1.5"}
                />
                <g transform={`translate(${node.x - 9}, ${node.y - 9})`}>
                  <Icon
                    width={18}
                    height={18}
                    className={
                      isComp
                        ? "text-red-600 dark:text-red-400"
                        : isIso
                        ? "text-blue-600 dark:text-blue-400"
                        : "text-emerald-700 dark:text-emerald-400"
                    }
                  />
                </g>
                <text
                  x={node.x}
                  y={node.y + 38}
                  textAnchor="middle"
                  fill={isDark ? "#f4f4f5" : "#111827"}
                  fontSize="10"
                  fontWeight="600"
                >
                  {node.label}
                </text>
                <text
                  x={node.x}
                  y={node.y + 50}
                  textAnchor="middle"
                  fill={
                    isComp
                      ? "#dc2626"
                      : isIso
                      ? "#2563eb"
                      : isDark
                      ? "#71717a"
                      : "#6b7280"
                  }
                  fontSize="8.5"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {node.subnet} · {node.state.toUpperCase()}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 soc-card p-5">
          <h3 className="text-[14px] font-semibold text-[var(--ink-1)] mb-3">
            Kill-Chain Telemetry &amp; MITRE ATT&amp;CK ICS Events
          </h3>
          {cyber.events.length === 0 ? (
            <div className="text-xs text-[var(--ink-3)] py-8 text-center">
              No active IT→OT intrusion. Click "Launch APT Intrusion" to simulate multi-hop lateral movement into SCADA.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] max-h-56 overflow-y-auto font-mono text-xs">
              {[...cyber.events].reverse().map((ev, idx) => (
                <div key={idx} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-emerald-700 dark:text-emerald-400 mr-2">[t={ev.tick}]</span>
                    <span className="text-[var(--ink-1)] font-sans">{ev.detail}</span>
                    <span className="text-[var(--ink-3)] ml-2">({ev.technique})</span>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-medium border shrink-0 ${
                      ev.outcome === "COMPROMISED"
                        ? "bg-red-500/12 text-red-700 dark:text-red-400 border-red-500/30"
                        : "bg-blue-500/12 text-blue-700 dark:text-blue-400 border-blue-500/30"
                    }`}
                  >
                    {ev.outcome}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="soc-card p-5">
          <h3 className="text-[14px] font-semibold text-[var(--ink-1)] mb-2">
            SOC Containment Controls
          </h3>
          <p className="text-xs text-[var(--ink-3)] mb-3">
            Isolate a DMZ pivot before the adversary reaches{" "}
            <span className="font-mono text-[var(--ink-1)]">ot-scada-hmi</span>. Even if SCADA is breached, physics catches the false breaker.
          </p>
          <div className="space-y-1.5">
            {["dmz-jump-host", "dmz-historian", "ot-eng-ws", "ot-scada-hmi"].map((nid) => {
              const node = nodeMap.get(nid);
              return (
                <button
                  key={nid}
                  onClick={() => onCyberAction("isolate_node", nid)}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] hover:border-emerald-700/40 text-xs cursor-pointer transition"
                >
                  <span className="font-mono text-[var(--ink-1)]">{nid}</span>
                  <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                    <Lock className="h-3 w-3" />
                    {node?.state === "isolated" ? "Isolated" : "Isolate"}
                  </span>
                </button>
              );
            })}
          </div>
          {cyber.payload_launched && (
            <div className="mt-3 p-3 rounded-xl bg-red-500/10 border border-red-500/35 text-xs text-red-800 dark:text-red-200 space-y-2">
              <div className="flex items-center gap-2">
                <Play className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0" />
                <span>OT Blind-Trip payload injected into live feeder!</span>
              </div>
              {onJumpToScada && (
                <button
                  onClick={onJumpToScada}
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-full bg-red-600 hover:bg-red-700 text-white font-medium cursor-pointer"
                >
                  Inspect on Live Grid Ops <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
