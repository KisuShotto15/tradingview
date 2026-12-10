/**
 * Reconciling every watchlist between devices.
 *
 * Only the *active* list's items used to reach Supabase, so a list created on
 * the phone never appeared on the desktop — and loading wrote the phone's
 * active items over whichever list the desktop had active. The whole set now
 * travels in `visual_settings.watchlists`, and on sign-in it is merged with
 * this device's rather than replacing it: before this existed every device
 * kept its lists only locally, and a wholesale replace by whichever device
 * synced first would have wiped the other's.
 *
 * Two lists are the same list if they share an id **or a name**: every
 * device seeds its own "Default" with a random id, and matching by id alone
 * would show two of them. For a shared list the copy edited last wins, by
 * its `updatedAt` (stamped by `stampChangedLists` on every local edit); with
 * neither stamped, the cloud's. The cloud used to win outright, and a device
 * left open (a desktop tab, a phone app in the background) wrote its own
 * stale copy back with every unrelated change, so a symbol added on the
 * other device vanished at its next load. Deletions travel as tombstones, or a list
 * deleted on one device would come straight back from the other's copy.
 *
 * Dependency-free on purpose (the shapes are structural), like `flags.ts`.
 */

export interface SyncItem {
  id: string;
  type: "symbol" | "label";
  value: string;
  flagColor?: string;
}

export interface SyncList {
  id: string;
  name: string;
  items: SyncItem[];
  icon?: string;
  /** Epoch ms of this list's last edit on any device. */
  updatedAt?: number;
}

export interface WatchlistSyncState {
  lists: SyncList[];
  activeId: string;
  deleted: string[];
}

/** Tombstones kept; old ones only matter until every device has synced once. */
const MAX_TOMBSTONES = 200;

const key = (name: string) => name.trim().toLowerCase();

export function mergeWatchlists(
  local: WatchlistSyncState,
  cloud: Partial<WatchlistSyncState> | null | undefined,
): WatchlistSyncState {
  if (!cloud?.lists || cloud.lists.length === 0) return local;
  const deleted = [...new Set([...(cloud.deleted ?? []), ...local.deleted])].slice(-MAX_TOMBSTONES);
  const gone = new Set(deleted);

  const lists: SyncList[] = [];
  const byId = new Set<string>();
  const byName = new Set<string>();
  // Local id → the id it is known by after the merge (a name match adopts the cloud's).
  const alias = new Map<string, string>();

  const newer = (l: SyncList, c: SyncList) => (l.updatedAt ?? 0) > (c.updatedAt ?? 0);
  for (const c of cloud.lists) {
    if (gone.has(c.id) || byId.has(c.id)) continue;
    const mine = local.lists.find((l) => !gone.has(l.id) && (l.id === c.id || key(l.name) === key(c.name)));
    // A name match adopts the cloud's id, whichever copy's content wins.
    lists.push(mine && newer(mine, c) ? { ...mine, id: c.id } : c);
    byId.add(c.id);
    byName.add(key(c.name));
  }
  for (const l of local.lists) {
    if (gone.has(l.id)) continue;
    if (byId.has(l.id)) continue;
    const twin = lists.find((c) => key(c.name) === key(l.name));
    if (twin) {
      alias.set(l.id, twin.id);
      continue;
    }
    lists.push(l);
    byId.add(l.id);
    byName.add(key(l.name));
  }

  if (lists.length === 0) return { ...local, deleted };

  const want = alias.get(local.activeId) ?? local.activeId;
  const activeId = byId.has(want)
    ? want
    : cloud.activeId && byId.has(cloud.activeId)
      ? cloud.activeId
      : lists[0].id;
  return { lists, activeId, deleted };
}

/**
 * Stamp `updatedAt` on every list a local edit changed (a new object whose
 * stamp did not change with it). Lists that arrived from the cloud carry
 * their own stamp and are applied without passing through here.
 */
export function stampChangedLists<L extends SyncList>(prev: readonly L[], next: readonly L[], now: number): L[] | null {
  const before = new Map(prev.map((w) => [w.id, w]));
  let changed = false;
  const out = next.map((w) => {
    const p = before.get(w.id);
    if (p === w || (p && p.updatedAt !== w.updatedAt)) return w;
    changed = true;
    return { ...w, updatedAt: now };
  });
  return changed ? out : null;
}

/** Whether two merged states differ in what a user sees or what syncs. */
export function watchlistsDiffer(a: WatchlistSyncState, b: WatchlistSyncState): boolean {
  return JSON.stringify([a.lists, a.activeId, a.deleted]) !== JSON.stringify([b.lists, b.activeId, b.deleted]);
}
