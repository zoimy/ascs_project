import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ChevronRight,
  LayoutGrid,
  Network,
  Play,
  Radio,
  ShieldAlert,
  X,
} from "lucide-react";
import { AlertsLogView } from "./components/AlertsLogView";
import { AttackControlPanel } from "./components/AttackControlPanel";
import { BenchmarkView } from "./components/BenchmarkView";
import { CyberKillChainView } from "./components/CyberKillChainView";
import { GridHealthPanel } from "./components/GridHealthPanel";
import { HeaderBar } from "./components/HeaderBar";
import { Iec104Inspector } from "./components/Iec104Inspector";
import { SingleLineDiagram } from "./components/SingleLineDiagram";
import { TelemetryCharts } from "./components/TelemetryCharts";
import type { BenchmarkReport, TopologyData, TwinState } from "./types";
import { ATTACK_META, humanizeEvidence } from "./utils/humanize";

type TabId = "scada" | "cyber" | "benchmark" | "forensics";

const TAB_TITLES: Record<TabId, { title: string; subtitle: string }> = {
  scada: {
    title: "Live Power Grid",
    subtitle: "Watch city electricity flow in real time and test how our defense stops cyber attacks.",
  },
  cyber: {
    title: "Hacker Path",
    subtitle: "See how an attacker moves from an office computer toward the power substation.",
  },
  benchmark: {
    title: "Before vs After Proof",
    subtitle: "Compare the same cyber attacks with protection turned OFF vs turned ON.",
  },
  forensics: {
    title: "Activity Log",
    subtitle: "Live security alerts and raw sensor messages from the power grid.",
  },
};

export function App() {
  const [tab, setTab] = useState<TabId>("scada");
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    try {
      return localStorage.getItem("scada-theme") === "dark" ? "dark" : "light";
    } catch {
      return "light";
    }
  });
  const [pitchStep, setPitchStep] = useState<number | null>(null);
  const [dismissedStaleBanner, setDismissedStaleBanner] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone: "ok" | "warn" | "error" } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [topology, setTopology] = useState<TopologyData | null>(null);
  const [state, setState] = useState<TwinState | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [benchmark, setBenchmark] = useState<BenchmarkReport | null>(null);
  const [benchmarkRunning, setBenchmarkRunning] = useState(false);

  const isDark = theme === "dark";

  const showToast = useCallback((text: string, tone: "ok" | "warn" | "error" = "ok") => {
    setToast({ text, tone });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
    try {
      localStorage.setItem("scada-theme", theme);
    } catch {
      // ignore storage errors
    }
  }, [theme, isDark]);

  useEffect(() => {
    fetch("/api/topology")
      .then((r) => r.json())
      .then((d) => setTopology(d))
      .catch(() => {});

    fetch("/api/state")
      .then((r) => r.json())
      .then((d) => setState(d))
      .catch(() => {});

    fetch("/api/benchmark/latest")
      .then((r) => r.json())
      .then((d) => {
        if (d.available && d.report) setBenchmark(d.report);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let closedByEffect = false;

    const connect = () => {
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      ws = new WebSocket(`${proto}//${window.location.host}/ws/telemetry`);
      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => {
        setWsConnected(false);
        if (!closedByEffect) setTimeout(connect, 1500);
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === "tick" && msg.data) {
            setState(msg.data);
          }
        } catch {
          // ignore malformed messages
        }
      };
    };

    connect();
    return () => {
      closedByEffect = true;
      ws?.close();
    };
  }, []);

  const handleControl = useCallback(
    async (
      action:
        | "play"
        | "pause"
        | "step"
        | "reset"
        | "set_defense"
        | "set_flisr"
        | "set_speed"
        | "restore_breakers",
      extra?: { defense_armed?: boolean; flisr_enabled?: boolean; speed_hz?: number }
    ) => {
      try {
        const res = await fetch("/api/sim/control", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, ...extra }),
        });
        if (!res.ok) {
          showToast(
            res.status === 422
              ? "Action rejected (422) — restart backend with --reload"
              : `Action failed (${res.status})`,
            "error"
          );
          return;
        }
        setState(await res.json());
        if (action === "set_speed" && extra?.speed_hz !== undefined) {
          showToast(`Speed set to ${extra.speed_hz}×`);
        } else if (action === "pause") {
          showToast("Simulation paused", "warn");
        } else if (action === "play") {
          showToast("Simulation resumed");
        } else if (action === "step") {
          showToast("Advanced 1 step");
        } else if (action === "reset") {
          showToast("Simulation restarted");
        } else if (action === "set_defense") {
          showToast(
            extra?.defense_armed ? "Protection turned ON" : "Protection turned OFF (test mode)",
            extra?.defense_armed ? "ok" : "warn"
          );
        } else if (action === "set_flisr") {
          showToast(
            extra?.flisr_enabled ? "Auto-Backup enabled" : "Auto-Backup disabled",
            extra?.flisr_enabled ? "ok" : "warn"
          );
        } else if (action === "restore_breakers") {
          showToast("Power restored to all lines");
        }
      } catch {
        showToast("Backend unreachable on port 8000", "error");
      }
    },
    [showToast]
  );

  const handleBreakerCommand = useCallback(
    async (breakerId: string, command: "OPEN" | "CLOSE", maintenanceAuthorized: boolean) => {
      try {
        const res = await fetch("/api/sim/breaker", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            breaker_id: breakerId,
            command,
            maintenance_authorized: maintenanceAuthorized,
            operator_id: maintenanceAuthorized ? "chisinau-dispatcher" : "rogue-ssh-user",
            source_host: maintenanceAuthorized ? "ot-scada-hmi" : "compromised-eng-ws",
          }),
        });
        if (!res.ok) {
          showToast(`Switch command failed (${res.status})`, "error");
          return;
        }
        setState(await res.json());
        showToast(
          maintenanceAuthorized
            ? `${command === "CLOSE" ? "Restored" : "Switched off"} line ${breakerId.replace("CB_", "")}`
            : `Tested hacker cut on ${breakerId.replace("CB_", "")}`,
          maintenanceAuthorized ? "ok" : "warn"
        );
      } catch {
        showToast("Backend unreachable on port 8000", "error");
      }
    },
    [showToast]
  );

  const handleTriggerAttack = useCallback(
    async (kind: string) => {
      try {
        const res = await fetch("/api/attacks/trigger", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind }),
        });
        if (!res.ok) {
          showToast(`Attack trigger failed (${res.status})`, "error");
          return;
        }
        const data = await res.json();
        if (data.state) setState(data.state);
        if (kind === "CLEAR") {
          showToast("Test attack stopped");
        } else {
          showToast("Test attack started", "warn");
        }
      } catch {
        showToast("Backend unreachable on port 8000", "error");
      }
    },
    [showToast]
  );

  const handleCyberAction = useCallback(
    async (
      action: "start_intrusion" | "step" | "isolate_node" | "reset" | "set_soar",
      nodeId?: string,
      opts?: { profile?: string; soarAutoIsolate?: boolean }
    ) => {
      try {
        const res = await fetch("/api/cyber/action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            node_id: nodeId,
            profile: opts?.profile ?? "industroyer_apt",
            soar_auto_isolate: opts?.soarAutoIsolate,
          }),
        });
        if (!res.ok) {
          showToast(`Action failed (${res.status})`, "error");
          return;
        }
        setState(await res.json());
        if (action === "start_intrusion") showToast("Hack simulation started", "warn");
        else if (action === "isolate_node") showToast(`Disconnected ${nodeId}`);
        else if (action === "set_soar")
          showToast(`Auto-isolation ${opts?.soarAutoIsolate ? "ON" : "OFF"}`);
        else if (action === "reset") showToast("Hacker path reset");
      } catch {
        showToast("Backend unreachable on port 8000", "error");
      }
    },
    [showToast]
  );

  const handleRunBenchmark = useCallback(async (seed = 2026) => {
    setBenchmarkRunning(true);
    try {
      const res = await fetch("/api/benchmark/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seed }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.report) setBenchmark(data.report);
        showToast("Full test suite finished", "ok");
      } else if (res.status === 409) {
        showToast("A test run is already in progress. Results will appear when it finishes.", "warn");
      } else {
        // Don't fail silently: a 504 here previously looked like nothing happened
        showToast(`Test suite request failed (HTTP ${res.status}). Reload to load the latest report.`, "error");
      }
    } catch {
      showToast("Backend unreachable while running the test suite", "error");
    } finally {
      setBenchmarkRunning(false);
    }
  }, [showToast]);

  const alertCount = state?.alerts.length ?? 0;
  const cyberActive = state?.cyber.intrusion_active ?? false;
  const kpis = state?.kpis;
  const det = state?.detection;
  const blockedNow = det?.command_decisions.filter((d) => d.decision === "BLOCK") ?? [];

  const isStaleBackend = state !== null && state.speed_hz === undefined;

  const navItems: { id: TabId; label: string; icon: typeof LayoutGrid; badge?: number; pulse?: boolean }[] = [
    { id: "scada", label: "Live Power Grid", icon: LayoutGrid },
    { id: "cyber", label: "Hacker Path", icon: Network, pulse: cyberActive },
    { id: "benchmark", label: "Before vs After", icon: Award },
    { id: "forensics", label: "Activity Log", icon: Radio, badge: alertCount },
  ];

  const PITCH_ACTS = [
    {
      title: "1. Normal City Power",
      caption:
        "Electricity flows from the main grid to the Hospital, City, and Solar Park. Everything is healthy.",
    },
    {
      title: "2. Cyber Attack — Blocked!",
      caption:
        "A hacker freezes the operator screen and tries to cut Hospital power. GridShield catches the fake data and blocks the switch.",
    },
    {
      title: "3. Same Attack — Protection OFF",
      caption:
        "Now protection is turned OFF. Watch the Hospital lose power (red) while Auto-Backup tries to reroute electricity.",
    },
    {
      title: "4. Power Restored — Compare Results",
      caption:
        "All power is restored. Open Before vs After to see a side-by-side replay of power saved.",
    },
  ];

  const runPitchAct = async (stepIdx: number) => {
    setTab("scada");
    setPitchStep(stepIdx);
    if (stepIdx === 0) {
      await handleControl("set_defense", { defense_armed: true });
      await handleControl("set_flisr", { flisr_enabled: true });
      await handleTriggerAttack("CLEAR");
      await handleControl("restore_breakers");
    } else if (stepIdx === 1) {
      await handleControl("set_defense", { defense_armed: true });
      await handleTriggerAttack("COORDINATED_BLIND_TRIP");
    } else if (stepIdx === 2) {
      await handleControl("set_defense", { defense_armed: false });
      await handleControl("set_flisr", { flisr_enabled: true });
      await handleTriggerAttack("ROGUE_BREAKER_CMD");
    } else if (stepIdx === 3) {
      await handleControl("set_defense", { defense_armed: true });
      await handleTriggerAttack("CLEAR");
      await handleControl("restore_breakers");
    }
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[var(--bg-canvas)] text-[var(--ink-1)]">
      {/* Clean Navigation Sidebar */}
      <aside className="lg:w-56 shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--border-subtle)] bg-[var(--bg-rail)] px-3.5 py-3 lg:py-5 flex lg:flex-col justify-between gap-4 z-30">
        <div className="flex lg:flex-col items-center lg:items-stretch gap-4 w-full">
          {/* Brand */}
          <div className="flex items-center gap-2.5 px-1 shrink-0">
            <div
              className="h-8 w-8 rounded-lg bg-[var(--ink-1)] text-[var(--bg-card)] flex items-center justify-center shrink-0"
              title="GridShield"
            >
              <div className="grid grid-cols-3 gap-0.5">
                {Array.from({ length: 9 }).map((_, idx) => (
                  <span
                    key={idx}
                    className={`h-1 w-1 rounded-[1px] ${
                      idx % 2 === 0 ? "bg-[var(--bg-card)]" : "bg-emerald-500"
                    }`}
                  />
                ))}
              </div>
            </div>
            <div className="hidden sm:block min-w-0">
              <div className="text-sm font-bold tracking-tight text-[var(--ink-1)] leading-tight truncate">
                GridShield
              </div>
              <div className="text-[10px] text-[var(--ink-3)] truncate">
                Smart Grid Defense
              </div>
            </div>
          </div>

          <div className="hidden lg:block px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
            Menu
          </div>

          <nav className="flex lg:flex-col items-center lg:items-stretch gap-1 overflow-x-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  title={item.label}
                  className={`relative px-3 py-2 rounded-lg flex items-center gap-2.5 text-xs transition cursor-pointer shrink-0 ${
                    active
                      ? "bg-zinc-900/[0.06] dark:bg-white/[0.07] text-[var(--ink-1)] font-semibold"
                      : "text-[var(--ink-2)] hover:text-[var(--ink-1)] hover:bg-black/[0.03] dark:hover:bg-white/[0.04] font-medium"
                  }`}
                >
                  {active && (
                    <span className="hidden lg:block absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-r bg-emerald-600 dark:bg-emerald-500" />
                  )}
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? "text-[var(--ink-1)]" : "text-[var(--ink-3)]"
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                  {item.pulse && (
                    <span className="ml-auto h-2 w-2 rounded-full bg-red-500 shrink-0" />
                  )}
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="ml-auto min-w-[20px] h-5 px-1.5 rounded-md bg-[var(--bg-pill)] border border-[var(--border-subtle)] text-[var(--ink-1)] text-[10px] font-mono font-semibold flex items-center justify-center shrink-0">
                      {item.badge > 99 ? "99+" : item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="hidden lg:block pt-3 border-t border-[var(--border-subtle)] px-2 text-[10.5px] text-[var(--ink-3)] leading-relaxed">
          Chisinau-Est 110/10 kV Synthetic Grid Testbed
        </div>
      </aside>

      {/* Main Operations Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        <HeaderBar
          state={state}
          wsConnected={wsConnected}
          isDark={isDark}
          onToggleTheme={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
          onControl={handleControl}
        />

        {/* Page Title Row + Single Guided Demo Button */}
        <div className="px-4 lg:px-6 pt-4 pb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl lg:text-2xl font-bold tracking-tight text-[var(--ink-1)]">
              {TAB_TITLES[tab].title}
            </h1>
            <p className="text-xs text-[var(--ink-3)] mt-0.5">{TAB_TITLES[tab].subtitle}</p>
          </div>
          <button
            onClick={() => (pitchStep === null ? runPitchAct(0) : setPitchStep(null))}
            className="soc-btn-forest px-3.5 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition"
            title="Walk through a 4-step live demonstration"
          >
            <Play className="h-3.5 w-3.5" />
            {pitchStep === null ? "Start Guided Demo" : "Exit Demo"}
          </button>
        </div>

        <main className="flex-1 px-4 lg:px-6 pb-6 space-y-4 max-w-[1640px] w-full mx-auto">
          {isStaleBackend && !dismissedStaleBanner && (
            <div className="rounded-lg border border-amber-500/35 bg-amber-500/[0.08] px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-200">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  Backend server needs a restart to enable all controls — run{" "}
                  <code className="font-mono px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10">
                    uv run uvicorn src.api.app:app --host 0.0.0.0 --port 8000 --reload
                  </code>
                </span>
              </div>
              <button
                onClick={() => setDismissedStaleBanner(true)}
                className="p-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                title="Dismiss notice"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {tab === "scada" && (
            <>
              {pitchStep !== null && (
                <div className="soc-card px-4 py-3 border-emerald-700/35 bg-emerald-700/[0.05] flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-700/15">
                        STEP {pitchStep + 1} / {PITCH_ACTS.length}
                      </span>
                      <span>{PITCH_ACTS[pitchStep].title}</span>
                    </div>
                    <p className="text-xs text-[var(--ink-2)] mt-0.5">
                      {PITCH_ACTS[pitchStep].caption}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-xs shrink-0">
                    {pitchStep < PITCH_ACTS.length - 1 ? (
                      <button
                        onClick={() => runPitchAct(pitchStep + 1)}
                        className="soc-btn-forest px-3 py-1.5 rounded-lg font-medium flex items-center gap-1 cursor-pointer"
                      >
                        Next Step <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <button
                        onClick={() => {
                          setPitchStep(null);
                          setTab("benchmark");
                        }}
                        className="soc-btn-forest px-3 py-1.5 rounded-lg font-medium flex items-center gap-1 cursor-pointer"
                      >
                        Open Before vs After <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      onClick={() => setPitchStep(null)}
                      className="soc-btn-outline px-2.5 py-1.5 rounded-lg cursor-pointer"
                    >
                      Exit
                    </button>
                  </div>
                </div>
              )}

              {(det?.is_alert || blockedNow.length > 0) && (
                <div className="rounded-lg border border-red-500/35 border-l-[3px] border-l-red-600 bg-[var(--bg-card)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-[var(--ink-1)] min-w-0">
                    <ShieldAlert className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0" />
                    <span className="font-semibold text-red-700 dark:text-red-400 shrink-0">
                      {(det?.predicted_attack && ATTACK_META[det.predicted_attack]?.title) || "Security Alert"}:
                    </span>
                    <span className="text-[var(--ink-2)] truncate">
                      {det?.evidence[0]
                        ? humanizeEvidence(det.evidence[0])
                        : "Suspicious sensor or switch activity detected."}
                    </span>
                  </div>
                  <button
                    onClick={() => setTab("forensics")}
                    className="text-[var(--ink-1)] hover:underline font-semibold cursor-pointer shrink-0"
                  >
                    See Activity Log →
                  </button>
                </div>
              )}

              {/* Spacious 2-Column Layout (8 Main + 4 Sidebar) */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
                <div className="xl:col-span-8 space-y-4">
                  <SingleLineDiagram
                    topology={topology}
                    state={state}
                    isDark={isDark}
                    onBreakerCommand={handleBreakerCommand}
                  />

                  {/* Clean 3-Card Summary Row */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="soc-card p-4">
                      <div className="flex items-center justify-between text-[11px] text-[var(--ink-2)] font-medium">
                        <span>Power Delivered</span>
                        <span className="h-2 w-2 rounded-full bg-emerald-600" />
                      </div>
                      <div className="text-2xl font-bold text-[var(--ink-1)] mt-1.5 tabular-nums">
                        {kpis ? kpis.total_served_mw.toFixed(1) : "--"}
                        <span className="text-xs text-[var(--ink-3)] font-medium ml-1">MW</span>
                      </div>
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-1 font-mono">
                        Solar +{kpis ? kpis.pv_gen_mw.toFixed(2) : "0.00"} MW
                      </div>
                    </div>

                    <div className="soc-card p-4">
                      <div className="flex items-center justify-between text-[11px] text-[var(--ink-2)] font-medium">
                        <span>Power Lost</span>
                        {(kpis?.cumulative_mwh_shed ?? 0) > 0.01 && (
                          <span className="h-2 w-2 rounded-full bg-red-500" />
                        )}
                      </div>
                      <div
                        className={`text-2xl font-bold mt-1.5 tabular-nums ${
                          (kpis?.cumulative_mwh_shed ?? 0) > 0.01
                            ? "text-red-600 dark:text-red-400"
                            : "text-[var(--ink-1)]"
                        }`}
                      >
                        {kpis ? kpis.cumulative_mwh_shed.toFixed(2) : "0.00"}
                        <span className="text-xs text-[var(--ink-3)] font-medium ml-1">MWh</span>
                      </div>
                      <div className="text-[11px] text-[var(--ink-3)] mt-1">
                        {(kpis?.unsupplied_mw ?? 0) > 0.05
                          ? `${kpis?.unsupplied_mw.toFixed(2)} MW outage now`
                          : "All buildings powered"}
                      </div>
                    </div>

                    <div className="soc-card p-4">
                      <div className="text-[11px] text-[var(--ink-2)] font-medium">
                        Attacks Blocked
                      </div>
                      <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1.5 tabular-nums">
                        {kpis?.blocked_commands_total ?? 0}
                      </div>
                      <div className="text-[11px] text-[var(--ink-3)] mt-1 font-mono">
                        {kpis ? kpis.estimated_mwh_saved.toFixed(1) : "0.0"} MWh saved
                        {(kpis?.flisr_mwh_saved ?? 0) > 0
                          ? ` (+${kpis?.flisr_mwh_saved?.toFixed(1)} backup)`
                          : ""}
                      </div>
                    </div>
                  </div>

                  <TelemetryCharts state={state} topology={topology} isDark={isDark} />
                </div>

                <div className="xl:col-span-4 space-y-4">
                  <GridHealthPanel state={state} isDark={isDark} />
                  <AttackControlPanel state={state} isDark={isDark} onTrigger={handleTriggerAttack} />
                </div>
              </div>
            </>
          )}

          {tab === "cyber" && (
            <CyberKillChainView
              state={state}
              isDark={isDark}
              onCyberAction={handleCyberAction}
              onJumpToScada={() => setTab("scada")}
            />
          )}

          {tab === "benchmark" && (
            <BenchmarkView
              report={benchmark}
              running={benchmarkRunning}
              isDark={isDark}
              onRunBenchmark={handleRunBenchmark}
            />
          )}

          {tab === "forensics" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Iec104Inspector state={state} />
              <AlertsLogView state={state} />
            </div>
          )}
        </main>

        <footer className="border-t border-[var(--border-subtle)] px-4 lg:px-6 py-2.5 text-[11px] text-[var(--ink-3)]">
          <div className="max-w-[1640px] mx-auto flex flex-wrap items-center justify-between gap-2">
            <span>
              {topology?.disclaimer ??
                "Simulated city power grid for cybersecurity testing. No real utility equipment is connected."}
            </span>
            <span className="font-mono">
              {wsConnected ? "Live" : "Reconnecting"} · {state?.speed_hz ?? 1}×
            </span>
          </div>
        </footer>
      </div>

      {/* Action Feedback Toast */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-3.5 py-2.5 rounded-xl border shadow-lg text-xs font-medium flex items-center gap-2 transition-all ${
            toast.tone === "error"
              ? "bg-red-50 dark:bg-[#1f1215] border-red-500/40 text-red-700 dark:text-red-300"
              : toast.tone === "warn"
              ? "bg-amber-50 dark:bg-[#1e1910] border-amber-500/40 text-amber-800 dark:text-amber-300"
              : "bg-[var(--bg-card)] border-emerald-700/35 text-emerald-800 dark:text-emerald-300"
          }`}
        >
          {toast.tone === "error" ? (
            <AlertTriangle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0" />
          ) : toast.tone === "warn" ? (
            <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
          )}
          <span>{toast.text}</span>
          <button
            onClick={() => setToast(null)}
            className="ml-1 opacity-70 hover:opacity-100 cursor-pointer"
            title="Dismiss"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

export default App;
