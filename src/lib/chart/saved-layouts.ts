/**
 * Saved layouts: named workspaces, the way TradingView's layout menu has them.
 *
 * A layout is everything that makes a chart *a setup* — the grid and each
 * pane's symbol and timeframe, the studies and their inputs and styles, the
 * scale settings, the chart type — plus the drawings stamped with its id.
 * Switching layout swaps all of it at once, so a "VWAP" workspace and a
 * "Swing" one can live side by side without toggling studies and timeframes
 * back and forth. What is *not* in a layout is what TradingView also keeps
 * account-wide: watchlists, colours, drawing defaults and templates, study
 * profiles, pinned timeframes, favourite tools and the magnet.
 *
 * Dependency-free on purpose: the chart store, the drawings store, the sync
 * hook and the menu all need it, and none of them may be imported back.
 */

/** Fields of the chart store a layout owns. */
export const LAYOUT_STATE_KEYS = [
  "symbol",
  "timeframe",
  "layout",
  "panes",
  "activePaneId",
  "chartType",
  "indicators",
  "hidden",
  "config",
  "userEMAs",
  "adxStyle",
  "keyLevels",
  "squeezeStyle",
  "vwapStyle",
  "vrvpStyle",
  "logScale",
  "indicatorLogScale",
  "mainPriceScaleMode",
  "mainPriceScaleInverted",
  "subPanesHidden",
  "indicatorOverlays",
  "paneZOrder",
  "paneStretch",
  "mainPaneOrder",
] as const;

export type LayoutStateKey = (typeof LAYOUT_STATE_KEYS)[number];
export type LayoutState = Partial<Record<LayoutStateKey, unknown>>;

export interface SavedLayout {
  id: string;
  name: string;
  starred?: boolean;
  /** Emoji on the layout's quick-switch button (first letter of the name when unset). */
  icon?: string;
  /** Last time the stored state changed (sync: the newer copy wins). */
  updatedAt: number;
  /** Last time it was opened (the "Recently used" order). */
  lastUsedAt: number;
  state: LayoutState;
}

/**
 * The first layout's id. Drawings made before layouts existed carry no
 * `layoutId` and belong to it, which is what keeps them on screen after the
 * upgrade instead of vanishing into no layout at all.
 */
export const MAIN_LAYOUT_ID = "main";

/** Deep copy of the layout-owned fields of a chart state. */
export function captureLayoutState(s: object): LayoutState {
  const src = s as Record<string, unknown>;
  const out: LayoutState = {};
  for (const k of LAYOUT_STATE_KEYS) {
    if (src[k] !== undefined) out[k] = JSON.parse(JSON.stringify(src[k]));
  }
  return out;
}

/** JSON with object keys sorted, so key order never reads as a change. */
function stableJson(v: unknown): string {
  return JSON.stringify(v, (_k, x) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, (x as Record<string, unknown>)[k]]))
      : x,
  );
}

/** Whether the live state has drifted from what the layout last saved. */
export function layoutDiffers(saved: LayoutState, live: object): boolean {
  return stableJson(captureLayoutState(saved)) !== stableJson(captureLayoutState(live));
}

/** Which layout a drawing belongs to. */
export function drawingLayoutId(d: { layoutId?: string }): string {
  return d.layoutId ?? MAIN_LAYOUT_ID;
}

export function drawingInLayout(d: { layoutId?: string }, layoutId: string): boolean {
  return drawingLayoutId(d) === layoutId;
}

/** TradingView's interval notation: minutes as a bare number, then 1D/1W/1M. */
export function intervalLabel(tf: string): string {
  const m = /^(\d+)([mhdwM])$/.exec(tf);
  if (!m) return tf;
  const n = Number(m[1]);
  switch (m[2]) {
    case "m":
      return String(n);
    case "h":
      return String(n * 60);
    case "d":
      return `${n}D`;
    case "w":
      return `${n}W`;
    default:
      return `${n}M`;
  }
}

/** "BTCUSDT.P, 5" — and "+2" when the layout holds more than one chart. */
export function layoutSummary(state: LayoutState): string {
  const panes = Array.isArray(state.panes)
    ? (state.panes as { id: string; symbol: string; timeframe: string }[])
    : [];
  const active =
    panes.find((p) => p.id === state.activePaneId) ??
    panes[0] ??
    ({ symbol: String(state.symbol ?? ""), timeframe: String(state.timeframe ?? "") } as const);
  const base = `${active.symbol}, ${intervalLabel(active.timeframe)}`;
  return panes.length > 1 ? `${base} +${panes.length - 1}` : base;
}

/** Most recently opened first. */
export function recentLayouts(list: SavedLayout[]): SavedLayout[] {
  return list.slice().sort((a, b) => b.lastUsedAt - a.lastUsedAt);
}

/** "Swing", "Swing (2)", "Swing (3)"… — the first name not already taken. */
export function uniqueLayoutName(base: string, list: SavedLayout[]): string {
  const taken = new Set(list.map((l) => l.name.trim().toLowerCase()));
  const clean = base.trim() || "Untitled";
  if (!taken.has(clean.toLowerCase())) return clean;
  for (let i = 2; ; i++) {
    const name = `${clean} (${i})`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

/**
 * Union of both devices' layouts. A layout in both keeps the copy saved last;
 * a layout deleted on either side stays deleted (tombstones), or the other
 * device's copy would bring it straight back on the next sign-in.
 */
export function mergeSavedLayouts(
  local: SavedLayout[],
  cloud: SavedLayout[],
  deleted: Iterable<string>,
): SavedLayout[] {
  const gone = new Set(deleted);
  const byId = new Map<string, SavedLayout>();
  for (const l of local) if (!gone.has(l.id)) byId.set(l.id, l);
  for (const c of cloud) {
    if (!c || typeof c.id !== "string" || gone.has(c.id)) continue;
    const mine = byId.get(c.id);
    if (!mine || c.updatedAt > mine.updatedAt) {
      byId.set(c.id, {
        ...c,
        // "Recently used" is about this device as much as the other.
        lastUsedAt: Math.max(c.lastUsedAt ?? 0, mine?.lastUsedAt ?? 0),
      });
    }
  }
  return [...byId.values()];
}

/**
 * `layoutDiffers` for the open layout, memoised on field identity: the store
 * changes on every price tick, and serialising a layout that often would be
 * wasted work when none of its fields have moved.
 */
export function makeOpenLayoutDirtyCheck(): (st: {
  savedLayouts: SavedLayout[];
  activeLayoutId: string;
}) => boolean {
  let lastRefs: unknown[] | null = null;
  let last = false;
  return (st) => {
    const open = st.savedLayouts.find((l) => l.id === st.activeLayoutId);
    const src = st as unknown as Record<string, unknown>;
    const refs: unknown[] = [open, ...LAYOUT_STATE_KEYS.map((k) => src[k])];
    if (lastRefs && refs.length === lastRefs.length && refs.every((r, i) => r === lastRefs![i])) {
      return last;
    }
    lastRefs = refs;
    last = !!open && layoutDiffers(open.state, st);
    return last;
  };
}
