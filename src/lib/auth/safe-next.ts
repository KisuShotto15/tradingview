/**
 * The path `/auth/callback` sends the user to after signing in, taken from its
 * `?next=` parameter. Only a same-origin path is accepted: the callback used to
 * build `${origin}${next}`, so `next=@evil.example` produced
 * `https://charts.kisushotto.com@evil.example` — a link on our own domain that
 * signs the user in and lands them on someone else's site.
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/")) return "/";
  // "//host" and "/\host" are protocol-relative URLs to another host.
  if (next.startsWith("//") || next.startsWith("/\\")) return "/";
  // Control characters (tabs, newlines) are stripped by URL parsers and can
  // turn "/\t/host" into "//host".
  if (/[\u0000-\u001f\u007f]/.test(next)) return "/";
  try {
    const base = "http://x.invalid";
    const u = new URL(next, base);
    if (u.origin !== base) return "/";
    return u.pathname + u.search + u.hash;
  } catch {
    return "/";
  }
}
