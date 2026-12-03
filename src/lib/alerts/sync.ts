import type { PriceAlert } from "@/lib/store/alerts-store";

/** One `user_alerts` row as the client reads and writes it. */
export interface AlertRow {
  id: string;
  symbol: string;
  enabled: boolean;
  deleted: boolean;
  /** The whole alert; `null` once deleted. */
  data: PriceAlert | null;
  /** Epoch ms of the last change, from whichever side made it. */
  updated_ms: number;
}

const stamp = (a: PriceAlert) => a.updatedAt ?? a.createdAt ?? 0;

export function alertToRow(a: PriceAlert): AlertRow {
  return { id: a.id, symbol: a.symbol, enabled: a.enabled, deleted: false, data: a, updated_ms: stamp(a) };
}

export function tombstoneRow(id: string, at: number): AlertRow {
  return { id, symbol: "", enabled: false, deleted: true, data: null, updated_ms: at };
}

/**
 * Merge this device's alerts with the cloud's. Per id the newer change wins —
 * an edit, a trigger, a deletion — so neither side wipes the other: alerts
 * used to live only in one browser, and a plain replace by whichever device
 * signed in first would lose every alert made on the other.
 *
 * Returns the merged set and the rows the cloud is missing or holds older.
 */
export function mergeAlerts(
  local: PriceAlert[],
  localDeleted: Record<string, number>,
  cloud: AlertRow[],
): { alerts: PriceAlert[]; deleted: Record<string, number>; push: AlertRow[] } {
  type Side = { alive?: PriceAlert; deadAt?: number; t: number };
  const pick = new Map<string, { win: Side; fromCloud: boolean; cloudT: number | null }>();

  const consider = (id: string, side: Side, fromCloud: boolean) => {
    const cur = pick.get(id);
    const cloudT = fromCloud ? side.t : cur?.cloudT ?? null;
    // Ties go to the cloud: it is what every other device already sees.
    if (!cur || side.t > cur.win.t || (side.t === cur.win.t && fromCloud)) {
      pick.set(id, { win: side, fromCloud, cloudT });
    } else {
      pick.set(id, { ...cur, cloudT });
    }
  };

  for (const r of cloud) {
    if (r.deleted || !r.data) consider(r.id, { deadAt: r.updated_ms, t: r.updated_ms }, true);
    else consider(r.id, { alive: { ...r.data, id: r.id, enabled: r.enabled }, t: r.updated_ms }, true);
  }
  for (const a of local) consider(a.id, { alive: a, t: stamp(a) }, false);
  for (const [id, at] of Object.entries(localDeleted)) consider(id, { deadAt: at, t: at }, false);

  const alerts: PriceAlert[] = [];
  const deleted: Record<string, number> = {};
  const push: AlertRow[] = [];
  for (const [id, { win, fromCloud }] of pick) {
    if (win.alive) alerts.push(win.alive);
    else deleted[id] = win.deadAt!;
    if (!fromCloud) push.push(win.alive ? alertToRow(win.alive) : tombstoneRow(id, win.deadAt!));
  }
  alerts.sort((a, b) => a.createdAt - b.createdAt);
  return { alerts, deleted, push };
}

/** Rows that changed between two snapshots of the store. */
export function diffAlerts(
  prev: { alerts: PriceAlert[]; deleted: Record<string, number> },
  next: { alerts: PriceAlert[]; deleted: Record<string, number> },
): AlertRow[] {
  const before = new Map(prev.alerts.map((a) => [a.id, a]));
  const out: AlertRow[] = [];
  for (const a of next.alerts) {
    const b = before.get(a.id);
    if (!b || b !== a) out.push(alertToRow(a));
  }
  for (const [id, at] of Object.entries(next.deleted)) {
    if (prev.deleted[id] !== at) out.push(tombstoneRow(id, at));
  }
  return out;
}
