// npm run e2e — starts the dev server, runs every e2e/*.e2e.cjs on Node's
// test runner, stops the server. The app redirects to /login without a
// session, so the tests need one (see CLAUDE.md, "Browser tests").
// E2E_BASE_URL=<url> skips the server and tests an app already running there.
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";

const port = 3100;
const base = process.env.E2E_BASE_URL || `http://localhost:${port}`;
const only = process.argv.slice(2);
const files = (only.length ? only : readdirSync("e2e").filter((f) => f.endsWith(".e2e.cjs")).map((f) => `e2e/${f}`));

let server = null;
if (!process.env.E2E_BASE_URL) {
  server = spawn("npx", ["next", "dev", "-p", String(port)], {
    env: {
      ...process.env,
      // Placeholders only where there is no .env.local; next build/dev
      // refuse to start without them.
      ...(existsSync(".env.local")
        ? {}
        : { NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321", NEXT_PUBLIC_SUPABASE_ANON_KEY: "e2e" }),
    },
    stdio: "ignore",
    detached: true,
  });
  // Compile the page once before the tests start their clocks.
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(base + "/");
      if (r.ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
}

const code = await new Promise((resolve) => {
  const t = spawn(process.execPath, ["--test", "--test-concurrency=1", ...files], {
    env: { ...process.env, E2E_BASE_URL: base },
    stdio: "inherit",
  });
  t.on("exit", (c) => resolve(c ?? 1));
});
if (server) {
  try { process.kill(-server.pid); } catch {}
}
process.exit(code);
