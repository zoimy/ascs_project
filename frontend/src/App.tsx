import { useCallback, useEffect, useState } from "react";
import { Award, LayoutGrid, Network, Radio, ShieldAlert, ShieldCheck, Wrench } from "lucide-react";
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
  const [topology, setTopology] = useState<TopologyData | null>(null);
  const [state, setState] = useState<TwinState | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [benchmark, setBenchmark] = useState<BenchmarkReport | null>(null);
  const [benchmarkRunning, setBenchmarkRunning] = useState(false);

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
      const res = await fetch("/api/sim/control", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      if (res.ok) setState(await res.json());
    },
    []
  );

  const handleBreakerCommand = useCallback(
    async (breakerId: string, command: "OPEN" | "CLOSE", maintenanceAuthorized: boolean) => {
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
      if (res.ok) setState(await res.json());
    },
    []
  );

  const handleTriggerAttack = useCallback(async (kind: string) => {
    const res = await fetch("/api/attacks/trigger", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.state) setState(data.state);
    }
  }, []);

  const handleCyberAction = useCallback(
    async (
      action: "start_intrusion" | "step" | "isolate_node" | "reset",
      nodeId?: string
    ) => {
      const res = await fetch("/api/cyber/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, node_id: nodeId }),
      });
      if (res.ok) setState(await res.json());
    },
    []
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

  const navItems: { id: TabId; label: string; icon: typeof LayoutGrid; badge?: number; pulse?: boolean }[] = [
    { id: "scada", label: "Grid Ops", icon: LayoutGrid },
    { id: "cyber", label: "Kill Chain", icon: Network, pulse: cyberActive },
    { id: "benchmark", label: "Benchmark", icon: Award },
    { id: "forensics", label: "Forensics", icon: Radio, badge: alertCount },
  ];

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#09090b]">
      {/* Left Vertical Carbon Icon Rail */}
      <aside className="lg:w-16 shrink-0 border-b lg:border-b-0 lg:border-r border-[#1c1e24] bg-[#0b0c0f] px-3 py-2.5 lg:py-4 flex lg:flex-col items-center justify-between gap-4 z-30">
        <div
          className="h-9 w-9 rounded-lg bg-[#16181e] border border-[#272a34] flex items-center justify-center shrink-0"
          title="Catch the False Breaker"
        >
          <div className="grid grid-cols-3 gap-0.5">
            {Array.from({ length: 9 }).map((_, idx) => (
              <span
                key={idx}
                className={`h-1.5 w-1.5 rounded-[1px] ${
                  idx % 2 === 0 ? "bg-zinc-200" : "bg-blue-500/70"
                }`}
              />
            ))}
          </div>
        </div>

        <nav className="flex lg:flex-col items-center gap-2">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                title={item.label}
                className={`relative h-10 w-10 rounded-lg flex items-center justify-center transition cursor-pointer ${
                  active
                    ? "bg-[#1a1d24] border border-[#323642] text-zinc-100"
                    : "text-zinc-500 hover:text-zinc-200 hover:bg-[#14161b] border border-transparent"
                }`}
              >
                {active && (
                  <span className="hidden lg:block absolute -left-3 top-2 bottom-2 w-0.5 rounded-r bg-blue-500" />
                )}
                <Icon className="h-[18px] w-[18px]" />
                {item.pulse && (
                  <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-red-500" />
                )}
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[9px] font-mono font-bold flex items-center justify-center">
                    {item.badge > 99 ? "99+" : item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="hidden lg:flex flex-col items-center gap-2">
          <button
            onClick={() => handleControl("set_defense", { defense_armed: !armed })}
            title={armed ? "Defense Armed (click to bypass)" : "Defense Bypassed (click to arm)"}
            className={`h-9 w-9 rounded-lg flex items-center justify-center border cursor-pointer transition ${
              armed
                ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-400"
                : "border-red-500/40 bg-red-500/12 text-red-400"
            }`}
          >
            {armed ? <ShieldCheck className="h-4 w-4" /> : <ShieldAlert className="h-4 w-4" />}
          </button>
          <button
            onClick={() => handleControl("restore_breakers")}
            title="Restore all breakers"
            className="h-9 w-9 rounded-lg flex items-center justify-center border border-[#23262f] bg-[#141519] text-zinc-400 hover:text-zinc-200 cursor-pointer transition"
          >
            <Wrench className="h-4 w-4" />
          </button>
        </div>
      </aside>

      {/* Main Operations Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        <HeaderBar state={state} wsConnected={wsConnected} onControl={handleControl} />

        {/* Page Title Row */}
        <div className="px-4 lg:px-6 pt-4 pb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl lg:text-2xl font-semibold tracking-tight text-zinc-100">
              {TAB_TITLES[tab].title}
            </h1>
            <p className="text-xs text-zinc-400 mt-0.5">{TAB_TITLES[tab].subtitle}</p>
          </div>
          <div className="text-[11px] font-mono text-zinc-500">
            Catch the False Breaker · Synthetic Moldova-like Testbed
          </div>
        </div>

        <main className="flex-1 px-4 lg:px-6 pb-6 space-y-4 max-w-[1640px] w-full mx-auto">
          {tab === "scada" && (
            <>
              {(det?.is_alert || blockedNow.length > 0) && (
                <div className="rounded-lg border border-red-500/35 bg-red-500/[0.08] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-red-200">
                    <ShieldAlert className="h-4 w-4 text-red-400 shrink-0" />
                    <span className="font-semibold font-mono">{det?.predicted_attack}</span>
                    <span className="text-red-200/80">
                      — {det?.evidence[0] ?? "Physical state-estimation invariant violated"}
                    </span>
                  </div>
                  <button
                    onClick={() => setTab("forensics")}
                    className="text-blue-400 hover:text-blue-300 font-medium cursor-pointer"
                  >
                    Open Forensics →
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
                <div className="xl:col-span-3">
                  <GridHealthPanel state={state} />
                </div>

                <div className="xl:col-span-6 space-y-4">
                  <SingleLineDiagram
                    topology={topology}
                    state={state}
                    onBreakerCommand={handleBreakerCommand}
                  />

                  {/* Clean 4-Column KPI Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="soc-card p-3.5">
                      <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                        <span className="h-2 w-2 rounded-sm bg-emerald-500" /> Load Served
                      </div>
                      <div className="text-2xl font-medium text-zinc-100 mt-1.5 tabular-nums">
                        {kpis ? kpis.total_served_mw.toFixed(1) : "--"}
                        <span className="text-xs text-zinc-500 ml-1">MW</span>
                      </div>
                      <div className="text-[10px] text-zinc-500 mt-0.5">
                        Solar PV +{kpis ? kpis.pv_gen_mw.toFixed(2) : "0.00"} MW
                      </div>
                    </div>

                    <div className="soc-card p-3.5">
                      <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                        <span className="h-2 w-2 rounded-sm bg-red-500" /> Energy Shed
                      </div>
                      <div
                        className={`text-2xl font-medium mt-1.5 tabular-nums ${
                          (kpis?.cumulative_mwh_shed ?? 0) > 0.01 ? "text-red-400" : "text-zinc-100"
                        }`}
                      >
                        {kpis ? kpis.cumulative_mwh_shed.toFixed(2) : "0.00"}
                        <span className="text-xs text-zinc-500 ml-1">MWh</span>
                      </div>
                      <div className="text-[10px] text-zinc-500 mt-0.5">
                        Now {kpis ? kpis.unsupplied_mw.toFixed(2) : "0.00"} MW lost
                      </div>
                    </div>

                    <div className="soc-card p-3.5">
                      <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                        <span className="h-2 w-2 rounded-sm bg-blue-500" /> Energy Saved
                      </div>
                      <div className="text-2xl font-medium text-emerald-400 mt-1.5 tabular-nums">
                        {kpis ? kpis.estimated_mwh_saved.toFixed(1) : "0.0"}
                        <span className="text-xs text-zinc-500 ml-1">MWh</span>
                      </div>
                      <div className="text-[10px] text-zinc-500 mt-0.5">
                        {kpis?.blocked_commands_total ?? 0} rogue trips blocked
                      </div>
                    </div>

                    <div className="soc-card p-3.5">
                      <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                        <span className="h-2 w-2 rounded-sm bg-amber-500" /> Max Residual
                      </div>
                      <div className="text-2xl font-medium text-zinc-100 mt-1.5 tabular-nums">
                        {det ? det.max_z_score.toFixed(2) : "0.00"}
                        <span className="text-xs text-zinc-500 ml-1">σ</span>
                      </div>
                      <div className="text-[10px] text-zinc-500 mt-0.5">
                        KCL {det ? det.max_kcl_mw.toFixed(3) : "0.000"} MW
                      </div>
                    </div>
                  </div>

                  <TelemetryCharts state={state} topology={topology} />
                </div>

                <div className="xl:col-span-3">
                  <AttackControlPanel state={state} onTrigger={handleTriggerAttack} />
                </div>
              </div>
            </>
          )}

          {tab === "cyber" && (
            <CyberKillChainView
              state={state}
              onCyberAction={handleCyberAction}
              onJumpToScada={() => setTab("scada")}
            />
          )}

          {tab === "benchmark" && (
            <BenchmarkView
              report={benchmark}
              running={benchmarkRunning}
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

        <footer className="border-t border-[#1c1e24] px-4 lg:px-6 py-2.5 text-[11px] text-zinc-500">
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
    </div>
  );
}

export default App;
