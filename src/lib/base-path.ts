/**
 * The app is served under `/charts` on trades.kisushotto.com, next to the
 * trade journal. `next.config.ts` sets the same value as `basePath`, which
 * Next applies to its own links, router and assets — but not to a plain
 * `fetch()`, a service worker URL or `location.href`, which go through here.
 */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export function withBase(path: string): string {
  return `${BASE_PATH}${path}`;
}
