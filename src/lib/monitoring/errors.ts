/**
 * Pure half of the error reporter: what is worth reporting, how two reports
 * are told apart, and how many one session may send. Tested.
 */

export interface ErrorReport {
  message: string;
  stack: string | null;
  /** Where it came from: "window", "promise", "boundary", or a component. */
  source: string;
  url: string;
  release: string | null;
  context?: Record<string, unknown>;
}

/**
 * Noise that says nothing about this app: browser extensions, the benign
 * ResizeObserver loop warning, cross-origin "Script error." with no detail,
 * and plain network failures (those are a connection, not a bug, and the
 * feed already reports them in its status badge).
 */
export function shouldIgnore(message: string, stack: string | null): boolean {
  const m = message || "";
  if (/^ResizeObserver loop/i.test(m)) return true;
  if (m === "Script error." || m === "Script error") return true;
  if (/^(TypeError: )?(Failed to fetch|NetworkError|Load failed|The network connection was lost)/i.test(m)) return true;
  if (/AbortError|The user aborted a request|signal is aborted/i.test(m)) return true;
  if (stack && /(chrome|moz|safari(-web)?)-extension:\/\//.test(stack)) return true;
  // A rejection that is not an Error arrives JSON-encoded in the message, its
  // stack inside it; and wallet extensions inject an EIP-1193 provider into
  // every page, whose "disconnected" rejections (code 4900/4901) are theirs.
  if (/(chrome|moz|safari(-web)?)-extension:\/\//.test(m)) return true;
  if (/"code":\s*490[01]\b|disconnected from all chains/i.test(m)) return true;
  return false;
}

/** Same bug, same key: the message and the first frame that is not a library's. */
export function fingerprint(message: string, stack: string | null): string {
  const frame =
    (stack ?? "")
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l.startsWith("at ") || l.includes("@")) ?? "";
  // Strip line:column and query strings: a rebuild moves them, the bug stays.
  const where = frame.replace(/\?[^:)\s]*/g, "").replace(/:\d+:\d+\)?$/, "");
  return `${message.slice(0, 200)}|${where.slice(0, 200)}`;
}

/** One report per fingerprint per window, and a hard cap per page load. */
export class ReportLimiter {
  private seen = new Map<string, number>();
  private sent = 0;
  private readonly windowMs: number;
  private readonly maxPerSession: number;
  // No parameter properties: Node's type stripping (the test runner) rejects them.
  constructor(windowMs = 10 * 60_000, maxPerSession = 20) {
    this.windowMs = windowMs;
    this.maxPerSession = maxPerSession;
  }
  allow(key: string, nowMs: number): boolean {
    if (this.sent >= this.maxPerSession) return false;
    const last = this.seen.get(key);
    if (last !== undefined && nowMs - last < this.windowMs) return false;
    this.seen.set(key, nowMs);
    this.sent++;
    return true;
  }
}

export function toReport(err: unknown, source: string, url: string, release: string | null, context?: Record<string, unknown>): ErrorReport {
  const e = err instanceof Error ? err : null;
  const message = e ? `${e.name}: ${e.message}` : typeof err === "string" ? err : JSON.stringify(err ?? null);
  return {
    message: message.slice(0, 1000),
    stack: e?.stack?.slice(0, 4000) ?? null,
    source,
    url: url.slice(0, 500),
    release,
    ...(context ? { context } : {}),
  };
}
