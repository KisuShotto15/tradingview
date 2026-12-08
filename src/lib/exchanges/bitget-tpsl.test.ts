import { afterEach, describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import { bitgetSetPositionTpSl, pickTpSlOrders, type RawBitgetPlanOrder } from "./bitget";

const plan = (planType: string, orderId: string, posSide = "long"): RawBitgetPlanOrder => ({
  orderId, symbol: "BTCUSDT", planType, triggerPrice: "1", side: "sell", posSide,
});

describe("pickTpSlOrders", () => {
  it("splits the position-level stop from partial ones, by side in hedge mode", () => {
    const list = [plan("pos_loss", "a"), plan("loss_plan", "b"), plan("pos_profit", "c"), plan("pos_loss", "d", "short"), plan("moving_plan", "e")];
    const sl = pickTpSlOrders(list, "sl", true, true);
    expect(sl.position?.orderId).toBe("a");
    expect(sl.others.map((o) => o.orderId)).toEqual(["b"]);
    expect(pickTpSlOrders(list, "sl", true, false).position?.orderId).toBe("d");
    expect(pickTpSlOrders(list, "tp", true, true).position?.orderId).toBe("c");
  });
});

describe("bitgetSetPositionTpSl", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });
  const creds = { apiKey: "k", apiSecret: "s", passphrase: "p", testnet: false };

  function stub(listed: RawBitgetPlanOrder[], fail: string[] = []) {
    const calls: { path: string; body: Record<string, unknown> }[] = [];
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      const path = new URL(url).pathname;
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      calls.push({ path, body });
      const data =
        path.endsWith("/account/account") ? { marginMode: "crossed", posMode: "one_way_mode" }
        : path.endsWith("/orders-plan-pending") ? { entrustedList: listed }
        : { orderId: "new" };
      if (fail.some((f) => path.endsWith(f))) return new Response(JSON.stringify({ code: "40001", msg: "nope", data: null }));
      return new Response(JSON.stringify({ code: "00000", msg: "success", data }));
    }) as typeof fetch;
    return calls;
  }

  it("moves an existing position stop in place", async () => {
    const calls = stub([plan("pos_loss", "a", "net")]);
    await bitgetSetPositionTpSl(creds, "BTCUSDT", { sl: 47547.3, long: true });
    const writes = calls.filter((c) => !c.path.endsWith("pending") && !c.path.endsWith("/account"));
    expect(writes.map((c) => c.path.split("/").pop())).toEqual(["modify-tpsl-order"]);
    expect(writes[0].body.orderId).toBe("a");
    expect(writes[0].body.triggerPrice).toBe("47547.3");
  });

  it("places one when the position has no stop, and replaces it if a modify is refused", async () => {
    let calls = stub([]);
    await bitgetSetPositionTpSl(creds, "BTCUSDT", { sl: 100, long: true });
    const place = calls.find((c) => c.path.endsWith("place-tpsl-order"));
    expect(place?.body.planType).toBe("pos_loss");
    expect(place?.body.holdSide).toBe("buy");

    calls = stub([plan("pos_loss", "a", "net")], ["modify-tpsl-order"]);
    await bitgetSetPositionTpSl(creds, "BTCUSDT", { sl: 100, long: true });
    const names = calls.map((c) => c.path.split("/").pop());
    expect(names.slice(-3)).toEqual(["modify-tpsl-order", "cancel-plan-order", "place-tpsl-order"]);
  });

  it("clears with null and reports a refusal", async () => {
    let calls = stub([plan("pos_profit", "c", "net")]);
    await bitgetSetPositionTpSl(creds, "BTCUSDT", { tp: null, long: true });
    expect(calls.find((c) => c.path.endsWith("cancel-plan-order"))?.body.orderIdList).toEqual([{ orderId: "c" }]);

    calls = stub([], ["place-tpsl-order"]);
    let err = "";
    await bitgetSetPositionTpSl(creds, "BTCUSDT", { sl: 100, long: true }).catch((e) => (err = String(e)));
    expect(err.includes("nope")).toBe(true);
  });
});
