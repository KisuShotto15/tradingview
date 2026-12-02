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
 * would show two of them. The cloud copy wins for a shared list (it is the
 * last one saved from anywhere). Deletions travel as tombstones, or a list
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

  for (const c of cloud.lists) {
    if (gone.has(c.id) || byId.has(c.id)) continue;
    lists.push(c);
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
