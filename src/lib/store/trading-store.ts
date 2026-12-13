"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { isPerp, cleanSym } from "@/lib/binance/rest";
import { useChartStore } from "@/lib/store/chart-store";
import { useMobileStore } from "@/lib/store/mobile-store";
import {
  JournalError, clearJournalSession, hasJournalSession, journalToken, openCookieSession, setJournalToken,
} from "@/lib/journal/client";
import {
  accountView,
  execCancel,
  execClose,
  execOrder,
  execPreview,
  execStatus,
  execStop,
  execTp,
  pickAccount,
  positionSide,
  toExecSide,
  type ExecAccount,
  type ExecOrderBody,
  type ExecOrderResult,
  type ExecStatus,
  type ExecStrategy,
} from "@/lib/journal/exec";
import type {
  Order,
  Position,
  AssetBalance,
  OrderSide,
  OrderType,
  Exchange,
} from "@/lib/binance/trading-types";

/**
 * Trading state. Every order goes through the trade journal's gateway
 * (`/exec/*`, see `src/lib/journal/exec.ts`): it holds the exchange keys, sizes
 * the position from the account's risk budget and refuses anything that breaks
 * a rule. This store never sees a key, never picks a quantity or a leverage,
 * and never talks to an exchange.
 */
export interface OrderForm {
  side: OrderSide;
  /** MARKET or LIMIT: the only entries the gateway takes. */
  type: OrderType;
  /** LIMIT price. */
  price: string;
  /** The gateway requires a stop and a target on every order; these stay on. */
  slEnabled: boolean;
  /** Stop-loss price. */
  sl: string;
  tpEnabled: boolean;
  /** Take-profit price. */
  tp: string;
  /** Checklist items ticked, by their exact text in the journal's rules. */
  checklist: string[];
  /** Why this trade: saved on the journal's ledger with it. */
  notes: string;
}

interface TradingState {
  /** The journal account orders go to (Binance or Bitget). */
  exchange: Exchange;
  /** A journal token is stored on this device. */
  hasToken: boolean;
  /** The last status request succeeded. */
  isConnected: boolean;
  /** The gateway's last status, as it came. */
  status: ExecStatus | null;
  /** The account behind `exchange` in that status. */
  account: ExecAccount | null;

  // Data, mapped onto the shapes the chart and the panels draw
  orders: Order[];
  positions: Position[];
  balance: AssetBalance[];
  /** Every open futures position on the account, whatever is charted. */
  allPositions: Position[];

  // UI
  form: OrderForm;
  tradingPanelOpen: boolean;
  connectDialogOpen: boolean;
  isLoading: boolean;
  lastError: string | null;
  /** The gateway's dry run of the order in the form. */
  preview: ExecOrderResult | null;
  previewError: string | null;
  /** Position shown in the typed TP/SL editor (right-click on its line). */
  editingPosition: { symbol: string; position: Position } | null;

  // Actions
  setExchange: (exchange: Exchange) => void;
  /** Stores the journal token and loads the account. */
  connect: (token: string, symbol: string) => Promise<{ ok: boolean; error?: string }>;
  disconnect: () => void;
  /** Re-reads whether a token is stored (another tab, the journal panel). */
  refreshToken: () => void;
  setTradingPanelOpen: (v: boolean) => void;
  setConnectDialogOpen: (v: boolean) => void;
  openPositionEdit: (symbol: string, position: Position) => void;
  closePositionEdit: () => void;
  updateForm: (patch: Partial<OrderForm>) => void;
  resetForm: (price?: number) => void;

  /** Derives `positions` (scoped to `symbol`) from `allPositions`. */
  syncPositionsFromAll: (symbol: string) => void;
  /** One `/exec/status` read; `fresh` makes the gateway ask the exchange. */
  syncAccount: (symbol: string, fresh?: boolean) => Promise<void>;

  previewOrder: (symbol: string) => Promise<void>;
  placeOrder: (
    symbol: string,
    overrides?: Partial<OrderForm>,
  ) => Promise<{ ok: boolean; error?: string; simulated?: boolean }>;
  cancelOrder: (symbol: string, orderId: number | string) => Promise<{ ok: boolean; error?: string }>;
  /** Close `pct` percent of a position at market (100 by default). */
  closePosition: (symbol: string, position: Position, pct?: number) => Promise<{ ok: boolean; error?: string }>;
  /** Move the stop (only ever toward less risk) and/or the target. */
  setPositionTpSl: (
    symbol: string,
    position: Position,
    args: { tp?: number | null; sl?: number | null },
  ) => Promise<{ ok: boolean; error?: string }>;
}

function defaultForm(): OrderForm {
  return {
    side: "BUY",
    type: "LIMIT",
    price: "",
    slEnabled: true,
    sl: "",
    tpEnabled: true,
    tp: "",
    checklist: [],
    notes: "",
  };
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Only Binance and Bitget accounts trade through the gateway. */
const tradable = (ex: unknown): ex is Exchange => ex === "binance" || ex === "bitget";

export const useTradingStore = create<TradingState>()(
  persist(
    (set, get) => {
      /** Writes the status and the chosen account's mapped data. */
      function apply(st: ExecStatus, symbol: string) {
        const acc = pickAccount(st.accounts, get().exchange);
        const exchange = (acc?.exchange as Exchange | undefined) ?? get().exchange;
        const view = accountView(st, exchange);
        set({
          status: st,
          account: acc,
          exchange,
          isConnected: true,
          allPositions: view.positions,
          orders: view.orders,
          balance: view.balance,
        });
        get().syncPositionsFromAll(symbol);
      }

      function strategy(): ExecStrategy {
        return get().account?.profile === "swing" ? "swing" : "vwap";
      }

      /** The order in the form, as the gateway takes it. */
      function body(symbol: string, f: OrderForm): ExecOrderBody {
        const perp = isPerp(symbol);
        const limit = f.type !== "MARKET";
        return {
          strategy: strategy(),
          exchange: get().exchange,
          market: perp ? "futures" : "spot",
          symbol: cleanSym(symbol),
          side: toExecSide(f.side),
          type: limit ? "limit" : "market",
          entry: limit ? parseFloat(f.price) || null : null,
          stop: parseFloat(f.sl) || 0,
          tp: parseFloat(f.tp) || 0,
          checklist: f.checklist,
          notes: f.notes.trim() || null,
        };
      }

      /** After an action the gateway's cached status is stale: ask for a fresh one. */
      function refreshAfter(symbol: string) {
        void get().syncAccount(symbol, true);
      }

      return {
        exchange: "binance",
        hasToken: false,
        isConnected: false,
        status: null,
        account: null,
        orders: [],
        positions: [],
        allPositions: [],
        balance: [],
        form: defaultForm(),
        tradingPanelOpen: false,
        connectDialogOpen: false,
        isLoading: false,
        lastError: null,
        preview: null,
        previewError: null,
        editingPosition: null,

        setExchange: (exchange) => {
          const st = get().status;
          set({ exchange, preview: null });
          if (st) apply(st, useChartStore.getState().symbol);
        },
        connect: async (token, symbol) => {
          const t = token.trim();
          if (!(await openCookieSession(t))) setJournalToken(t);
          set({ hasToken: hasJournalSession(), lastError: null });
          await get().syncAccount(symbol, true);
          const { isConnected, lastError } = get();
          return isConnected ? { ok: true } : { ok: false, error: lastError ?? "Could not reach the journal" };
        },
        disconnect: () => {
          clearJournalSession();
          set({
            hasToken: false, isConnected: false, status: null, account: null,
            orders: [], positions: [], allPositions: [], balance: [], preview: null,
          });
        },
        refreshToken: () => {
          set({ hasToken: hasJournalSession() });
          // A token stored by an older build is moved into the cookie once.
          const legacy = journalToken();
          if (legacy) void openCookieSession(legacy);
        },
        setTradingPanelOpen: (v) => set({ tradingPanelOpen: v }),
        setConnectDialogOpen: (v) => set({ connectDialogOpen: v }),
        openPositionEdit: (symbol, position) => {
          set({ editingPosition: { symbol, position } });
          useChartStore.getState().setRightSidebarTab("trade");
          useMobileStore.getState().setTab("trade");
        },
        closePositionEdit: () => set({ editingPosition: null }),
        updateForm: (patch) => set((s) => ({ form: { ...s.form, ...patch } })),
        resetForm: (price) =>
          set((s) => ({
            form: {
              ...defaultForm(),
              side: s.form.side,
              type: s.form.type,
              price: price ? String(price) : "",
            },
            preview: null,
          })),

        syncPositionsFromAll: (symbol) => {
          if (!isPerp(symbol)) {
            if (get().positions.length) set({ positions: [] });
            return;
          }
          const sym = cleanSym(symbol);
          set({ positions: get().allPositions.filter((p) => p.symbol === sym) });
        },

        syncAccount: async (symbol, fresh = false) => {
          if (!hasJournalSession()) {
            set({ hasToken: false, isConnected: false });
            return;
          }
          try {
            apply(await execStatus(fresh), symbol);
          } catch (e) {
            const auth = e instanceof JournalError && (e.status === 401 || e.status === 403);
            set({ isConnected: false, lastError: message(e), ...(auth ? { hasToken: false } : {}) });
            if (auth) clearJournalSession();
          }
        },

        previewOrder: async (symbol) => {
          const f = get().form;
          if (!(parseFloat(f.sl) > 0) || !(parseFloat(f.tp) > 0)) {
            set({ preview: null, previewError: null });
            return;
          }
          try {
            const res = await execPreview(body(symbol, f));
            set({ preview: res, previewError: null });
          } catch (e) {
            set({ preview: null, previewError: message(e) });
          }
        },

        placeOrder: async (symbol, overrides) => {
          if (!get().isConnected) return { ok: false, error: "Connect the journal first." };
          const f = { ...get().form, ...overrides };
          set({ isLoading: true, lastError: null });
          try {
            const res = await execOrder(body(symbol, f));
            if (!res.ok) {
              const error = res.errors?.join(" · ") || "The journal refused the order";
              set({ isLoading: false, lastError: error, preview: res });
              return { ok: false, error };
            }
            set({ isLoading: false, preview: null });
            refreshAfter(symbol);
            return { ok: true, simulated: !!res.simulated };
          } catch (e) {
            set({ isLoading: false, lastError: message(e) });
            return { ok: false, error: message(e) };
          }
        },

        cancelOrder: async (symbol, orderId) => {
          const o = get().orders.find((x) => String(x.orderId) === String(orderId));
          try {
            await execCancel(
              o?.tradeId ? { id: o.tradeId } : { exchange: get().exchange, order_id: String(orderId) },
            );
            refreshAfter(symbol);
            return { ok: true };
          } catch (e) {
            set({ lastError: message(e) });
            return { ok: false, error: message(e) };
          }
        },

        closePosition: async (symbol, position, pct = 100) => {
          try {
            await execClose({
              exchange: get().exchange, market: "futures", symbol: position.symbol,
              side: positionSide(position), pct,
            });
            refreshAfter(symbol);
            return { ok: true };
          } catch (e) {
            set({ lastError: message(e) });
            return { ok: false, error: message(e) };
          }
        },

        setPositionTpSl: async (symbol, position, { tp, sl }) => {
          const where = {
            exchange: get().exchange, market: "futures", symbol: position.symbol, side: positionSide(position),
          };
          try {
            // The gateway keeps a stop on every position: it can move, never go.
            if (sl === null) throw new Error("A stop cannot be removed, only moved toward less risk.");
            if (sl !== undefined) await execStop({ ...where, stop: sl });
            if (tp !== undefined) await execTp({ ...where, tp });
            refreshAfter(symbol);
            return { ok: true };
          } catch (e) {
            set({ lastError: message(e) });
            refreshAfter(symbol);
            return { ok: false, error: message(e) };
          }
        },
      };
    },
    {
      name: "trading-store",
      version: 3,
      partialize: (s) => ({ exchange: s.exchange, tradingPanelOpen: s.tradingPanelOpen }),
      // v3 trades through the journal. Earlier versions stored exchange API
      // keys here; only the two harmless fields survive the migration, and the
      // next write replaces the stored value, keys included.
      migrate: ((persisted: unknown) => {
        const p = (persisted ?? {}) as Record<string, unknown>;
        return {
          exchange: tradable(p.exchange) ? p.exchange : "binance",
          tradingPanelOpen: p.tradingPanelOpen === true,
        };
      }) as never,
    },
  ),
);
