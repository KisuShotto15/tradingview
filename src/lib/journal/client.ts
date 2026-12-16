/**
 * Client for the trade journal's Cloudflare Worker gateway.
 *
 * The journal — not this app — is the authority on whether a trade is allowed:
 * its `risk.js` opens with "el servidor es el que dice si una orden sale o no;
 * nada del navegador es confiable". So this module never evaluates a rule, it
 * only reads the verdict the gateway already reached.
 *
 * Calls go **straight from the browser to the Worker**, not through a Next.js
 * route: a proxy here would add a Vercel Function invocation per poll and buy
 * nothing. They carry the session cookie when there is one (see "Cookie
 * session" below), or the pasted token as a Bearer header.
 */

/** Same default the journal's own `api.js` uses; override per deployment. */
const DEFAULT_BASE =
  process.env.NEXT_PUBLIC_JOURNAL_URL ??
  "https://trade-journal-worker.efrenalejandro2010.workers.dev";

export function journalBase(): string {
  if (typeof localStorage !== "undefined") {
    const stored = localStorage.getItem("tj_url");
    if (stored) return stored.replace(/\/$/, "");
  }
  return DEFAULT_BASE.replace(/\/$/, "");
}

/**
 * The journal's JWT, as its own frontend stores it.
 *
 * Reading the same `tj_jwt` key means that on a shared origin the session
 * carries over. On `charts.kisushotto.com` it won't — different origin, so
 * localStorage is separate — which is why the panel lets the token be pasted.
 */
export function journalToken(): string {
  if (typeof localStorage === "undefined") return "";
  return localStorage.getItem("tj_jwt") ?? "";
}

export function setJournalToken(token: string): void {
  if (typeof localStorage === "undefined") return;
  if (token) localStorage.setItem("tj_jwt", token);
  else localStorage.removeItem("tj_jwt");
}

/* ── Cookie session ──────────────────────────────────────────────────────────
 * The pasted token is the kisushotto site's own JWT, which opens the whole
 * account, not just the journal. Kept in localStorage, any XSS here could
 * read it. So once pasted it is handed to the Worker's `POST /session`, which
 * stores it in an httpOnly `__Host-` cookie no script can read, and the token
 * is dropped from localStorage. From then on requests carry the cookie.
 *
 * The cookie only travels if the Worker answers on a kisushotto.com host (the
 * same site as charts.kisushotto.com): on workers.dev it would be a
 * third-party cookie and browsers block it. Whenever the session endpoint
 * cannot be reached — not deployed yet, localhost, a custom `tj_url` — this
 * falls back to the token, exactly as before.
 */
const SESSION_BASE = (
  process.env.NEXT_PUBLIC_JOURNAL_SESSION_URL ?? "https://journal-api.kisushotto.com"
).replace(/\/$/, "");
const SESSION_FLAG = "tj_cookie";

export function hasCookieSession(): boolean {
  if (typeof localStorage === "undefined") return false;
  return localStorage.getItem(SESSION_FLAG) === "1";
}

/** Signed in either way: the cookie, or a stored token. */
export function hasJournalSession(): boolean {
  return hasCookieSession() || !!journalToken();
}

/**
 * Trade a token for the cookie. True when the cookie is set (and the token is
 * gone from localStorage); false leaves everything as it was.
 */
export async function openCookieSession(token: string): Promise<boolean> {
  if (typeof localStorage === "undefined" || !token) return false;
  if (localStorage.getItem("tj_url")) return false; // a custom Worker keeps the token
  let res: Response;
  try {
    res = await fetch(`${SESSION_BASE}/session`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      credentials: "include",
    });
  } catch {
    return false;
  }
  if (!res.ok) return false;
  localStorage.setItem(SESSION_FLAG, "1");
  localStorage.removeItem("tj_jwt");
  // Prove the cookie actually comes back (a browser blocking it would
  // otherwise leave us signed in with nothing).
  try {
    const check = await fetch(`${SESSION_BASE}/health`, { credentials: "include" });
    if (check.ok) return true;
  } catch {
    // fall through
  }
  localStorage.removeItem(SESSION_FLAG);
  localStorage.setItem("tj_jwt", token);
  return false;
}

/** Sign out: clear the cookie on the Worker and any stored token. */
export function clearJournalSession(): void {
  if (typeof localStorage === "undefined") return;
  if (hasCookieSession()) {
    void fetch(`${SESSION_BASE}/session`, { method: "DELETE", credentials: "include" }).catch(() => {});
  }
  localStorage.removeItem(SESSION_FLAG);
  localStorage.removeItem("tj_jwt");
}

/** Where a request goes and with which credential. */
function requestTarget(path: string): { url: string; init: RequestInit } | null {
  if (hasCookieSession()) {
    return { url: `${SESSION_BASE}${path}`, init: { credentials: "include" } };
  }
  const token = journalToken();
  if (!token) return null;
  return { url: `${journalBase()}${path}`, init: { headers: { Authorization: `Bearer ${token}` } } };
}

export class JournalError extends Error {
  /** HTTP status, or 0 when the request never completed. */
  readonly status: number;
  // A plain field rather than a parameter property, which Node's type
  // stripping (the unit tests) cannot run.
  constructor(message: string, status: number) {
    super(message);
    this.name = "JournalError";
    this.status = status;
  }
}

export async function journalFetch<T>(path: string, signal?: AbortSignal): Promise<T> {
  const target = requestTarget(path);
  if (!target) throw new JournalError("No journal token", 401);

  let res: Response;
  try {
    res = await fetch(target.url, { ...target.init, signal });
  } catch (e) {
    // Network failure, CORS rejection or an aborted poll all land here.
    throw new JournalError(
      e instanceof Error ? e.message : "Network error",
      0,
    );
  }

  if (res.status === 401 || res.status === 403) {
    throw new JournalError("Journal session expired", res.status);
  }
  if (!res.ok) throw new JournalError(await errorText(res), res.status);
  return (await res.json()) as T;
}

/**
 * The gateway answers a refused request with `{ error }` and a 400 — "the stop
 * can only move to reduce risk", "no account connected". That sentence is
 * what the user needs to see, not the status code.
 */
async function errorText(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: unknown };
    if (typeof body?.error === "string" && body.error) return body.error;
  } catch {
    // not JSON
  }
  return `Journal responded ${res.status}`;
}

/** POST a JSON body. Same auth and error mapping as the GET helper. */
export async function journalPost<T>(path: string, body: unknown): Promise<T> {
  const target = requestTarget(path);
  if (!target) throw new JournalError("No journal token", 401);
  let res: Response;
  try {
    res = await fetch(target.url, {
      ...target.init,
      method: "POST",
      headers: { ...(target.init.headers as Record<string, string> | undefined), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (e) {
    throw new JournalError(e instanceof Error ? e.message : "Network error", 0);
  }
  if (res.status === 401 || res.status === 403) {
    throw new JournalError("Journal session expired", res.status);
  }
  if (!res.ok) throw new JournalError(await errorText(res), res.status);
  return (await res.json()) as T;
}

/* ── Status payload ──────────────────────────────────────────────────────────
 * Only the fields this app reads are typed. The gateway returns a good deal
 * more (news list, analytics, per-account detail); leaving those out keeps the
 * two repos from having to move in lockstep over fields nobody renders.
 */

export interface JournalGate {
  ok: boolean;
  label?: string;
  reason?: string;
}

export interface JournalPosition {
  exchange: string;
  market: string;
  symbol: string;
  side: string;
  size: number;
  entry: number;
  mark: number;
  notional: number;
  pnl?: number;
  stop?: number;
}

export interface JournalStatus {
  now?: number;
  /** Non-null while trading is self-locked or rule-locked. */
  lock: { until: number; reason?: string } | null;
  /** A number on older gateways; `{ now, total, day_start, week_start }` on the current one. */
  equity?: number | { now?: number; total?: number; day_start?: number; week_start?: number };
  today?: {
    trades?: number;
    pnl?: number;
    losses?: number;
    consec_losses?: number;
  };
  /** Per-rule verdicts the gateway already computed. */
  gates?: Record<string, JournalGate | boolean | unknown>;
  rules?: Record<string, unknown>;
  window?: { open?: boolean; reason?: string; from?: string; to?: string };
  positions?: JournalPosition[];
  open_orders?: unknown[];
  /** Connected accounts (`ExecAccount` in exec.ts), with their real/simulation mode. */
  accounts?: unknown[];
  /** Epoch seconds of the last guardian cron run. */
  guardian_at?: number;
  guardian_error?: string | null;
  errors?: string[];
}
