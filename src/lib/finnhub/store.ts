"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

/**
 * The user's own Finnhub API key, kept on this device only.
 *
 * Deliberately NOT part of `chart-store` and never mirrored to Supabase: it is
 * a credential, and the cloud copy of chart settings is a plain JSON row.
 */
interface FinnhubState {
  key: string;
  setKey: (key: string) => void;
}

export const useFinnhubStore = create<FinnhubState>()(
  persist(
    (set) => ({
      key: "",
      setKey: (key) => set({ key: key.trim() }),
    }),
    { name: "finnhub-key" },
  ),
);

/** Non-hook read, for code that runs outside React (REST helpers, sockets). */
export function getFinnhubKey(): string {
  return useFinnhubStore.getState().key;
}
