import { afterEach, test } from "node:test";
import { expect } from "@/test-utils/expect";
import {
  clearJournalSession, hasCookieSession, hasJournalSession, journalFetch, journalToken,
  openCookieSession, setJournalToken,
} from "./client";

type Call = { url: string; init?: RequestInit };
const realFetch = globalThis.fetch;
function stubFetch(answer: (url: string, init?: RequestInit) => number): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response("{}", { status: answer(String(url), init) });
  }) as typeof fetch;
  return calls;
}
afterEach(() => {
  globalThis.fetch = realFetch;
  localStorage.clear();
});

test("a token accepted by /session moves into the cookie and leaves localStorage", async () => {
  const calls = stubFetch(() => 200);
  expect(await openCookieSession("jwt")).toBe(true);
  expect(hasCookieSession()).toBe(true);
  expect(journalToken()).toBe("");
  expect(calls[0].url).toBe("https://journal-api.kisushotto.com/session");
  expect(calls[0].init?.credentials).toBe("include");

  await journalFetch("/exec/status");
  const last = calls[calls.length - 1];
  expect(last.url).toBe("https://journal-api.kisushotto.com/exec/status");
  expect(last.init?.credentials).toBe("include");
  expect(JSON.stringify(last.init?.headers ?? {})).not.toContain("Bearer");
});

test("with no session endpoint the token stays, as before", async () => {
  stubFetch(() => 404);
  expect(await openCookieSession("jwt")).toBe(false);
  expect(hasCookieSession()).toBe(false);
  setJournalToken("jwt");
  expect(hasJournalSession()).toBe(true);
});

test("a cookie the browser does not send back reverts to the token", async () => {
  stubFetch((url) => (url.endsWith("/session") ? 200 : 401));
  expect(await openCookieSession("jwt")).toBe(false);
  expect(hasCookieSession()).toBe(false);
  expect(journalToken()).toBe("jwt");
});

test("signing out clears the cookie on the Worker", async () => {
  const calls = stubFetch(() => 200);
  await openCookieSession("jwt");
  clearJournalSession();
  expect(hasJournalSession()).toBe(false);
  const last = calls[calls.length - 1];
  expect(last.init?.method).toBe("DELETE");
});
