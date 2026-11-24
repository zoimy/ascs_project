import {
  Activity,
  CheckCircle2,
  Eye,
  Lock,
  ShieldCheck,
  ShieldOff,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { TwinState } from "../types";

interface AttackControlPanelProps {
  state: TwinState | null;
  onTrigger: (kind: string) => void;
}

const SCENARIO_BUTTONS = [
  {
    kind: "FDI_MEASUREMENT",
    title: "False Data Injection",
    tag: "T0832",
    dot: "bg-amber-400",
  },
  {
    kind: "REPLAY_TELEMETRY",
    title: "Telemetry Replay",
    tag: "T0856",
    dot: "bg-blue-400",
  },
  {
    kind: "ROGUE_BREAKER_CMD",
    title: "Rogue Breaker Trip",
    tag: "T0855",
    dot: "bg-red-400",
  },
  {
    kind: "COORDINATED_BLIND_TRIP",
    title: "Coordinated Blind-Trip",
    tag: "Multi-Stage",
    dot: "bg-red-500",
  },
  {
    kind: "BENIGN_OVERLOAD_FAULT",
    title: "Benign Physical Overload",
    tag: "Control",
    dot: "bg-emerald-400",
  },
];

export function AttackControlPanel({ state, onTrigger }: AttackControlPanelProps) {
  const active = state?.active_scenarios ?? [];
  const det = state?.detection;
  const history = (state?.history ?? []).slice(-32);
  const armed = state?.defense_armed ?? true;

  const hasAlert = Boolean(det?.is_alert);
  const blockedCount = det?.command_decisions.filter((d) => d.decision === "BLOCK").length ?? 0;
  const hasBlockedTotal = (state?.kpis.blocked_commands_total ?? 0) > 0;

  const timelineSteps = [
    {
      title: "Telemetry Stream",
      subtitle: `${state?.mqtt_published_count ?? 0} ASDUs · ${state?.mqtt_mode === "mqtt-broker" ? "MQTT" : "In-Proc"}`,
      pill: "Active",
      pillCls: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
      icon: Activity,
      ringCls: "border-emerald-500/45 text-emerald-400",
    },
    {
      title: "State Estimation",
      subtitle: `χ²=${det?.chi2_stat.toFixed(1) ?? "0.0"} · max|z|=${det?.max_z_score.toFixed(2) ?? "0.00"}`,
      pill: hasAlert ? "Violated" : "Verified",
      pillCls: hasAlert
        ? "bg-amber-500/10 text-amber-400 border-amber-500/30"
        : "bg-[#181a20] text-zinc-300 border-[#272932]",
      icon: Eye,
      ringCls: hasAlert ? "border-amber-500/50 text-amber-400" : "border-[#2a2d37] text-zinc-400",
    },
    {
      title: "Threat Classification",
      subtitle: hasAlert ? det?.predicted_attack ?? "ANOMALY" : "No cyber anomaly",
      pill: hasAlert ? "Confirmed" : "Clean",
      pillCls: hasAlert
        ? "bg-red-500/10 text-red-400 border-red-500/30"
        : "bg-[#181a20] text-zinc-400 border-[#272932]",
      icon: ShieldCheck,
      ringCls: hasAlert ? "border-red-500/50 text-red-400" : "border-[#2a2d37] text-zinc-400",
    },
    {
      title: "Breaker Interlock",
      subtitle:
        blockedCount > 0
          ? `Blocked ${blockedCount} rogue command(s)`
          : hasBlockedTotal
          ? `${state?.kpis.blocked_commands_total} command(s) blocked`
          : "All faults physically verified",
      pill: !armed ? "Bypassed" : blockedCount > 0 ? "Blocked" : "Armed",
      pillCls: !armed || blockedCount > 0
        ? "bg-red-500/10 text-red-400 border-red-500/30"
        : "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
      icon: Lock,
      ringCls: !armed || blockedCount > 0 ? "border-red-500/50 text-red-400" : "border-emerald-500/45 text-emerald-400",
    },
    {
      title: "Load Continuity",
      subtitle: `Shed ${state?.kpis.unsupplied_mw.toFixed(2) ?? "0.00"} MW · Saved ${state?.kpis.estimated_mwh_saved.toFixed(1) ?? "0.0"} MWh`,
      pill: (state?.kpis.unsupplied_mw ?? 0) > 0.05 ? "Load Lost" : "Protected",
      pillCls:
        (state?.kpis.unsupplied_mw ?? 0) > 0.05
          ? "bg-red-500/10 text-red-400 border-red-500/30"
          : "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
      icon: CheckCircle2,
      ringCls:
        (state?.kpis.unsupplied_mw ?? 0) > 0.05
          ? "border-red-500/50 text-red-400"
          : "border-emerald-500/45 text-emerald-400",
    },
  ];

  return (
    <div className="space-y-4">
      {/* Card 1: Scenario Injector */}
      <div className="soc-card p-4">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-[13px] font-medium text-zinc-200">Attack Scenario Injector</h3>
            <p className="text-[11px] text-zinc-500">
              GridAttackSim taxonomy · Wire &amp; control tests
            </p>
          </div>
          {active.length > 0 && (
            <button
              onClick={() => onTrigger("CLEAR")}
              className="flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-lg soc-pill text-zinc-300 hover:text-white cursor-pointer"
            >
              <ShieldOff className="h-3 w-3" /> Clear
            </button>
          )}
        </div>

        <div className="space-y-1.5">
          {SCENARIO_BUTTONS.map((btn) => {
            const isActive = active.some((s) => s.attack_type === btn.kind);
            return (
              <button
                key={btn.kind}
                onClick={() => onTrigger(btn.kind)}
                className={`w-full text-left px-3 py-2 rounded-lg border transition cursor-pointer flex items-center justify-between ${
                  isActive
                    ? "bg-[#1a1d24] border-blue-500/50 text-white"
                    : "bg-[#0c0d10] border-[#1d1f26] hover:bg-[#15171d] hover:border-[#2a2d37] text-zinc-300"
                }`}
              >
                <span className="flex items-center gap-2.5 text-xs font-medium">
                  <span className={`h-2 w-2 rounded-full ${btn.dot}`} />
                  {btn.title}
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#16181e] border border-[#272932] text-zinc-400">
                  {isActive ? "ACTIVE" : btn.tag}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Card 2: Defense Pipeline */}
      <div className="soc-card p-4">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-[13px] font-medium text-zinc-200">Defense Pipeline</h3>
            <p className="text-[11px] text-zinc-500 font-mono">
              Tick #{state?.tick ?? 0} · {det?.predicted_attack ?? "NONE"}
            </p>
          </div>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-[#181a20] border border-[#272932] text-zinc-400">
            REALTIME
          </span>
        </div>

        <div className="relative space-y-3">
          {timelineSteps.map((step, idx) => {
            const Icon = step.icon;
            return (
              <div key={step.title} className="relative flex items-center justify-between gap-2">
                {idx < timelineSteps.length - 1 && (
                  <div className="absolute left-[13px] top-7 bottom-[-12px] w-px bg-[#23262f]" />
                )}
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`h-7 w-7 rounded-full bg-[#0d0e12] border flex items-center justify-center shrink-0 ${step.ringCls}`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-zinc-200 truncate">{step.title}</div>
                    <div className="text-[10px] text-zinc-500 font-mono truncate">
                      {step.subtitle}
                    </div>
                  </div>
                </div>
                <span
                  className={`text-[10px] font-medium px-2 py-0.5 rounded-md border shrink-0 ${step.pillCls}`}
                >
                  {step.pill}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Card 3: Residual Volume Trend */}
      <div className="soc-card p-4">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-[13px] font-medium text-zinc-200">Residual Volume Trend</h3>
          <span className="text-[10px] font-mono text-blue-400">
            χ²={det?.chi2_stat.toFixed(1) ?? "0.0"}
          </span>
        </div>
        <div className="h-32">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={history}>
              <defs>
                <linearGradient id="miniChiGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#3b82f6" stopOpacity={0.28} />
                  <stop offset="100%" stopColor="#3b82f6" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#1d1f26" vertical={false} />
              <XAxis dataKey="tick" stroke="#52525b" fontSize={9} tickLine={false} axisLine={false} />
              <YAxis stroke="#52525b" fontSize={9} tickLine={false} axisLine={false} width={28} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#111215",
                  borderColor: "#272932",
                  borderRadius: "8px",
                  fontSize: "11px",
                }}
              />
              <ReferenceLine y={65} stroke="#ef4444" strokeDasharray="3 3" />
              <Area
                type="monotone"
                dataKey="chi2_stat"
                name="Physics χ²"
                stroke="#3b82f6"
                fill="url(#miniChiGrad)"
                strokeWidth={1.8}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
