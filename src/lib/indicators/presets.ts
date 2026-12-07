/**
 * Saved parameter profiles per indicator ("RSI 6", "MACD 8/21/5", ...).
 *
 * Each study has one set of inputs in `IndicatorConfig`, so a chart can only
 * show it one way at a time; a preset is a named copy of that study's inputs
 * the user can switch to and back from. Only the study's own fields are
 * stored, so applying an RSI preset never touches the MACD.
 */
import type { IndicatorConfig, IndicatorKey } from "@/lib/store/chart-store";

export interface IndicatorPreset {
  id: string;
  name: string;
  values: Partial<IndicatorConfig>;
}

/** The `IndicatorConfig` fields that belong to each study. */
export const PRESET_FIELDS: Partial<Record<IndicatorKey, (keyof IndicatorConfig)[]>> = {
  rsi: ["rsi", "rsiMaLength", "rsiUpperZone", "rsiLowerZone"],
  stochrsi: ["stochRsiLength", "stochRsiStochLength", "stochRsiK", "stochRsiD"],
  macd: ["macdFast", "macdSlow", "macdSignal"],
  adx: ["adx", "adxDiLen", "adxKeyLevel"],
  squeeze: ["squeezeBB", "squeezeBBMult", "squeezeKC", "squeezeKCMult"],
  vumanchu: ["vumanchuChannelLen", "vumanchuAvgLen", "vumanchuMaLen", "vumanchuMfiPeriod", "vumanchuMfiMult", "vumanchuMfiPosY", "vumanchuShowRsi", "vumanchuShowStoch"],
  walls: ["wallsMinQty", "wallsMaxQty", "wallsMinAge", "wallsHistory", "wallsProfile", "wallsLabels", "wallsCoinbase", "wallsMaxAuto"],
};

export function hasPresets(key: IndicatorKey): boolean {
  return !!PRESET_FIELDS[key];
}

/** Just this study's inputs out of a whole config. */
export function pickPreset(key: IndicatorKey, config: Partial<IndicatorConfig>): Partial<IndicatorConfig> {
  const out: Partial<IndicatorConfig> = {};
  for (const f of PRESET_FIELDS[key] ?? []) {
    const v = config[f];
    if ((typeof v === "number" && Number.isFinite(v)) || typeof v === "boolean") (out as Record<string, unknown>)[f] = v;
  }
  return out;
}

export function samePreset(key: IndicatorKey, a: Partial<IndicatorConfig>, b: Partial<IndicatorConfig>): boolean {
  return (PRESET_FIELDS[key] ?? []).every((f) => a[f] === b[f]);
}

/** A short summary of a study's inputs for a menu row: "14, 14, 85, 15". */
export function presetSummary(key: IndicatorKey, values: Partial<IndicatorConfig>): string {
  return (PRESET_FIELDS[key] ?? [])
    .map((f) => values[f])
    .filter((v) => typeof v === "number")
    .join(", ");
}

/**
 * Merge the cloud's presets with this device's, per study and by id; a preset
 * present on either side survives. Same name on both: the cloud copy wins, so
 * two devices that each saved "RSI 6" do not end up with it twice.
 */
export function mergePresets(
  local: Partial<Record<IndicatorKey, IndicatorPreset[]>>,
  cloud: Partial<Record<IndicatorKey, IndicatorPreset[]>> | undefined,
): Partial<Record<IndicatorKey, IndicatorPreset[]>> {
  if (!cloud) return local;
  const out: Partial<Record<IndicatorKey, IndicatorPreset[]>> = { ...local };
  for (const k of Object.keys(cloud) as IndicatorKey[]) {
    const c = (cloud[k] ?? []).filter((p) => p && typeof p.id === "string" && typeof p.name === "string");
    const ids = new Set(c.map((p) => p.id));
    const names = new Set(c.map((p) => p.name.trim().toLowerCase()));
    const mine = (local[k] ?? []).filter((p) => !ids.has(p.id) && !names.has(p.name.trim().toLowerCase()));
    out[k] = [...c, ...mine];
  }
  return out;
}
