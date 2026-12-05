/**
 * The fib retracement ladder offered in the settings dialog: TradingView's own
 * list, so a ladder configured there can be ticked off here level by level.
 */
export const FIB_LADDER = [
  0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618, 3.618, 4.236,
  1.272, 1.414, 1.65, 2, 2.272, 2.414, 3, 3.272, 3.414, 4, 4.272, 4.414, 4.618,
];

const LEVEL_COLORS: Record<string, string> = {
  "0": "#787b86",
  "0.236": "#ef5350",
  "0.382": "#ffb74d",
  "0.5": "#26a69a",
  "0.618": "#2962ff",
  "0.786": "#ab47bc",
  "1": "#787b86",
  "1.618": "#2962ff",
  "2.618": "#ef5350",
  "3.618": "#ab47bc",
  "4.236": "#e91e63",
};

/** A level's colour: the drawing's own choice, else the ladder's default. */
export function fibLevelColor(level: number, colors?: Record<string, string>): string {
  const k = String(level);
  return colors?.[k] ?? LEVEL_COLORS[k] ?? "#787b86";
}

/**
 * Price of a level: 1 at a (the first point placed), 0 at b, as TradingView
 * draws its retracement.
 */
export function fibPrice(aPrice: number, bPrice: number, level: number, log = false): number {
  // On a log chart the levels are spaced in log price, as TradingView's are
  // there: otherwise 0.75 of a 15k → 126k move lands near the middle of the
  // drawing instead of three quarters of the way down it, and the fib no
  // longer looks like the preview that placed it. Log needs positive prices.
  if (log && aPrice > 0 && bPrice > 0) {
    const la = Math.log(aPrice), lb = Math.log(bPrice);
    return Math.exp(lb + (la - lb) * level);
  }
  return bPrice + (aPrice - bPrice) * level;
}

/**
 * A level's label. `0.75` reads "75.0%" as a percentage or "0.75" as a ratio,
 * and the price follows after two spaces when shown.
 */
export function fibLabel(
  level: number,
  price: string,
  opts: { asPercent?: boolean; showPrice?: boolean } = {},
): string {
  const asPercent = opts.asPercent ?? true;
  const showPrice = opts.showPrice ?? true;
  const lv = asPercent ? `${(level * 100).toFixed(1)}%` : String(level);
  return showPrice ? `${lv}  ${price}` : lv;
}

/**
 * Parse a level typed in the dialog. Commas count as decimal points, and
 * anything that is not a finite number is refused.
 */
export function parseFibLevel(text: string): number | null {
  const t = text.trim().replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export interface FibLevel {
  ratio: number;
  price: number;
}

/** Default ratios for the trend-based fib extension tool. */
export const FIB_EXT_RATIOS_DEFAULT = [0, 0.382, 0.618, 1, 1.618, 2.618];

/**
 * Trend-based Fibonacci extension. Measures the A→B move and projects each ratio
 * forward from C: price(ratio) = C + (B - A) * ratio.
 */
export function fibExtensionLevels(
  aPrice: number,
  bPrice: number,
  cPrice: number,
  ratios: number[],
): FibLevel[] {
  const move = bPrice - aPrice;
  return ratios.map((r) => ({ ratio: r, price: cPrice + move * r }));
}
