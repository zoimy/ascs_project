export interface BusMeta {
  bus_id: string;
  label: string;
  vn_kv: number;
  feeder: string;
  rtu_id: string;
  criticality: string;
  load_name: string | null;
  base_p_mw: number;
  base_q_mvar: number;
  has_pv: boolean;
  pv_peak_mw: number;
  x: number;
  y: number;
}

export interface LineMeta {
  line_id: string;
  from_bus: string;
  to_bus: string;
  breaker_id: string;
  rtu_id: string;
  length_km: number;
  max_i_ka: number;
  normally_closed: boolean;
  label: string;
}

export interface TopologyData {
  name: string;
  disclaimer: string;
  transformers: {
    trafo_id: string;
    hv_bus: string;
    lv_bus: string;
    sn_mva: number;
    label: string;
  }[];
  buses: BusMeta[];
  lines: LineMeta[];
  taxonomy: Record<
    string,
    {
      label: string;
      gridattacksim_class: string;
      mitre_ics: string[];
      cia_impact: string;
      is_cyber_attack: boolean;
      description: string;
    }
  >;
}

export interface BusState {
  bus_id: string;
  rtu_id: string;
  energized: boolean;
  true_vm_pu: number;
  true_vm_kv: number;
  true_p_load_mw: number;
  true_p_gen_mw: number;
  obs_vm_pu: number;
  obs_p_load_mw: number;
  obs_p_gen_mw: number;
}

export interface LineState {
  line_id: string;
  breaker_id: string;
  rtu_id: string;
  from_bus: string;
  to_bus: string;
  true_closed: boolean;
  obs_closed: boolean;
  blocked_recently: boolean;
  true_p_from_mw: number;
  true_q_from_mvar: number;
  true_i_from_ka: number;
  true_loading_percent: number;
  obs_p_from_mw: number;
  obs_q_from_mvar: number;
  obs_i_from_ka: number;
  obs_loading_percent: number;
}

export interface CommandDecision {
  breaker_id: string;
  command: string;
  decision: "ALLOW" | "BLOCK";
  reason: string;
  physical_fault_present: boolean;
  source_host: string;
  operator_id: string;
}

export interface DetectionState {
  is_alert: boolean;
  severity: "normal" | "warning" | "critical";
  confidence: number;
  predicted_attack: string;
  ground_truth_attack: string;
  physics_score: number;
  ml_anomaly_score: number;
  ml_threshold: number;
  chi2_stat: number;
  max_z_score: number;
  max_kcl_mw: number;
  replay_score: number;
  topology_mismatch_count: number;
  wls_converged?: boolean;
  wls_bad_data_detected?: boolean;
  wls_chi2?: number;
  /** z-score of SCADA transformer totals vs the authenticated billing meter */
  trusted_meter_z?: number;
  estimated_buses?: Record<string, { vm_pu: number; p_mw?: number; q_mvar?: number }>;
  detection_latency_ms?: number;
  rtu_latency_ms?: Record<string, number>;
  affected_assets: string[];
  evidence: string[];
  command_decisions: CommandDecision[];
  bus_kcl_mw?: Record<string, number>;
  line_max_z?: Record<string, number>;
}

export interface FlisrEvent {
  tick: number;
  sim_hour: number;
  action: string;
  breaker_id: string;
  restored_mw: number;
  restored_buses: string[];
  reason: string;
}

export interface AblationReport {
  master_seed: number;
  modes: Record<
    string,
    {
      scenario_tpr: number;
      tick_tpr: number;
      fpr: number;
      mean_latency_ticks: number | null;
    }
  >;
  roc_sweep: {
    z_threshold: number;
    tick_tpr: number;
    fpr: number;
  }[];
}

export interface CyberNode {
  node_id: string;
  label: string;
  purdue_level: string;
  subnet: string;
  role: string;
  state: "clean" | "scanned" | "compromised" | "isolated";
  mitre_technique: string;
  x: number;
  y: number;
}

export interface CyberEdge {
  source: string;
  target: string;
  protocol: string;
  mitre_id: string;
}

export interface CyberEvent {
  tick: number;
  step_num: number;
  source: string;
  target: string;
  technique: string;
  outcome: string;
  detail: string;
}

export interface TwinState {
  tick: number;
  sim_hour: number;
  sim_time_str: string;
  running: boolean;
  defense_armed: boolean;
  flisr_enabled?: boolean;
  speed_hz: number;
  mqtt_mode: string;
  mqtt_published_count: number;
  kpis: {
    total_demand_mw: number;
    total_served_mw: number;
    unsupplied_mw: number;
    pv_gen_mw: number;
    trafo_p_mw: number;
    obs_trafo_p_mw: number;
    cumulative_mwh_shed: number;
    estimated_mwh_saved: number;
    blocked_commands_total: number;
    flisr_restorations_total?: number;
    flisr_mwh_saved?: number;
  };
  buses: Record<string, BusState>;
  lines: Record<string, LineState>;
  detection: DetectionState;
  active_scenarios: {
    scenario_id: string;
    name: string;
    attack_type: string;
    remaining_ticks: number;
  }[];
  recent_frames: {
    topic: string;
    payload: Record<string, unknown>;
  }[];
  cyber: {
    intrusion_active: boolean;
    profile: string;
    soar_auto_isolate?: boolean;
    available_profiles?: Record<string, { label: string; description: string }>;
    step_count: number;
    payload_launched: boolean;
    nodes: CyberNode[];
    edges: CyberEdge[];
    events: CyberEvent[];
  };
  history: {
    tick: number;
    sim_hour: number;
    total_demand_mw: number;
    total_served_mw: number;
    unsupplied_mw: number;
    pv_gen_mw: number;
    chi2_stat: number;
    max_z_score: number;
    ml_anomaly_score: number;
    ml_threshold: number;
    replay_score: number;
    is_alert: boolean;
  }[];
  alerts: {
    tick: number;
    sim_hour: number;
    severity: string;
    predicted_attack: string;
    ground_truth_attack: string;
    confidence: number;
    physics_score: number;
    chi2_stat: number;
    affected_assets: string[];
    evidence: string[];
    blocked_commands: CommandDecision[];
  }[];
  flisr_events?: FlisrEvent[];
}

export interface BenchmarkReport {
  generated_at: string;
  master_seed: number;
  sim_dt_minutes: number;
  summary: {
    total_scenarios: number;
    cyber_scenarios: number;
    benign_control_scenarios: number;
    overall_tpr: number;
    overall_fpr: number;
    benign_control_fpr: number;
    precision?: number;
    f1_score?: number;
    classification_accuracy?: number;
    mean_detection_latency_ticks: number | null;
    mean_detection_latency_sim_min: number | null;
    mwh_shed_no_detector: number;
    mwh_shed_with_detector: number;
    mwh_saved: number;
    load_protection_pct: number;
  };
  per_attack_type: Record<
    string,
    {
      scenarios: number;
      scenarios_detected: number;
      scenario_tpr: number;
      tick_tpr: number;
      pre_attack_fpr: number;
      mean_latency_ticks: number | null;
      mean_latency_sim_min: number | null;
      max_latency_ticks: number | null;
      mwh_shed_no_detector: number;
      mwh_shed_with_detector: number;
      mwh_saved: number;
    }
  >;
  scenarios: {
    scenario_id: string;
    name: string;
    attack_type: string;
    is_cyber_attack: boolean;
    detected: boolean;
    detection_latency_ticks: number | null;
    tp_ticks: number;
    fp_ticks: number;
    fn_ticks?: number;
    tn_ticks?: number;
    mwh_shed_no_detector: number;
    mwh_shed_with_detector: number;
    mwh_saved: number;
    blocked_commands: number;
  }[];
}

export interface AbComparisonFrame {
  tick: number;
  sim_time_str: string;
  unprotected: {
    hospital_energized: boolean;
    cb_fa_closed: boolean;
    cb_fb_closed: boolean;
    unsupplied_mw: number;
    total_served_mw: number;
    cumulative_mwh_shed: number;
  };
  protected: {
    hospital_energized: boolean;
    cb_fa_closed: boolean;
    cb_fb_closed: boolean;
    unsupplied_mw: number;
    total_served_mw: number;
    cumulative_mwh_shed: number;
    blocked_commands_total: number;
    is_alert: boolean;
    predicted_attack: string;
  };
  mwh_saved_so_far: number;
}

export interface AbComparisonResult {
  kind: string;
  seed: number;
  ticks: number;
  summary: {
    mwh_shed_unprotected: number;
    mwh_shed_protected: number;
    mwh_saved: number;
    hospital_blackout_ticks_unprotected: number;
    hospital_blackout_ticks_protected: number;
    blocked_commands: number;
  };
  frames: AbComparisonFrame[];
}
