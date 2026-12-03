import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import { diffAlerts, mergeAlerts, type AlertRow } from "./sync";
import type { PriceAlert } from "@/lib/store/alerts-store";

const alert = (id: string, updatedAt: number, extra: Partial<PriceAlert> = {}): PriceAlert => ({
  id, symbol: "BTCUSDT", condition: "crossing", value: 100, trigger: "once", expiresAt: null,
  message: "", sound: true, toast: true, enabled: true, createdAt: 1, updatedAt, ...extra,
});
const row = (a: PriceAlert): AlertRow => ({ id: a.id, symbol: a.symbol, enabled: a.enabled, deleted: false, data: a, updated_ms: a.updatedAt! });

describe("mergeAlerts", () => {
  it("keeps alerts from both sides and pushes the local-only ones", () => {
    const m = mergeAlerts([alert("a", 5)], {}, [row(alert("b", 5))]);
    expect(m.alerts.map((a) => a.id).sort()).toEqual(["a", "b"]);
    expect(m.push.map((r) => r.id)).toEqual(["a"]);
  });
  it("takes the newer copy of a shared alert", () => {
    const m = mergeAlerts([alert("a", 5, { value: 1 })], {}, [row(alert("a", 9, { value: 2 }))]);
    expect(m.alerts[0].value).toBe(2);
    expect(m.push.length).toBe(0);
    const n = mergeAlerts([alert("a", 9, { value: 1 })], {}, [row(alert("a", 5, { value: 2 }))]);
    expect(n.alerts[0].value).toBe(1);
    expect(n.push.length).toBe(1);
  });
  it("a cloud tombstone removes the local copy", () => {
    const m = mergeAlerts([alert("a", 5)], {}, [{ id: "a", symbol: "", enabled: false, deleted: true, data: null, updated_ms: 7 }]);
    expect(m.alerts.length).toBe(0);
    expect(m.deleted.a).toBe(7);
  });
  it("a local deletion reaches the cloud", () => {
    const m = mergeAlerts([], { a: 8 }, [row(alert("a", 5))]);
    expect(m.alerts.length).toBe(0);
    expect(m.push[0].deleted).toBe(true);
  });
  it("a trigger seen by the watcher (newer, disabled) wins", () => {
    const m = mergeAlerts([alert("a", 5)], {}, [row(alert("a", 6, { enabled: false }))]);
    expect(m.alerts[0].enabled).toBe(false);
  });
});

describe("diffAlerts", () => {
  it("lists changed, new and deleted alerts only", () => {
    const a = alert("a", 1), b = alert("b", 1);
    const b2 = { ...b, value: 3 };
    const rows = diffAlerts({ alerts: [a, b], deleted: {} }, { alerts: [a, b2, alert("c", 2)], deleted: { d: 4 } });
    expect(rows.map((r) => r.id)).toEqual(["b", "c", "d"]);
  });
});
