import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  HelpCircle,
  LayoutGrid,
  Network,
  Radio,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Wrench,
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

type TabId = "scada" | "cyber" | "benchmark" | "forensics";

const TAB_TITLES: Record<TabId, { title: string; subtitle: string }> = {
  scada: {
    title: "OT/SCADA Grid Defense",
    subtitle: "Monitor feeder physics, intercept spoofed telemetry, and block false breaker commands.",
  },
  cyber: {
    title: "IT → OT Kill Chain",
    subtitle: "Purdue-model lateral movement simulation with MITRE ICS telemetry and SOC containment.",
  },
  benchmark: {
    title: "Sealed Judging Benchmark",
    subtitle: "Paired A/B evaluation across hidden attacks vs clean-trained physics + ML defense.",
  },
  forensics: {
    title: "IEC-104 & Forensics",
    subtitle: "Live JSON ASDU stream inspector and physics residual evidence log.",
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
  const [showGuide, setShowGuide] = useState<boolean>(() => {
    try {
      return localStorage.getItem("scada-show-guide") !== "false";
    } catch {
      return true;
    }
  });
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

  const toggleGuide = useCallback((next: boolean) => {
    setShowGuide(next);
    try {
      localStorage.setItem("scada-show-guide", next ? "true" : "false");
    } catch {
      // ignore storage errors
    }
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
        | "set_speed"
        | "restore_breakers",
      extra?: { defense_armed?: boolean; speed_hz?: number }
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
              : `Control failed (${res.status})`,
            "error"
          );
          return;
        }
        setState(await res.json());
        if (action === "set_speed" && extra?.speed_hz !== undefined) {
          showToast(`Simulation speed set to ${extra.speed_hz}×`);
        } else if (action === "pause") {
          showToast("Simulation paused", "warn");
        } else if (action === "play") {
          showToast("Simulation resumed");
        } else if (action === "step") {
          showToast("Advanced simulation by 1 tick");
        } else if (action === "reset") {
          showToast("Simulation reset to tick #1");
        } else if (action === "set_defense") {
          showToast(
            extra?.defense_armed ? "Defense Armed — Physics Guard active" : "Defense Bypassed — test mode",
            extra?.defense_armed ? "ok" : "warn"
          );
        } else if (action === "restore_breakers") {
          showToast("All feeder breakers restored");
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
          showToast(`Breaker command failed (${res.status})`, "error");
          return;
        }
        setState(await res.json());
        showToast(
          `${maintenanceAuthorized ? "Authorized" : "Rogue"} ${command} sent to ${breakerId}`,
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
          showToast(`Scenario trigger failed (${res.status})`, "error");
          return;
        }
        const data = await res.json();
        if (data.state) setState(data.state);
        if (kind === "CLEAR") {
          showToast("Active scenarios cleared");
        } else {
          showToast(`Injected ${kind.replace(/_/g, " ")}`, "warn");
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
          showToast(`Kill-chain action failed (${res.status})`, "error");
          return;
        }
        setState(await res.json());
        if (action === "start_intrusion") showToast(`Kill chain intrusion started (${opts?.profile ?? "industroyer_apt"})`, "warn");
        else if (action === "isolate_node") showToast(`Isolated node ${nodeId}`);
        else if (action === "set_soar") showToast(`SOAR auto-isolation ${opts?.soarAutoIsolate ? "enabled" : "disabled"}`);
        else if (action === "reset") showToast("Kill chain reset");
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
      }
    } finally {
      setBenchmarkRunning(false);
    }
  }, []);

  const alertCount = state?.alerts.length ?? 0;
  const cyberActive = state?.cyber.intrusion_active ?? false;
  const armed = state?.defense_armed ?? true;
  const kpis = state?.kpis;
  const det = state?.detection;
  const blockedNow = det?.command_decisions.filter((d) => d.decision === "BLOCK") ?? [];

  const isStaleBackend = state !== null && state.speed_hz === undefined;

  const navItems: { id: TabId; label: string; icon: typeof LayoutGrid; badge?: number; pulse?: boolean }[] = [
    { id: "scada", label: "Grid Operations", icon: LayoutGrid },
    { id: "cyber", label: "IT → OT Kill Chain", icon: Network, pulse: cyberActive },
    { id: "benchmark", label: "Judging Benchmark", icon: Award },
    { id: "forensics", label: "IEC-104 Forensics", icon: Radio, badge: alertCount },
  ];

  const runDemoStep1 = async () => {
    await handleControl("set_defense", { defense_armed: true });
    await handleTriggerAttack("COORDINATED_BLIND_TRIP");
  };

  const runDemoStep2 = async () => {
    await handleControl("set_defense", { defense_armed: false });
    await handleTriggerAttack("ROGUE_BREAKER_CMD");
  };

  const runDemoStep3 = async () => {
    await handleControl("set_defense", { defense_armed: true });
    await handleTriggerAttack("CLEAR");
    await handleControl("restore_breakers");
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[var(--bg-canvas)] text-[var(--ink-1)]">
      {/* Donezo-Style Labeled Navigation Sidebar */}
      <aside className="lg:w-56 shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--border-subtle)] bg-[var(--bg-rail)] px-3.5 py-3 lg:py-5 flex lg:flex-col justify-between gap-4 z-30">
        <div className="flex lg:flex-col items-center lg:items-stretch gap-4 w-full">
          {/* Brand */}
          <div className="flex items-center gap-2.5 px-1 shrink-0">
            <div
              className="h-9 w-9 rounded-full bg-emerald-800 dark:bg-[#16181e] border border-emerald-900/30 dark:border-[#272a34] flex items-center justify-center shrink-0 shadow-xs"
              title="Catch the False Breaker"
            >
              <div className="grid grid-cols-3 gap-0.5">
                {Array.from({ length: 9 }).map((_, idx) => (
                  <span
                    key={idx}
                    className={`h-1.5 w-1.5 rounded-[1px] ${
                      idx % 2 === 0 ? "bg-white" : "bg-emerald-300/80"
                    }`}
                  />
                ))}
              </div>
            </div>
            <div className="hidden sm:block min-w-0">
              <div className="text-sm font-bold tracking-tight text-[var(--ink-1)] leading-tight truncate">
                FalseBreaker
              </div>
              <div className="text-[10px] font-mono text-[var(--ink-3)] truncate">
                OT/SCADA Twin
              </div>
            </div>
          </div>

          <div className="hidden lg:block px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
            Menu
          </div>

          <nav className="flex lg:flex-col items-center lg:items-stretch gap-1.5 overflow-x-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  title={item.label}
                  className={`relative px-3 py-2.5 rounded-xl flex items-center gap-2.5 text-xs font-medium transition cursor-pointer shrink-0 ${
                    active
                      ? "bg-emerald-800/10 dark:bg-[#1a1d24] border border-emerald-800/25 dark:border-[#323642] text-emerald-900 dark:text-zinc-100 font-semibold"
                      : "text-[var(--ink-2)] hover:text-[var(--ink-1)] hover:bg-black/[0.04] dark:hover:bg-white/[0.04] border border-transparent"
                  }`}
                >
                  {active && (
                    <span className="hidden lg:block absolute -left-3.5 top-2 bottom-2 w-1 rounded-r bg-emerald-700 dark:bg-emerald-500" />
                  )}
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? "text-emerald-700 dark:text-emerald-400" : "text-[var(--ink-3)]"
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                  {item.pulse && (
                    <span className="ml-auto h-2 w-2 rounded-full bg-red-500 shrink-0" />
                  )}
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="ml-auto min-w-[20px] h-5 px-1.5 rounded-full bg-emerald-800 dark:bg-red-500 text-white text-[10px] font-mono font-bold flex items-center justify-center shrink-0">
                      {item.badge > 99 ? "99+" : item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="hidden lg:flex flex-col gap-1.5 pt-3 border-t border-[var(--border-subtle)]">
          <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
            Controls
          </div>
          <button
            onClick={() => handleControl("set_defense", { defense_armed: !armed })}
            className={`px-3 py-2 rounded-xl flex items-center gap-2.5 text-xs font-medium border cursor-pointer transition ${
              armed
                ? "border-emerald-700/25 bg-emerald-700/10 text-emerald-800 dark:text-emerald-400"
                : "border-red-600/35 bg-red-600/10 text-red-700 dark:text-red-400"
            }`}
          >
            {armed ? <ShieldCheck className="h-4 w-4 shrink-0" /> : <ShieldAlert className="h-4 w-4 shrink-0" />}
            <span className="truncate">{armed ? "Defense Armed" : "Defense Bypassed"}</span>
          </button>
          <button
            onClick={() => handleControl("restore_breakers")}
            className="px-3 py-2 rounded-xl flex items-center gap-2.5 text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--ink-2)] hover:text-[var(--ink-1)] cursor-pointer transition"
          >
            <Wrench className="h-4 w-4 shrink-0 text-[var(--ink-3)]" />
            <span className="truncate">Restore Breakers</span>
          </button>
          <button
            onClick={() => {
              setTab("scada");
              toggleGuide(true);
            }}
            className="px-3 py-2 rounded-xl flex items-center gap-2.5 text-xs font-medium border border-transparent text-[var(--ink-3)] hover:text-[var(--ink-1)] hover:bg-black/[0.04] dark:hover:bg-white/[0.04] cursor-pointer transition"
          >
            <HelpCircle className="h-4 w-4 shrink-0" />
            <span className="truncate">Quick Demo Guide</span>
          </button>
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

        {/* Page Title Row */}
        <div className="px-4 lg:px-6 pt-4 pb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl lg:text-2xl font-bold tracking-tight text-[var(--ink-1)]">
              {TAB_TITLES[tab].title}
            </h1>
            <p className="text-xs text-[var(--ink-3)] mt-0.5">{TAB_TITLES[tab].subtitle}</p>
          </div>
          <div className="text-[11px] font-mono text-[var(--ink-3)]">
            Catch the False Breaker · Synthetic Moldova-like Testbed
          </div>
        </div>

        <main className="flex-1 px-4 lg:px-6 pb-6 space-y-4 max-w-[1640px] w-full mx-auto">
          {isStaleBackend && !dismissedStaleBanner && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/[0.08] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-200">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  Backend server needs a restart to enable Speed controls and Restore Grid — run{" "}
                  <code className="font-mono px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10">
                    uv run uvicorn src.api.app:app --host 0.0.0.0 --port 8000 --reload
                  </code>
                </span>
              </div>
              <button
                onClick={() => setDismissedStaleBanner(true)}
                className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                title="Dismiss notice"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {tab === "scada" && (
            <>
              {showGuide && (
                <div className="soc-card p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <div className="h-8 w-8 rounded-full bg-emerald-700/10 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 flex items-center justify-center shrink-0 mt-0.5">
                      <HelpCircle className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-[var(--ink-1)]">
                        New here? Try a 30-second interactive demo
                      </div>
                      <p className="text-[11px] text-[var(--ink-3)] mt-0.5">
                        Test how Physics Guard catches spoofed telemetry vs what happens when defense is bypassed, or click any <span className="font-mono text-[var(--ink-2)]">CB_*</span> breaker on the mimic.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      onClick={runDemoStep1}
                      title="Watch Physics Guard block a blind trip"
                      className="soc-btn-forest px-3 py-1.5 rounded-full text-[11px] font-medium flex items-center gap-1.5 cursor-pointer transition"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" /> 1. Attack (Protected)
                    </button>
                    <button
                      onClick={runDemoStep2}
                      title="See hospital blackout without defense"
                      className="px-3 py-1.5 rounded-full text-[11px] font-medium flex items-center gap-1.5 border border-red-600/35 bg-red-600/10 text-red-700 dark:text-red-300 hover:bg-red-600/20 cursor-pointer transition"
                    >
                      <ShieldOff className="h-3.5 w-3.5" /> 2. Attack (Unprotected)
                    </button>
                    <button
                      onClick={runDemoStep3}
                      title="Re-arm defense, clear scenarios, and close all breakers"
                      className="soc-btn-outline px-3 py-1.5 rounded-full text-[11px] font-medium flex items-center gap-1.5 cursor-pointer transition"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> 3. Restore &amp; Re-arm
                    </button>
                    <button
                      onClick={() => toggleGuide(false)}
                      className="p-1.5 rounded-full text-[var(--ink-3)] hover:text-[var(--ink-1)] hover:bg-[var(--bg-inset)] cursor-pointer transition"
                      title="Hide quick demo guide"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {(det?.is_alert || blockedNow.length > 0) && (
                <div className="rounded-xl border border-red-500/35 bg-red-500/[0.08] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-red-700 dark:text-red-200">
                    <ShieldAlert className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0" />
                    <span className="font-semibold font-mono">{det?.predicted_attack}</span>
                    <span className="opacity-85">
                      — {det?.evidence[0] ?? "Physical state-estimation invariant violated"}
                    </span>
                  </div>
                  <button
                    onClick={() => setTab("forensics")}
                    className="text-emerald-800 dark:text-emerald-400 hover:underline font-semibold cursor-pointer"
                  >
                    Open Forensics →
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
                <div className="xl:col-span-3">
                  <GridHealthPanel state={state} isDark={isDark} />
                </div>

                <div className="xl:col-span-6 space-y-4">
                  <SingleLineDiagram
                    topology={topology}
                    state={state}
                    isDark={isDark}
                    onBreakerCommand={handleBreakerCommand}
                  />

                  {/* Donezo-Inspired 4-Column KPI Row (Featured Forest Emerald Hero Card + 3 Clean White Cards) */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="soc-card-forest p-4">
                      <div className="flex items-center justify-between text-[11px] text-emerald-100/90 font-medium">
                        <span>Load Served</span>
                        <span className="h-2 w-2 rounded-full bg-emerald-300" />
                      </div>
                      <div className="text-2xl font-bold text-white mt-1.5 tabular-nums">
                        {kpis ? kpis.total_served_mw.toFixed(1) : "--"}
                        <span className="text-xs text-emerald-100/75 font-medium ml-1">MW</span>
                      </div>
                      <div className="text-[10px] text-emerald-100/80 mt-1 font-mono">
                        PV +{kpis ? kpis.pv_gen_mw.toFixed(2) : "0.00"} MW
                      </div>
                    </div>

                    <div className="soc-card p-4">
                      <div className="flex items-center justify-between text-[11px] text-[var(--ink-2)] font-medium">
                        <span>Energy Shed</span>
                        <span className="h-2 w-2 rounded-full bg-red-500" />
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
                      <div className="text-[10px] text-[var(--ink-3)] mt-1 font-mono">
                        Now {kpis ? kpis.unsupplied_mw.toFixed(2) : "0.00"} MW lost
                      </div>
                    </div>

                    <div className="soc-card p-4">
                      <div className="flex items-center justify-between text-[11px] text-[var(--ink-2)] font-medium">
                        <span>Energy Saved</span>
                        <span className="h-2 w-2 rounded-full bg-emerald-600" />
                      </div>
                      <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1.5 tabular-nums">
                        {kpis ? kpis.estimated_mwh_saved.toFixed(1) : "0.0"}
                        <span className="text-xs text-[var(--ink-3)] font-medium ml-1">MWh</span>
                      </div>
                      <div className="text-[10px] text-[var(--ink-3)] mt-1 font-mono">
                        {kpis?.blocked_commands_total ?? 0} trips blocked
                      </div>
                    </div>

                    <div className="soc-card p-4">
                      <div className="flex items-center justify-between text-[11px] text-[var(--ink-2)] font-medium">
                        <span>Max Residual</span>
                        <span className="h-2 w-2 rounded-full bg-amber-500" />
                      </div>
                      <div className="text-2xl font-bold text-[var(--ink-1)] mt-1.5 tabular-nums">
                        {det ? det.max_z_score.toFixed(2) : "0.00"}
                        <span className="text-xs text-[var(--ink-3)] font-medium ml-1">σ</span>
                      </div>
                      <div className="text-[10px] text-[var(--ink-3)] mt-1 font-mono">
                        KCL {det ? det.max_kcl_mw.toFixed(3) : "0.000"} MW
                      </div>
                    </div>
                  </div>

                  <TelemetryCharts state={state} topology={topology} isDark={isDark} />
                </div>

                <div className="xl:col-span-3">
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
                "Synthetic Moldova-like defensive OT/SCADA research testbed. No real utility data or hardware connected."}
            </span>
            <span className="font-mono">
              WS: {wsConnected ? "connected" : "reconnecting"} · Speed: {state?.speed_hz ?? 1}×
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
