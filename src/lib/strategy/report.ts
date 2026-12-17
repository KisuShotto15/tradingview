import type { Group, Summary } from "./stats";
import type { EntryRule, ExitMode, Params, Trade } from "./vwap-reversion";

/**
 * The file `scripts/vwap-backtest.ts` writes to `public/backtest/` and the
 * strategy panel reads. Everything is precomputed offline: the engine runs
 * over two years of 1-minute candles, which is no job for a phone or for a
 * serverless function, so the app only reads the result.
 */
export interface StrategyReport {
  version: number;
  strategy: string;
  generatedAt: string;
  data: {
    source: string;
    symbol: string;
    from: number;
    to: number;
    bars1m: number;
    missing1m: number;
    funding: number;
    /** Before this unix second, funding is Binance's (Bitget keeps ~90 days). */
    fundingBitgetFrom: number | null;
  };
  params: Params;
  /** Unix second where the validation (out-of-sample) part begins. */
  cut: number;
  variants: VariantReport[];
}

export type GroupKey = "side" | "hour" | "weekday" | "reason" | "depth" | "divergence" | "stopCut" | "year";

export interface VariantReport {
  key: string;
  label: string;
  /** "main": shown by default (current and previous version); "more": behind "More variants". Missing in older reports. */
  group?: "main" | "more";
  /** One line on what the rule does. */
  note?: string;
  /** Older keys that saved links may still use. */
  aliases?: string[];
  exitMode: ExitMode;
  requireDivergence: boolean;
  /** Missing in reports before v2, which all used two confirmation bars. */
  entryRule?: EntryRule;
  minStopPct?: number;
  /** The variant's own parameters, defaults included (older reports lack it). */
  params?: Params;
  signals: number;
  skipped: Record<string, number>;
  summary: { all: Summary; in: Summary; out: Summary; noGates: Summary };
  groups: Record<GroupKey, Group[]>;
  equity: [number, number][];
  /** Exit times when the compounding account had lost half and 90 %, and the first entry too small for Bitget. */
  account: { half: number | null; tenth: number | null; belowMinSize: number | null; minSize: number };
  trades: Trade[];
}

export const REPORT_PATH = "/backtest/vwap-reversion.json";

/** Finds a variant by key or by an older key, falling back to the first one. */
export function findVariant(report: StrategyReport, key: string | null | undefined): VariantReport {
  return report.variants.find((v) => v.key === key || (key != null && v.aliases?.includes(key))) ?? report.variants[0];
}
