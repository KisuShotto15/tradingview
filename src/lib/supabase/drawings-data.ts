"use client";

import { createClient } from "./client";
import { drawingToRow, rowToDrawing } from "@/lib/drawings/serialize";
import type { Drawing } from "@/lib/drawings/types";

export async function loadDrawings(): Promise<Drawing[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("user_drawings")
    .select("id, symbol, kind, data, alert");
  if (error || !data) return [];
  return data
    .map((row) =>
      rowToDrawing({
        id: row.id,
        symbol: row.symbol,
        kind: row.kind,
        data: row.data ?? {},
        alert: row.alert ?? null,
      }),
    )
    // Restore stacking order. Legacy rows without `z` default to 0 and keep
    // their relative DB order (Array.prototype.sort is stable).
    .sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
}

export async function insertDrawing(d: Drawing) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  const row = drawingToRow(d);
  await supabase.from("user_drawings").insert({ ...row, user_id: user.id });
}

export async function updateDrawingCloud(d: Drawing) {
  const supabase = createClient();
  const row = drawingToRow(d);
  await supabase
    .from("user_drawings")
    .update({
      data: row.data,
      alert: row.alert,
      updated_at: new Date().toISOString(),
    })
    .eq("id", d.id);
}

export async function deleteDrawingCloud(id: string) {
  const supabase = createClient();
  await supabase.from("user_drawings").delete().eq("id", id);
}

/** Delete a set of drawings by id (clearing one layout's drawings). */
export async function deleteDrawingsCloud(ids: string[]) {
  if (ids.length === 0) return;
  const supabase = createClient();
  for (let i = 0; i < ids.length; i += 100) {
    await supabase.from("user_drawings").delete().in("id", ids.slice(i, i + 100));
  }
}
