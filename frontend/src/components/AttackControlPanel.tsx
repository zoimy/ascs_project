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
  isDark: boolean;
  onTrigger: (kind: string) => void;
}

const SCENARIO_BUTTONS = [
  {
    kind: "FDI_MEASUREMENT",
    title: "False Data Injection",
    desc: "Alters wire meter values to fake an overload",
    tag: "T0832",
    dot: "bg-amber-500",
  },
  {
    kind: "REPLAY_TELEMETRY",
    title: "Telemetry Replay",
    desc: "Freezes old telemetry to blind the operator",
    tag: "T0856",
    dot: "bg-blue-500",
  },
  {
    kind: "ROGUE_BREAKER_CMD",
    title: "Rogue Breaker Trip",
    desc: "Sends an unauthorized OPEN trip to cut power",
    tag: "T0855",
    dot: "bg-red-500",
  },
  {
    kind: "COORDINATED_BLIND_TRIP",
    title: "Coordinated Blind-Trip",
    desc: "Spoofs HMI readings while tripping breakers",
    tag: "Multi-Stage",
    dot: "bg-red-600",
  },
  {
    kind: "BENIGN_OVERLOAD_FAULT",
    title: "Benign Physical Overload",
    desc: "Real overload control test (no false alarm)",
    tag: "Control",
    dot: "bg-emerald-600",
  },
];

export function AttackControlPanel({ state, isDark, onTrigger }: AttackControlPanelProps) {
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
      pillCls: "bg-emerald-700/10 dark:bg-emerald-500/12 text-emerald-800 dark:text-emerald-400 border-emerald-700/25",
      icon: Activity,
      ringCls: "border-emerald-700/40 text-emerald-700 dark:text-emerald-400",
    },
    {
      title: "State Estimation",
      subtitle: `χ²=${det?.chi2_stat.toFixed(1) ?? "0.0"} · max|z|=${det?.max_z_score.toFixed(2) ?? "0.00"}`,
      pill: hasAlert ? "Violated" : "Verified",
      pillCls: hasAlert
        ? "bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/35"
        : "bg-[var(--bg-inset)] text-[var(--ink-2)] border-[var(--border-subtle)]",
      icon: Eye,
      ringCls: hasAlert
        ? "border-amber-500/50 text-amber-600 dark:text-amber-400"
        : "border-[var(--border-strong)] text-[var(--ink-3)]",
    },
    {
      title: "Threat Classification",
      subtitle: hasAlert ? det?.predicted_attack ?? "ANOMALY" : "No cyber anomaly",
      pill: hasAlert ? "Confirmed" : "Clean",
      pillCls: hasAlert
        ? "bg-red-500/12 text-red-700 dark:text-red-400 border-red-500/30"
        : "bg-[var(--bg-inset)] text-[var(--ink-3)] border-[var(--border-subtle)]",
      icon: ShieldCheck,
      ringCls: hasAlert
        ? "border-red-500/50 text-red-600 dark:text-red-400"
        : "border-[var(--border-strong)] text-[var(--ink-3)]",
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
      pillCls:
        !armed || blockedCount > 0
          ? "bg-red-500/12 text-red-700 dark:text-red-400 border-red-500/30"
          : "bg-emerald-700/10 dark:bg-emerald-500/12 text-emerald-800 dark:text-emerald-400 border-emerald-700/25",
      icon: Lock,
      ringCls:
        !armed || blockedCount > 0
          ? "border-red-500/50 text-red-600 dark:text-red-400"
          : "border-emerald-700/40 text-emerald-700 dark:text-emerald-400",
    },
    {
      title: "Load Continuity",
      subtitle: `Shed ${state?.kpis.unsupplied_mw.toFixed(2) ?? "0.00"} MW · Saved ${state?.kpis.estimated_mwh_saved.toFixed(1) ?? "0.0"} MWh`,
      pill: (state?.kpis.unsupplied_mw ?? 0) > 0.05 ? "Load Lost" : "Protected",
      pillCls:
        (state?.kpis.unsupplied_mw ?? 0) > 0.05
          ? "bg-red-500/12 text-red-700 dark:text-red-400 border-red-500/30"
          : "bg-emerald-700/10 dark:bg-emerald-500/12 text-emerald-800 dark:text-emerald-400 border-emerald-700/25",
      icon: CheckCircle2,
      ringCls:
        (state?.kpis.unsupplied_mw ?? 0) > 0.05
          ? "border-red-500/50 text-red-600 dark:text-red-400"
          : "border-emerald-700/40 text-emerald-700 dark:text-emerald-400",
    },
  ];

  const strokeForest = isDark ? "#10b981" : "#15803d";

  return (
    <div className="space-y-4">
      {/* Card 1: Scenario Injector */}
      <div className="soc-card p-5">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-[14px] font-semibold text-[var(--ink-1)]">
              Attack Scenario Injector
            </h3>
            <p className="text-[11px] text-[var(--ink-3)]">
              GridAttackSim taxonomy · Wire &amp; control tests
            </p>
          </div>
          {active.length > 0 && (
            <button
              onClick={() => onTrigger("CLEAR")}
              className="soc-btn-outline flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-full cursor-pointer"
            >
              <ShieldOff className="h-3 w-3" /> Clear
            </button>
          )}
        </div>

        <div className="space-y-1.5">
          {SCENARIO_BUTTONS.map((btn) => {
            const activeScenario = active.find((s) => s.attack_type === btn.kind);
            const isActive = Boolean(activeScenario);
            return (
              <button
                key={btn.kind}
                onClick={() => onTrigger(btn.kind)}
                className={`w-full text-left px-3 py-2.5 rounded-xl border transition cursor-pointer flex items-center justify-between gap-2 ${
                  isActive
                    ? "bg-emerald-700/10 dark:bg-[#1a1d24] border-emerald-700/40 dark:border-emerald-500/45 text-[var(--ink-1)] font-semibold"
                    : "bg-[var(--bg-inset)] border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[var(--ink-2)] hover:text-[var(--ink-1)]"
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-medium">
                    <span className={`h-2 w-2 rounded-full shrink-0 ${btn.dot}`} />
                    <span className="truncate">{btn.title}</span>
                  </div>
                  <div className="text-[10.5px] text-[var(--ink-3)] mt-0.5 pl-4 leading-snug font-normal">
                    {btn.desc}
                  </div>
                </div>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded-full border shrink-0 ${
                    isActive
                      ? "bg-emerald-700/15 dark:bg-emerald-500/15 border-emerald-700/35 text-emerald-800 dark:text-emerald-300"
                      : "bg-[var(--bg-card)] border-[var(--border-subtle)] text-[var(--ink-3)]"
                  }`}
                >
                  {activeScenario ? `ACTIVE · ${activeScenario.remaining_ticks}t` : btn.tag}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Card 2: Defense Pipeline */}
      <div className="soc-card p-5">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-[14px] font-semibold text-[var(--ink-1)]">Defense Pipeline</h3>
            <p className="text-[11px] text-[var(--ink-3)] font-mono">
              Tick #{state?.tick ?? 0} · {det?.predicted_attack ?? "NONE"}
            </p>
          </div>
          <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full soc-pill text-[var(--ink-3)]">
            REALTIME
          </span>
        </div>

        <div className="relative space-y-3">
          {timelineSteps.map((step, idx) => {
            const Icon = step.icon;
            return (
              <div key={step.title} className="relative flex items-center justify-between gap-2">
                {idx < timelineSteps.length - 1 && (
                  <div className="absolute left-[13px] top-7 bottom-[-12px] w-px bg-[var(--border-subtle)]" />
                )}
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`h-7 w-7 rounded-full bg-[var(--bg-card)] border flex items-center justify-center shrink-0 ${step.ringCls}`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[var(--ink-1)] truncate">
                      {step.title}
                    </div>
                    <div className="text-[10px] text-[var(--ink-3)] font-mono truncate">
                      {step.subtitle}
                    </div>
                  </div>
                </div>
                <span
                  className={`text-[10px] font-medium px-2 py-0.5 rounded-full border shrink-0 ${step.pillCls}`}
                >
                  {step.pill}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Card 3: Residual Volume Trend */}
      <div className="soc-card p-5">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-[14px] font-semibold text-[var(--ink-1)]">Residual Trend</h3>
          <span className="text-[11px] font-mono font-semibold text-emerald-700 dark:text-emerald-400">
            χ²={det?.chi2_stat.toFixed(1) ?? "0.0"}
          </span>
        </div>
        <div className="h-32">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={history}>
              <defs>
                <linearGradient id="miniChiGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={strokeForest} stopOpacity={0.28} />
                  <stop offset="100%" stopColor={strokeForest} stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid
                strokeDasharray="3 3"
                stroke={isDark ? "#1d1f26" : "#e5e7eb"}
                vertical={false}
              />
              <XAxis
                dataKey="tick"
                stroke={isDark ? "#52525b" : "#9ca3af"}
                fontSize={9}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                stroke={isDark ? "#52525b" : "#9ca3af"}
                fontSize={9}
                tickLine={false}
                axisLine={false}
                width={28}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: isDark ? "#111215" : "#ffffff",
                  borderColor: isDark ? "#272932" : "#e5e7eb",
                  color: isDark ? "#f4f4f5" : "#111827",
                  borderRadius: "10px",
                  fontSize: "11px",
                }}
              />
              <ReferenceLine y={65} stroke="#dc2626" strokeDasharray="3 3" />
              <Area
                type="monotone"
                dataKey="chi2_stat"
                name="Physics χ²"
                stroke={strokeForest}
                fill="url(#miniChiGrad)"
                strokeWidth={2}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
