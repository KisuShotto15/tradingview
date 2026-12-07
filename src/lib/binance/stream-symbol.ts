/**
 * Whether a combined-stream frame's own symbol field (when it has one) is the
 * symbol its stream name carries: `btcusdt@aggTrade` must hold `s: "BTCUSDT"`.
 * Dependency-free so it can be tested without a socket.
 */
export function symbolMatchesStream(msg: { stream: string; data?: unknown }): boolean {
  const s = (msg.data as { s?: unknown } | undefined)?.s;
  if (typeof s !== "string" || s === "") return true;
  const at = msg.stream.indexOf("@");
  if (at <= 0) return true;
  return msg.stream.slice(0, at) === s.toLowerCase();
}
