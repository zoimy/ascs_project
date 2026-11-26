export const ASSET_NAMES: Record<string, string> = {
  TRAFO_BANK: "Main Transformers (2×25 MVA)",
  B0_110kV_Moldelectrica: "110 kV Main Grid",
  B1_10kV_Chisinau_Est: "10 kV Substation Bus",
  B2_10kV_Spital_Nod: "Hospital Hub",
  B3_10kV_Spital_Regional: "Regional Hospital",
  B4_10kV_Termoelectrica_Pump: "District Heating",
  B5_10kV_Riscani_Nord: "Riscani Nord",
  B6_10kV_Centru_Comercial: "Shopping Center",
  B7_10kV_Moldtelecom_POP: "Telecom Hub",
  B8_10kV_Zona_Industriala: "Industrial Zone",
  B9_10kV_Depozit_Frigorific: "Cold Storage",
  B10_10kV_Parc_Fotovoltaic: "Solar Park",
  L_FA_HEAD: "Hospital Main Feeder",
  L_FA_HOSP: "Regional Hospital Line",
  L_FA_HEAT: "Heating Plant Line",
  L_FB_HEAD: "City Main Feeder",
  L_FB_COMM: "Commercial Line",
  L_FB_TELECOM: "Telecom Line",
  L_FC_HEAD: "Industrial Main Feeder",
  L_FC_AGRO: "Cold Storage Line",
  L_FC_PV: "Solar Feed-In Line",
  L_TIE_AB: "Auto-Backup Ring Tie",
  CB_FA: "Hospital Feeder Switch",
  CB_HOSP: "Hospital Switch",
  CB_HEAT: "Heating Pump Switch",
  CB_FB: "City Feeder Switch",
  CB_COMM: "Commercial Switch",
  CB_TELECOM: "Telecom Switch",
  CB_FC: "Industrial Feeder Switch",
  CB_AGRO: "Cold Storage Switch",
  CB_PV: "Solar Park Switch",
  CB_TIE_AB: "Backup Tie Switch",
};

export const RTU_NAMES: Record<string, string> = {
  "RTU-SUB": "Main Substation",
  "RTU-FA": "Hospital Line",
  "RTU-FB": "City Line",
  "RTU-FC": "Industry & Solar",
};

export const METRIC_NAMES: Record<string, string> = {
  p_mw: "Power Flow",
  p_from_mw: "Outgoing Power",
  p_to_mw: "Incoming Power",
  q_mvar: "Reactive Power",
  q_from_mvar: "Reactive Power (Out)",
  q_to_mvar: "Reactive Power (In)",
  i_from_ka: "Line Current",
  loading_percent: "Line Load",
  vm_pu: "Voltage Level",
  p_load_mw: "Power Demand",
  p_gen_mw: "Solar Generation",
};

export const ATTACK_META: Record<
  string,
  { title: string; summary: string; tone: "danger" | "warn" | "info" | "normal" }
> = {
  FDI_MEASUREMENT: {
    title: "Fake Sensor Data (Spoofing)",
    summary: "Incoming meter values disagree with physical voltage and power equations.",
    tone: "warn",
  },
  REPLAY_TELEMETRY: {
    title: "Frozen Screen Detected (Replay)",
    summary: "Substation sensors are repeating identical past readings to hide live changes.",
    tone: "info",
  },
  ROGUE_BREAKER_CMD: {
    title: "Unauthorized Switch-Off Attempt",
    summary: "Someone sent a switch-off command without a physical fault or approval.",
    tone: "danger",
  },
  COORDINATED_BLIND_TRIP: {
    title: "Stealth Blackout Attack",
    summary: "Screen data is frozen/spoofed while trying to cut power to a critical line.",
    tone: "danger",
  },
  BENIGN_OVERLOAD_FAULT: {
    title: "Real Physical Overload",
    summary: "Genuine high load confirmed by electrical physics — not a cyber attack.",
    tone: "normal",
  },
  NONE: {
    title: "Normal Operation",
    summary: "All lines and sensors match physical electricity flow.",
    tone: "normal",
  },
};

export function formatSimHour(simHour: number): string {
  const normalized = ((simHour % 24) + 24) % 24;
  const hrs = Math.floor(normalized);
  const mins = Math.round((normalized - hrs) * 60) % 60;
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

function replaceKnownTokens(text: string): string {
  let out = text;
  for (const [key, name] of Object.entries(RTU_NAMES)) {
    out = out.split(key).join(name);
  }
  for (const [key, name] of Object.entries(ASSET_NAMES)) {
    out = out.split(key).join(name);
  }
  return out;
}

export function humanizeEvidence(raw: string): string {
  const replayMatch = raw.match(/Telemetry replay match on ([\w-]+):\s*matches t-(\d+)/i);
  if (replayMatch) {
    const area = RTU_NAMES[replayMatch[1]] ?? replayMatch[1];
    const lag = replayMatch[2];
    return `${area} sensors are repeating identical values from ${lag} steps ago (screen appears frozen).`;
  }

  const meterMatch = raw.match(/SCADA reports ([\d.-]+) MW.*billing meter reads ([\d.-]+) MW/i);
  if (/Trusted meter mismatch/i.test(raw)) {
    return meterMatch
      ? `SCADA claims the substation supplies ${meterMatch[1]} MW, but the tamper-proof billing meter measures ${meterMatch[2]} MW. The grid picture on screen is being faked.`
      : "SCADA totals disagree with the tamper-proof billing meter. The grid picture on screen is being faked.";
  }

  if (/WLS AC state estimation/i.test(raw) || /chi2/i.test(raw)) {
    return "Whole-grid physics check confirmed incoming sensor numbers break electrical laws.";
  }

  const closeMatch = raw.match(/Rogue CLOSE on (?:normally-open )?(CB_[\w]+)/i);
  if (closeMatch) {
    const cb = ASSET_NAMES[closeMatch[1]] ?? closeMatch[1];
    return /normally-open/i.test(raw)
      ? `Blocked an unauthorized command to close ${cb} — joining two feeders needs an approved work order.`
      : `Blocked an unauthorized command to re-close ${cb} right after a protection trip — it could re-energize the fault.`;
  }

  const blockMatch = raw.match(/(?:BLOCK|Blocked)[^A-Z0-9]*(CB_[\w]+)/i);
  if (blockMatch || /unauthorized/i.test(raw) || /rogue/i.test(raw)) {
    const cb = blockMatch ? ASSET_NAMES[blockMatch[1]] ?? blockMatch[1] : "a power switch";
    return `Blocked an unauthorized command to open ${cb} — no real physical fault existed.`;
  }

  if (/KCL/i.test(raw) || /node balance/i.test(raw)) {
    return "Power entering a substation hub does not match power leaving it (energy balance error).";
  }

  if (/Ohm/i.test(raw) || /apparent power/i.test(raw) || /residual/i.test(raw)) {
    return "Reported voltage, current, and power do not match Ohm's law on the wire.";
  }

  if (/IsolationForest/i.test(raw) || /\bML\b/i.test(raw)) {
    return "AI baseline check flagged sensor behavior outside normal daily grid patterns.";
  }

  return replaceKnownTokens(raw);
}

export interface HumanFrameSummary {
  title: string;
  area: string;
  valueText: string;
  statusLabel: string;
  tone: "normal" | "warn" | "info" | "danger";
}

export function humanizeFrame(payload: Record<string, unknown>): HumanFrameSummary {
  const asdu = String(payload.asdu_type ?? "");
  const rtuId = String(payload.rtu_id ?? "");
  const area = RTU_NAMES[rtuId] ?? rtuId;
  const wireTag = payload.wire_tag ? String(payload.wire_tag) : null;

  const tone: HumanFrameSummary["tone"] =
    asdu === "C_SC_NA_1"
      ? "danger"
      : wireTag === "FDI_TAMPERED"
      ? "warn"
      : wireTag === "REPLAYED"
      ? "info"
      : "normal";

  // A command frame's maintenance_authorized flag is attacker-controllable: it is only a
  // claim. Whether the command was actually approved is the detector's decision (work order
  // + SBO), shown in the alerts log — so the inspector must not label it "Approved" here.
  const statusLabel =
    asdu === "C_SC_NA_1"
      ? payload.maintenance_authorized
        ? "Claims Approval"
        : "No Approval"
      : wireTag === "FDI_TAMPERED"
      ? "Fake Data"
      : wireTag === "REPLAYED"
      ? "Replayed"
      : "Normal";

  if (asdu === "C_SC_NA_1") {
    const breakerId = String(payload.breaker_id ?? "");
    const breakerName = ASSET_NAMES[breakerId] ?? breakerId;
    const cmd = String(payload.command ?? "OPEN") === "OPEN" ? "Turn Off" : "Turn On";
    const host = String(payload.source_host ?? "unknown host");
    return {
      title: `Switch Command: ${cmd} ${breakerName}`,
      area: `${area} · from ${host}`,
      valueText: payload.maintenance_authorized
        ? "Says authorized (checked against work orders)"
        : "No authorization claimed",
      statusLabel,
      tone: payload.maintenance_authorized ? "warn" : "danger",
    };
  }

  if (asdu === "M_SP_NA_1") {
    const breakerId = String(payload.breaker_id ?? "");
    const breakerName = ASSET_NAMES[breakerId] ?? breakerId;
    const closed = String(payload.state_label ?? "").toUpperCase() === "CLOSED";
    return {
      title: `${breakerName} Status`,
      area,
      valueText: closed ? "Closed (On)" : "Open (Off)",
      statusLabel,
      tone,
    };
  }

  const assetId = String(payload.asset_id ?? "");
  const metricId = String(payload.metric ?? "");
  const assetName = ASSET_NAMES[assetId] ?? assetId;
  const metricName = METRIC_NAMES[metricId] ?? metricId;
  const num = Number(payload.value);
  const unit = String(payload.unit ?? "");
  const formattedVal = Number.isFinite(num)
    ? `${unit === "%" ? num.toFixed(0) : num.toFixed(2)}${unit ? ` ${unit}` : ""}`
    : String(payload.value ?? "--");

  return {
    title: `${assetName} · ${metricName}`,
    area,
    valueText: formattedVal,
    statusLabel,
    tone,
  };
}
