"use client";

import { createClient } from "./client";
import type { AlertRow } from "@/lib/alerts/sync";

/** Every alert row of the signed-in user, tombstones included. Null on error. */
export async function loadAlertRows(): Promise<AlertRow[] | null> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("user_alerts")
    .select("id, symbol, enabled, deleted, data, updated_ms");
  if (error || !data) return null;
  return data.map((r) => ({ ...r, updated_ms: Number(r.updated_ms) })) as AlertRow[];
}

export async function upsertAlertRows(rows: AlertRow[]): Promise<boolean> {
  if (rows.length === 0) return true;
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;
  const { error } = await supabase
    .from("user_alerts")
    .upsert(rows.map((r) => ({ ...r, user_id: user.id })), { onConflict: "user_id,id" });
  return !error;
}
