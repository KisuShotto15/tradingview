"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Mode = "code" | "password";

export default function LoginPage() {
  const [mode, setMode] = useState<Mode>("code");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [status, setStatus] = useState<"idle" | "loading" | "sent" | "error">("idle");
  const [error, setError] = useState("");
  const supabase = createClient();

  // Una sola cuenta para todas las apps de kisushotto: el codigo llega por correo
  // (como en Portfolio y Health). No se crean cuentas nuevas desde aqui.
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStatus("loading");
    setError("");

    if (mode === "code") {
      if (!codeSent) {
        const { error } = await supabase.auth.signInWithOtp({
          email,
          options: { shouldCreateUser: false },
        });
        if (error) {
          setError(error.message);
          setStatus("error");
        } else {
          setCodeSent(true);
          setStatus("idle");
        }
        return;
      }
      const { error } = await supabase.auth.verifyOtp({ email, token: code.trim(), type: "email" });
      if (error) {
        setError(error.message);
        setStatus("error");
      } else {
        location.href = "/";
      }
      return;
    }

    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      setError(error.message);
      setStatus("error");
    } else {
      location.href = "/";
    }
  }

  return (
    // This page is the app's whole public face: middleware sends every
    // unauthenticated request here, so it is what any crawler or abuse scanner
    // sees. It used to hardcode another product's palette (#131722 navy,
    // #2962ff, #d1d4dc, #787b86) under that product's name, on a credential
    // form — which is the exact shape of a phishing page. It now uses the
    // app's own tokens, which is also what the rest of the app renders in.
    <div className="flex min-h-screen items-center justify-center bg-tv-bg">
      <div className="w-full max-w-sm space-y-8 px-6">
        {/* Brand */}
        <div className="flex flex-col items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="" width={48} height={48} className="rounded-xl" />
          <div className="text-center">
            <h1 className="text-xl font-semibold text-tv-text">Kisu Charts</h1>
            <p className="mt-1 text-sm text-tv-text-muted">Real-time crypto charts</p>
          </div>
        </div>

        {status === "sent" ? (
          <div className="rounded-lg border border-tv-green/30 bg-tv-green/10 p-4 text-center text-sm text-tv-green">
            Check your email.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Mode tabs */}
            <div className="flex rounded-lg border border-tv-border bg-tv-panel p-1">
              {(["code", "password"] as Mode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => { setMode(m); setError(""); setStatus("idle"); setCodeSent(false); }}
                  className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-colors ${
                    mode === m
                      ? "bg-tv-green text-black"
                      : "text-tv-text-muted hover:text-tv-text"
                  }`}
                >
                  {m === "code" ? "Email code" : "Password"}
                </button>
              ))}
            </div>

            <div className="space-y-3">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@email.com"
                required
                className="w-full rounded-lg border border-tv-border bg-tv-panel px-3 py-2.5 text-sm text-tv-text placeholder-tv-text-muted outline-none transition-colors focus:border-tv-green"
              />

              {mode === "code" && codeSent && (
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Code from your email"
                  required
                  className="w-full rounded-lg border border-tv-border bg-tv-panel px-3 py-2.5 text-sm text-tv-text placeholder-tv-text-muted outline-none transition-colors focus:border-tv-green"
                />
              )}

              {mode === "password" && (
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  required
                  minLength={6}
                  className="w-full rounded-lg border border-tv-border bg-tv-panel px-3 py-2.5 text-sm text-tv-text placeholder-tv-text-muted outline-none transition-colors focus:border-tv-green"
                />
              )}
            </div>

            {error && <p className="text-xs text-tv-red">{error}</p>}

            <button
              type="submit"
              disabled={status === "loading"}
              className="w-full rounded-lg bg-tv-green py-2.5 text-sm font-medium text-black transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {status === "loading"
                ? "Loading…"
                : mode === "code" && !codeSent
                ? "Send code"
                : "Sign in"}
            </button>
          </form>
        )}

        <p className="text-center text-[10px] text-tv-text-muted">
          charts.kisushotto.com
        </p>
      </div>
    </div>
  );
}
