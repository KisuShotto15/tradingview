"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { NumberInput } from "@/components/ui/number-input";
import { Button } from "@/components/ui/button";
import { ColorPicker } from "@/components/ui/color-picker";
import { cn } from "@/lib/utils";
import { X } from "lucide-react";
import {
  hasPresets,
  pickPreset,
  presetSummary,
  samePreset,
} from "@/lib/indicators/presets";
import {
  useChartStore,
  DEFAULT_CONFIG,
  DEFAULT_SQUEEZE_STYLE,
  DEFAULT_KEY_LEVELS,
  DEFAULT_VWAP_STYLE,
  DEFAULT_VRVP_STYLE,
  type IndicatorKey,
  type IndicatorConfig,
  type AdxStyle,
  type UserEMA,
  type SqueezeStyle,
  type KeyLevelsConfig,
  type KeyLevelSessions,
  type SessionLevelConfig,
  withKeyLevelDefaults,
} from "@/lib/store/chart-store";
import { parseSessionTime } from "@/lib/indicators/keylevels";

const TITLES: Record<IndicatorKey, string> = {
  rsi: "RSI",
  stochrsi: "Stochastic RSI",
  macd: "MACD",
  volume: "Volume",
  adx: "ADX",
  squeeze: "Squeeze Momentum",
  vumanchu: "VuManChu Cipher B",
  obv: "On-Balance Volume",
  keylevels: "Key Levels & Sessions",
  vwap: "Anchored VWAP",
  vrvp: "Visible Range Volume Profile",
  walls: "Order Walls",
};

export function IndicatorSettingsDialog() {
  const target = useChartStore((s) => s.settingsTarget);
  const setTarget = useChartStore((s) => s.setSettingsTarget);
  const config = useChartStore((s) => s.config);
  const setConfig = useChartStore((s) => s.setConfig);
  const userEMAs = useChartStore((s) => s.userEMAs);
  const updateUserEMA = useChartStore((s) => s.updateUserEMA);

  const open = target !== null;
  const isEMA = typeof target === "object" && target !== null && target.kind === "ema";
  const emaInstance = isEMA ? userEMAs.find((e) => e.id === target.id) ?? null : null;

  const indicatorKey = !isEMA && target ? (target as IndicatorKey) : null;
  const titleText = isEMA
    ? `EMA ${emaInstance?.period ?? ""}`
    : indicatorKey
      ? TITLES[indicatorKey]
      : "";

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) setTarget(null);
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-sm overflow-y-auto bg-tv-panel">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">
            {titleText} — Settings
          </DialogTitle>
        </DialogHeader>
        {isEMA && emaInstance && (
          <EMAForm
            instance={emaInstance}
            onSave={(patch) => {
              updateUserEMA(emaInstance.id, patch);
              setTarget(null);
            }}
            onClose={() => setTarget(null)}
          />
        )}
        {indicatorKey && (
          <SettingsForm
            target={indicatorKey}
            config={config}
            onSave={(patch) => {
              setConfig(patch);
              setTarget(null);
            }}
            onReset={() => {
              // Only this study's inputs: resetting the RSI used to put the
              // MACD, ADX and every other study back to defaults too.
              setConfig(pickPreset(indicatorKey, DEFAULT_CONFIG));
              setTarget(null);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function EMAForm({
  instance,
  onSave,
  onClose,
}: {
  instance: UserEMA;
  onSave: (patch: Partial<UserEMA>) => void;
  onClose: () => void;
}) {
  const [period, setPeriod] = useState(instance.period);
  const [color, setColor] = useState(instance.color);
  const [lineWidth, setLineWidth] = useState(instance.lineWidth);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- re-seeds local state when its source changes; intended
    setPeriod(instance.period);
    setColor(instance.color);
    setLineWidth(instance.lineWidth);
  }, [instance]);

  return (
    <div className="flex flex-col gap-3">
      <Field
        label="Period"
        value={period}
        min={2}
        max={500}
        onChange={(n) => setPeriod(n)}
      />
      <div className="flex items-center justify-between gap-3">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-tv-text-muted">
          Color
        </span>
        <ColorPicker value={color} onChange={(v) => setColor(v)} />
      </div>
      <label className="flex items-center justify-between gap-3">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-tv-text-muted">
          Line width
        </span>
        <div className="flex items-center gap-1">
          {[1, 2, 3].map((w) => (
            <button
              key={w}
              onClick={() => setLineWidth(w)}
              className={`h-6 w-6 rounded text-[10px] ${
                lineWidth === w
                  ? "bg-tv-text/15 text-tv-text"
                  : "text-tv-text-muted hover:bg-tv-panel-hover"
              }`}
            >
              {w}
            </button>
          ))}
        </div>
      </label>

      <div className="mt-2 flex items-center justify-between">
        <Button
          variant="ghost"
          size="sm"
          onClick={onClose}
          className="text-tv-text-muted hover:text-tv-text"
        >
          Cancel
        </Button>
        <Button
          size="sm"
          onClick={() =>
            onSave({
              period: clamp(period, 2, 500),
              color,
              lineWidth,
            })
          }
          className="bg-tv-blue hover:bg-tv-blue/90"
        >
          Apply
        </Button>
      </div>
    </div>
  );
}

interface FormProps {
  target: IndicatorKey;
  config: IndicatorConfig;
  onSave: (patch: Partial<IndicatorConfig>) => void;
  onReset: () => void;
}

function SettingsForm({ target, config, onSave, onReset }: FormProps) {
  const [draft, setDraft] = useState<IndicatorConfig>({ ...config });

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- re-seeds local state when its source changes; intended
    setDraft({ ...config });
  }, [config, target]);

  function save() {
    if (target === "rsi")
      onSave({
        rsi: clamp(draft.rsi, 2, 100),
        rsiMaLength: clamp(draft.rsiMaLength, 1, 100),
        rsiUpperZone: clamp(draft.rsiUpperZone, 51, 100),
        rsiLowerZone: clamp(draft.rsiLowerZone, 0, 49),
      });
    else if (target === "stochrsi")
      onSave({
        stochRsiLength: clamp(draft.stochRsiLength, 2, 100),
        stochRsiStochLength: clamp(draft.stochRsiStochLength, 2, 100),
        stochRsiK: clamp(draft.stochRsiK, 1, 50),
        stochRsiD: clamp(draft.stochRsiD, 1, 50),
      });
    else if (target === "macd")
      onSave({
        macdFast: clamp(draft.macdFast, 2, 100),
        macdSlow: clamp(draft.macdSlow, 2, 200),
        macdSignal: clamp(draft.macdSignal, 2, 100),
      });
    else if (target === "adx")
      onSave({
        adx: clamp(draft.adx, 2, 100),
        adxDiLen: clamp(draft.adxDiLen, 2, 100),
        adxKeyLevel: clamp(draft.adxKeyLevel, 1, 100),
      });
    else if (target === "squeeze")
      onSave({
        squeezeBB: clamp(draft.squeezeBB, 2, 200),
        squeezeBBMult: clamp(draft.squeezeBBMult, 0.1, 10),
        squeezeKC: clamp(draft.squeezeKC, 2, 200),
        squeezeKCMult: clamp(draft.squeezeKCMult, 0.1, 10),
      });
    else if (target === "vumanchu")
      onSave({
        vumanchuChannelLen: clamp(draft.vumanchuChannelLen, 2, 100),
        vumanchuAvgLen: clamp(draft.vumanchuAvgLen, 2, 100),
        vumanchuMaLen: clamp(draft.vumanchuMaLen, 1, 50),
        vumanchuMfiPeriod: clamp(draft.vumanchuMfiPeriod, 2, 300),
        vumanchuMfiMult: clamp(draft.vumanchuMfiMult, 1, 5000),
        vumanchuMfiPosY: clamp(draft.vumanchuMfiPosY, -100, 100),
        vumanchuShowRsi: draft.vumanchuShowRsi,
        vumanchuShowStoch: draft.vumanchuShowStoch,
      });
    else if (target === "walls") {
      const minQty = clamp(draft.wallsMinQty, 10, 100000);
      onSave({
        wallsMinQty: minQty,
        wallsMaxQty: Math.max(minQty + 1, clamp(draft.wallsMaxQty, 11, 1000000)),
        wallsMinAge: clamp(draft.wallsMinAge, 0, 300),
        wallsHistory: draft.wallsHistory,
        wallsProfile: draft.wallsProfile,
        wallsLabels: draft.wallsLabels,
        wallsCoinbase: draft.wallsCoinbase,
        wallsMaxAuto: draft.wallsMaxAuto,
      });
    } else {
      // Studies whose settings apply as they are edited (volume, OBV, VWAP,
      // VRVP, key levels) have no draft to commit, but Apply must still close
      // the dialog: with no branch here it did nothing at all.
      onSave({});
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {hasPresets(target) && (
        <PresetSection target={target} draft={draft} onPick={(values) => setDraft((d) => ({ ...d, ...values }))} />
      )}
      {target === "vumanchu" && (
        <>
          <SectionLabel>Inputs</SectionLabel>
          <div className="grid grid-cols-2 gap-2">
            <Field
              label="Channel length"
              value={draft.vumanchuChannelLen}
              onChange={(n) => setDraft((d) => ({ ...d, vumanchuChannelLen: n }))}
            />
            <Field
              label="Average length"
              value={draft.vumanchuAvgLen}
              onChange={(n) => setDraft((d) => ({ ...d, vumanchuAvgLen: n }))}
            />
            <Field
              label="MA length"
              value={draft.vumanchuMaLen}
              onChange={(n) => setDraft((d) => ({ ...d, vumanchuMaLen: n }))}
            />
            <Field
              label="MFI period"
              value={draft.vumanchuMfiPeriod}
              onChange={(n) => setDraft((d) => ({ ...d, vumanchuMfiPeriod: n }))}
            />
            <Field
              label="MFI area multiplier"
              value={draft.vumanchuMfiMult}
              min={1}
              max={5000}
              onChange={(n) => setDraft((d) => ({ ...d, vumanchuMfiMult: n }))}
            />
            <FloatField
              label="MFI area Y pos"
              value={draft.vumanchuMfiPosY}
              min={-100}
              max={100}
              onChange={(n) => setDraft((d) => ({ ...d, vumanchuMfiPosY: n }))}
            />
          </div>
          <Toggle
            label="Show RSI"
            value={draft.vumanchuShowRsi}
            onChange={(v) => setDraft((d) => ({ ...d, vumanchuShowRsi: v }))}
          />
          <Toggle
            label="Show Stochastic RSI"
            value={draft.vumanchuShowStoch}
            onChange={(v) => setDraft((d) => ({ ...d, vumanchuShowStoch: v }))}
          />
          <OverlaySection target="vumanchu" />
        </>
      )}
      {target === "walls" && (
        <>
          <p className="text-xs text-tv-text-muted">
            Resting limit orders in the BTC spot book: Binance BTCUSDT, plus Coinbase BTC-USD when it is
            combined. Sizes are in BTC per $10 bucket; the history is recorded on this device only while the
            indicator is on.
          </p>
          <SectionLabel>Inputs</SectionLabel>
          <div className="grid grid-cols-2 gap-2">
            <Field
              label="Min wall (BTC)"
              value={draft.wallsMinQty}
              min={10}
              max={100000}
              onChange={(n) => setDraft((d) => ({ ...d, wallsMinQty: n }))}
            />
            <div>
              <Field
                label="Blue from (BTC)"
                value={draft.wallsMaxQty}
                min={11}
                max={1000000}
                onChange={(n) => setDraft((d) => ({ ...d, wallsMaxQty: n }))}
              />
            </div>
            <Field
              label="Min resting time (s)"
              value={draft.wallsMinAge}
              min={0}
              max={300}
              onChange={(n) => setDraft((d) => ({ ...d, wallsMinAge: n }))}
            />
          </div>
          <Toggle
            label="Green scale fits the walls in view (Auto)"
            value={draft.wallsMaxAuto}
            onChange={(v) => setDraft((d) => ({ ...d, wallsMaxAuto: v }))}
          />
          <Toggle
            label="Combine Coinbase BTC-USD"
            value={draft.wallsCoinbase}
            onChange={(v) => setDraft((d) => ({ ...d, wallsCoinbase: v }))}
          />
          <Toggle
            label="History heatmap"
            value={draft.wallsHistory}
            onChange={(v) => setDraft((d) => ({ ...d, wallsHistory: v }))}
          />
          <Toggle
            label="Current book on the right"
            value={draft.wallsProfile}
            onChange={(v) => setDraft((d) => ({ ...d, wallsProfile: v }))}
          />
          <Toggle
            label="Show sizes"
            value={draft.wallsLabels}
            onChange={(v) => setDraft((d) => ({ ...d, wallsLabels: v }))}
          />
        </>
      )}
      {target === "rsi" && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Field
              label="Period"
              value={draft.rsi}
              onChange={(n) => setDraft((d) => ({ ...d, rsi: n }))}
            />
            <Field
              label="MA length"
              value={draft.rsiMaLength}
              onChange={(n) => setDraft((d) => ({ ...d, rsiMaLength: n }))}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field
              label="Upper zone"
              value={draft.rsiUpperZone}
              onChange={(n) => setDraft((d) => ({ ...d, rsiUpperZone: n }))}
            />
            <Field
              label="Lower zone"
              value={draft.rsiLowerZone}
              onChange={(n) => setDraft((d) => ({ ...d, rsiLowerZone: n }))}
            />
          </div>
          <OverlaySection target="rsi" />
        </>
      )}
      {target === "stochrsi" && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Field
              label="K"
              value={draft.stochRsiK}
              onChange={(n) => setDraft((d) => ({ ...d, stochRsiK: n }))}
            />
            <Field
              label="D"
              value={draft.stochRsiD}
              onChange={(n) => setDraft((d) => ({ ...d, stochRsiD: n }))}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field
              label="RSI length"
              value={draft.stochRsiLength}
              onChange={(n) => setDraft((d) => ({ ...d, stochRsiLength: n }))}
            />
            <Field
              label="Stochastic length"
              value={draft.stochRsiStochLength}
              onChange={(n) =>
                setDraft((d) => ({ ...d, stochRsiStochLength: n }))
              }
            />
          </div>
          <OverlaySection target="stochrsi" />
        </>
      )}
      {target === "macd" && (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Field
              label="Fast"
              value={draft.macdFast}
              onChange={(n) => setDraft((d) => ({ ...d, macdFast: n }))}
            />
            <Field
              label="Slow"
              value={draft.macdSlow}
              onChange={(n) => setDraft((d) => ({ ...d, macdSlow: n }))}
            />
            <Field
              label="Signal"
              value={draft.macdSignal}
              onChange={(n) => setDraft((d) => ({ ...d, macdSignal: n }))}
            />
          </div>
          <OverlaySection target="macd" />
        </>
      )}
      {target === "adx" && (
        <>
          <SectionLabel>Inputs</SectionLabel>
          <div className="grid grid-cols-3 gap-2">
            <Field
              label="ADX Smoothing"
              value={draft.adx}
              onChange={(n) => setDraft((d) => ({ ...d, adx: n }))}
            />
            <Field
              label="DI Length"
              value={draft.adxDiLen}
              onChange={(n) => setDraft((d) => ({ ...d, adxDiLen: n }))}
            />
            <Field
              label="Key Level"
              value={draft.adxKeyLevel}
              onChange={(n) => setDraft((d) => ({ ...d, adxKeyLevel: n }))}
            />
          </div>
          <AdxStyleSection />
          <OverlaySection target="adx" />
        </>
      )}
      {target === "squeeze" && (
        <>
          <SectionLabel>Inputs</SectionLabel>
          <div className="grid grid-cols-2 gap-2">
            <Field
              label="BB length"
              value={draft.squeezeBB}
              onChange={(n) => setDraft((d) => ({ ...d, squeezeBB: n }))}
            />
            <FloatField
              label="BB mult"
              value={draft.squeezeBBMult}
              onChange={(n) => setDraft((d) => ({ ...d, squeezeBBMult: n }))}
            />
            <Field
              label="KC length"
              value={draft.squeezeKC}
              onChange={(n) => setDraft((d) => ({ ...d, squeezeKC: n }))}
            />
            <FloatField
              label="KC mult"
              value={draft.squeezeKCMult}
              onChange={(n) => setDraft((d) => ({ ...d, squeezeKCMult: n }))}
            />
          </div>
          <SqueezeStyleSection />
          <OverlaySection target="squeeze" />
        </>
      )}
      {target === "volume" && (
        <p className="text-xs text-tv-text-muted">
          The volume indicator has no configurable parameters in this version.
        </p>
      )}
      {target === "obv" && (
        <p className="text-xs text-tv-text-muted">
          OBV uses cumulative volume signed by close direction. No parameters.
        </p>
      )}
      {target === "vwap" && <VwapSettings />}
      {target === "vrvp" && <VrvpSettings />}
      {target === "keylevels" && <KeyLevelsSettings />}

      <div className="mt-2 flex items-center justify-between">
        <Button
          variant="ghost"
          size="sm"
          onClick={onReset}
          className="text-tv-text-muted hover:text-tv-text"
        >
          Reset defaults
        </Button>
        <Button size="sm" onClick={save} className="bg-tv-blue hover:bg-tv-blue/90">
          Apply
        </Button>
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  min = 2,
  max = 500,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-tv-text-muted">
        {label}
      </span>
      <NumberInput
        integer
        min={min}
        max={max}
        value={value}
        onValueChange={onChange}
        className="bg-tv-bg tabular-nums"
      />
    </label>
  );
}

function FloatField({
  label,
  value,
  onChange,
  min = 0.1,
  max = 10,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-tv-text-muted">
        {label}
      </span>
      <NumberInput
        step="0.1"
        min={min}
        max={max}
        value={value}
        onValueChange={onChange}
        className="bg-tv-bg tabular-nums"
      />
    </label>
  );
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-1 text-[10px] font-bold uppercase tracking-wider text-tv-text-muted">
      {children}
    </div>
  );
}

function ColorPick({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs text-tv-text">{label}</span>
      <ColorPicker value={value} onChange={onChange} />
    </div>
  );
}

function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-2">
      <span className="text-xs text-tv-text">{label}</span>
      <input
        type="checkbox"
        checked={value}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 cursor-pointer accent-tv-blue"
      />
    </label>
  );
}

const OVERLAY_OPTIONS: { value: IndicatorKey | "own"; label: string }[] = [
  { value: "own", label: "Own pane" },
  { value: "rsi", label: "RSI pane" },
  { value: "stochrsi", label: "Stochastic RSI pane" },
  { value: "macd", label: "MACD pane" },
  { value: "adx", label: "ADX pane" },
  { value: "squeeze", label: "Squeeze pane" },
  { value: "vumanchu", label: "VuManChu pane" },
];

function OverlaySection({ target }: { target: IndicatorKey }) {
  const overlays = useChartStore((s) => s.indicatorOverlays);
  const setIndicatorOverlay = useChartStore((s) => s.setIndicatorOverlay);
  const indicators = useChartStore((s) => s.indicators);
  const current = overlays[target] ?? "own";

  return (
    <div className="flex flex-col gap-2">
      <SectionLabel>Pane</SectionLabel>
      <label className="flex items-center justify-between gap-3">
        <span className="text-xs text-tv-text">Overlay on</span>
        <select
          value={current}
          onChange={(e) =>
            setIndicatorOverlay(target, e.target.value as IndicatorKey | "own")
          }
          className="rounded border border-tv-border bg-tv-bg px-2 py-1 text-xs"
        >
          {OVERLAY_OPTIONS.filter(
            (o) =>
              o.value === "own" ||
              (o.value !== target && indicators[o.value as IndicatorKey]),
          ).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <p className="text-[10px] text-tv-text-muted">
        Place this indicator on top of another indicator&apos;s pane instead of
        its own.
      </p>
    </div>
  );
}

/** Line-width buttons for the ADX style rows. Declared at module level: a
 *  component defined inside another is a new type on every render, which
 *  remounts it each time. */
function WidthPicker({ value, onChange }: { value: 1 | 2 | 3 | 4; onChange: (v: 1 | 2 | 3 | 4) => void }) {
  return (
    <div className="flex items-center gap-1">
      {([1, 2, 3, 4] as const).map((w) => (
        <button
          key={w}
          onClick={() => onChange(w)}
          className={`h-6 w-6 rounded text-[10px] ${
            value === w ? "bg-tv-text/15 text-tv-text" : "text-tv-text-muted hover:bg-tv-panel-hover"
          }`}
        >
          {w}
        </button>
      ))}
    </div>
  );
}

function AdxStyleSection() {
  const style = useChartStore((s) => s.adxStyle);
  const setAdxStyle = useChartStore((s) => s.setAdxStyle);
  const [draft, setDraft] = useState<AdxStyle>(style);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- re-seeds local state when its source changes; intended
  useEffect(() => { setDraft(style); }, [style]);

  function commit(patch: Partial<AdxStyle>) {
    const next = { ...draft, ...patch };
    setDraft(next);
    setAdxStyle(patch);
  }

  return (
    <div className="flex flex-col gap-2">
      <SectionLabel>Style — Lines</SectionLabel>
      <div className="flex items-center justify-between gap-2">
        <Toggle label="ADX" value={draft.showAdx} onChange={(v) => commit({ showAdx: v })} />
        <div className="flex items-center gap-2">
          <WidthPicker value={draft.adxLineWidth ?? 2} onChange={(v) => commit({ adxLineWidth: v })} />
          <ColorPick label="" value={draft.adxColor} onChange={(v) => commit({ adxColor: v })} />
        </div>
      </div>
      <div className="flex items-center justify-between gap-2">
        <Toggle label="+DI" value={draft.showPlusDi} onChange={(v) => commit({ showPlusDi: v })} />
        <div className="flex items-center gap-2">
          <WidthPicker value={draft.diLineWidth ?? 1} onChange={(v) => commit({ diLineWidth: v })} />
          <ColorPick label="" value={draft.plusDiColor} onChange={(v) => commit({ plusDiColor: v })} />
        </div>
      </div>
      <div className="flex items-center justify-between gap-2">
        <Toggle label="-DI" value={draft.showMinusDi} onChange={(v) => commit({ showMinusDi: v })} />
        <div className="flex items-center gap-2">
          <WidthPicker value={draft.diLineWidth ?? 1} onChange={(v) => commit({ diLineWidth: v })} />
          <ColorPick label="" value={draft.minusDiColor} onChange={(v) => commit({ minusDiColor: v })} />
        </div>
      </div>
      <div className="flex items-center justify-between gap-2">
        <Toggle label="Key Level" value={draft.showKeyLevel} onChange={(v) => commit({ showKeyLevel: v })} />
        <div className="flex items-center gap-2">
          <WidthPicker value={draft.keyLevelLineWidth ?? 1} onChange={(v) => commit({ keyLevelLineWidth: v })} />
          <ColorPick label="" value={draft.keyLevelColor} onChange={(v) => commit({ keyLevelColor: v })} />
        </div>
      </div>
    </div>
  );
}

function SqueezeStyleSection() {
  const style = useChartStore((s) => s.squeezeStyle);
  const setSqueezeStyle = useChartStore((s) => s.setSqueezeStyle);
  const [draft, setDraft] = useState<SqueezeStyle>(style);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- re-seeds local state when its source changes; intended
    setDraft(style);
  }, [style]);

  function commit(patch: Partial<SqueezeStyle>) {
    const next = { ...draft, ...patch };
    setDraft(next);
    setSqueezeStyle(patch);
  }

  return (
    <div className="flex flex-col gap-2">
      <SectionLabel>Style — Colors (per-bar, Pine 4-color)</SectionLabel>
      <ColorPick
        label="Color 0 — increasing positive"
        value={draft.momentumIncPos}
        onChange={(v) => commit({ momentumIncPos: v })}
      />
      <ColorPick
        label="Color 1 — decreasing positive"
        value={draft.momentumDecPos}
        onChange={(v) => commit({ momentumDecPos: v })}
      />
      <ColorPick
        label="Color 2 — decreasing negative"
        value={draft.momentumDecNeg}
        onChange={(v) => commit({ momentumDecNeg: v })}
      />
      <ColorPick
        label="Color 3 — increasing negative"
        value={draft.momentumIncNeg}
        onChange={(v) => commit({ momentumIncNeg: v })}
      />

      <SectionLabel>Style — Squeeze dots</SectionLabel>
      <ColorPick
        label="Squeeze on"
        value={draft.squeezeOn}
        onChange={(v) => commit({ squeezeOn: v })}
      />
      <ColorPick
        label="Squeeze off"
        value={draft.squeezeOff}
        onChange={(v) => commit({ squeezeOff: v })}
      />
      <ColorPick
        label="No squeeze"
        value={draft.noSqueeze}
        onChange={(v) => commit({ noSqueeze: v })}
      />

      <SectionLabel>Visibility</SectionLabel>
      <Toggle
        label="Show momentum histogram"
        value={draft.showMomentum}
        onChange={(v) => commit({ showMomentum: v })}
      />
      <Toggle
        label="Show squeeze state dots"
        value={draft.showSqueezeDots}
        onChange={(v) => commit({ showSqueezeDots: v })}
      />

      <button
        type="button"
        onClick={() => {
          setDraft(DEFAULT_SQUEEZE_STYLE);
          setSqueezeStyle(DEFAULT_SQUEEZE_STYLE);
        }}
        className="mt-1 self-end text-[10px] text-tv-text-muted underline hover:text-tv-text"
      >
        Reset style
      </button>
    </div>
  );
}

/* ── Key Levels ────────────────────────────────────────────────────────── */

function KLCheck({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-tv-text">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-3 w-3 accent-tv-blue"
      />
      <span>{label}</span>
    </label>
  );
}

/** "HH:MM" New York time; kept as typed until it is a valid time. */
function SessionTime({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: string;
  onCommit: (v: string) => void;
}) {
  return (
    <label className="flex items-center gap-1.5 text-[11px] text-tv-text">
      <span className="w-8 text-tv-text-muted">{label}</span>
      <input
        type="time"
        step={900}
        value={value}
        onChange={(e) => {
          const v = e.target.value.slice(0, 5);
          if (parseSessionTime(v) !== null) onCommit(v);
        }}
        className="rounded border border-tv-border bg-tv-bg px-1 py-0.5 text-[11px] tabular-nums text-tv-text"
      />
    </label>
  );
}

function KLGroup({
  title,
  color,
  onColor,
  children,
}: {
  title: string;
  color: string;
  onColor: (c: string) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded border border-tv-border bg-tv-bg/40 p-2">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-tv-text-muted">
          {title}
        </span>
        <ColorPicker value={color} onChange={onColor} />
      </div>
      <div className="grid grid-cols-2 gap-x-2 gap-y-1">{children}</div>
    </div>
  );
}

function VwapSettings() {
  const st = useChartStore((s) => s.vwapStyle);
  const set = useChartStore((s) => s.setVwapStyle);

  const SIGMA = ["1σ", "2σ", "3σ"];

  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-tv-text-muted">
          Anchor
        </span>
        <div className="flex gap-1">
          {(
            [
              ["utc", "UTC day", "Resets at 00:00 UTC — the usual crypto session"],
              ["ny", "NY open", "Resets at 09:30 New York, with pre-market as its own segment"],
            ] as const
          ).map(([value, label, hint]) => (
            <button
              key={value}
              title={hint}
              onClick={() => set({ anchor: value })}
              className={cn(
                "flex-1 rounded px-2 py-1.5 text-[11px] font-medium transition-colors",
                st.anchor === value
                  ? "bg-tv-text/15 text-tv-text"
                  : "bg-tv-bg text-tv-text-muted hover:text-tv-text",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </label>

      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-tv-text">VWAP line</span>
        <ColorPicker value={st.color} onChange={(c) => set({ color: c })} />
      </div>

      {SIGMA.map((label, i) => (
        <div key={label} className="flex items-center justify-between gap-3">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={st.showBands[i]}
              onChange={(e) => {
                const next = [...st.showBands] as [boolean, boolean, boolean];
                next[i] = e.target.checked;
                set({ showBands: next });
              }}
              className="h-3.5 w-3.5 accent-tv-blue"
            />
            <span className="text-xs text-tv-text">Band {label}</span>
          </label>
          <ColorPicker
            value={st.bandColors[i]}
            onChange={(c) => {
              const next = [...st.bandColors] as [string, string, string];
              next[i] = c;
              set({ bandColors: next });
            }}
          />
        </div>
      ))}

      <label
        className="flex cursor-pointer items-center gap-2"
        title="When off, the price scale fits the candles only and the VWAP lines may run off the pane"
      >
        <input
          type="checkbox"
          checked={!!st.affectScale}
          onChange={(e) => set({ affectScale: e.target.checked })}
          className="h-3.5 w-3.5 accent-tv-blue"
        />
        <span className="text-xs text-tv-text">Affect price scale</span>
      </label>

      <label className="flex items-center justify-between gap-3">
        <span className="text-xs text-tv-text">Line width</span>
        <div className="flex gap-1">
          {([1, 2, 3, 4] as const).map((w) => (
            <button
              key={w}
              onClick={() => set({ lineWidth: w })}
              className={cn(
                "flex h-6 w-6 items-center justify-center rounded text-[10px] font-bold transition-colors",
                st.lineWidth === w
                  ? "bg-tv-text/15 text-tv-text"
                  : "text-tv-text-muted hover:bg-tv-panel-hover hover:text-tv-text",
              )}
            >
              {w}
            </button>
          ))}
        </div>
      </label>

      <button
        type="button"
        onClick={() => set(DEFAULT_VWAP_STYLE)}
        className="mt-1 self-end text-[10px] text-tv-text-muted underline hover:text-tv-text"
      >
        Reset to defaults
      </button>
    </div>
  );
}

function VrvpSettings() {
  const st = useChartStore((s) => s.vrvpStyle);
  const set = useChartStore((s) => s.setVrvpStyle);
  const colors = useChartStore((s) => s.chartColors);

  const seg = <T extends string | number>(
    value: T,
    options: readonly (readonly [T, string])[],
    onPick: (v: T) => void,
  ) => (
    <div className="flex gap-1">
      {options.map(([v, label]) => (
        <button
          key={String(v)}
          onClick={() => onPick(v)}
          className={cn(
            "rounded px-2 py-1 text-[11px] font-medium transition-colors",
            value === v ? "bg-tv-text/15 text-tv-text" : "bg-tv-bg text-tv-text-muted hover:text-tv-text",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );

  const num = (
    label: string,
    value: number,
    min: number,
    max: number,
    onChange: (v: number) => void,
  ) => (
    <label className="flex items-center justify-between gap-3">
      <span className="text-xs text-tv-text">{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v)) onChange(Math.min(max, Math.max(min, Math.round(v))));
        }}
        className="w-20 rounded border border-tv-border bg-tv-bg px-2 py-1 text-right text-xs text-tv-text outline-none focus:border-tv-text/40"
      />
    </label>
  );

  return (
    <div className="flex flex-col gap-3">
      {num("Number of rows", st.rows, 10, 1000, (rows) => set({ rows }))}
      {num("Value area volume (%)", st.valueAreaPct, 1, 100, (valueAreaPct) => set({ valueAreaPct }))}
      {num("Width (% of the chart)", st.widthPct, 5, 100, (widthPct) => set({ widthPct }))}

      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-tv-text">Volume</span>
        {seg(st.volume, [["updown", "Up/Down"], ["total", "Total"]] as const, (volume) => set({ volume }))}
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-tv-text">Placement</span>
        {seg(st.placement, [["right", "Right"], ["left", "Left"]] as const, (placement) => set({ placement }))}
      </div>

      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-tv-text">Up volume</span>
        <ColorPicker value={st.upColor || colors.borderUp} onChange={(c) => set({ upColor: c })} />
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-tv-text">Down volume</span>
        <ColorPicker value={st.downColor || colors.borderDown} onChange={(c) => set({ downColor: c })} />
      </div>
      {num("Value area opacity (%)", Math.round(st.vaOpacity * 100), 0, 100, (v) => set({ vaOpacity: v / 100 }))}
      {num("Outside opacity (%)", Math.round(st.outsideOpacity * 100), 0, 100, (v) => set({ outsideOpacity: v / 100 }))}

      <div className="flex items-center justify-between gap-3">
        <label className="flex cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            checked={st.showPoc}
            onChange={(e) => set({ showPoc: e.target.checked })}
            className="h-3.5 w-3.5 accent-tv-blue"
          />
          <span className="text-xs text-tv-text">POC</span>
        </label>
        <div className="flex items-center gap-2">
          {seg(st.pocWidth, [[1, "1"], [2, "2"], [3, "3"], [4, "4"]] as const, (pocWidth) => set({ pocWidth }))}
          <ColorPicker value={st.pocColor} onChange={(c) => set({ pocColor: c })} />
        </div>
      </div>

      <button
        type="button"
        onClick={() => set(DEFAULT_VRVP_STYLE)}
        className="mt-1 self-end text-[10px] text-tv-text-muted underline hover:text-tv-text"
      >
        Reset to defaults
      </button>
    </div>
  );
}

function KeyLevelsSettings() {
  const stored = useChartStore((s) => s.keyLevels);
  const kl = useMemo(() => withKeyLevelDefaults(stored), [stored]);
  const setKL = useChartStore((s) => s.setKeyLevels);

  function patchSession(key: keyof KeyLevelSessions, diff: Partial<SessionLevelConfig>) {
    setKL({ sessions: { ...kl.sessions, [key]: { ...kl.sessions[key], ...diff } } });
  }

  function patch<K extends keyof KeyLevelsConfig>(
    section: K,
    diff: Partial<KeyLevelsConfig[K]>,
  ) {
    setKL({ [section]: { ...(kl[section] as object), ...diff } } as Partial<KeyLevelsConfig>);
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-3 gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-tv-text-muted">
            Distance
          </span>
          <NumberInput
            integer
            min={1}
            max={200}
            value={kl.distance}
            onValueChange={(n) => setKL({ distance: n })}
            className="bg-tv-bg tabular-nums"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-tv-text-muted">
            Text size
          </span>
          <select
            value={kl.textSize}
            onChange={(e) => setKL({ textSize: e.target.value as KeyLevelsConfig["textSize"] })}
            className="rounded border border-tv-border bg-tv-bg px-2 py-1 text-xs text-tv-text"
          >
            <option value="Small">Small</option>
            <option value="Medium">Medium</option>
            <option value="Large">Large</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-tv-text-muted">
            Line width
          </span>
          <select
            value={kl.lineWidth}
            onChange={(e) => setKL({ lineWidth: e.target.value as KeyLevelsConfig["lineWidth"] })}
            className="rounded border border-tv-border bg-tv-bg px-2 py-1 text-xs text-tv-text"
          >
            <option value="Small">Small</option>
            <option value="Medium">Medium</option>
            <option value="Large">Large</option>
          </select>
        </label>
      </div>

      <KLCheck
        label="Always show (extend lines into chart area)"
        checked={kl.alwaysShow}
        onChange={(v) => setKL({ alwaysShow: v })}
      />

      <KLGroup title="Daily" color={kl.daily.color} onColor={(c) => patch("daily", { color: c })}>
        <KLCheck label="Daily Open" checked={kl.daily.open} onChange={(v) => patch("daily", { open: v })} />
        <KLCheck label="Today H/L from 00:00 UTC (DH/DL)" checked={kl.daily.currHL} onChange={(v) => patch("daily", { currHL: v })} />
        <KLCheck label="Previous Daily Open" checked={kl.daily.prevOpen} onChange={(v) => patch("daily", { prevOpen: v })} />
        <KLCheck label="Previous H/L (PDH/PDL)" checked={kl.daily.prevHL} onChange={(v) => patch("daily", { prevHL: v })} />
        <KLCheck label="Previous Mid" checked={kl.daily.prevMid} onChange={(v) => patch("daily", { prevMid: v })} />
      </KLGroup>

      <span className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-tv-text-muted">
        Sessions · New York time
      </span>
      {([
        ["asia", "Asia", "Asia"],
        ["london", "London", "Lon"],
        ["newYork", "New York", "NY"],
      ] as const).map(([key, title, tag]) => (
        <KLGroup key={key} title={title} color={kl.sessions[key].color} onColor={(c) => patchSession(key, { color: c })}>
          <KLCheck label={`High/Low (${tag}H/${tag}L)`} checked={kl.sessions[key].curr} onChange={(v) => patchSession(key, { curr: v })} />
          <KLCheck label={`Previous H/L (P${tag}H/L)`} checked={kl.sessions[key].prev} onChange={(v) => patchSession(key, { prev: v })} />
          <SessionTime label="Start" value={kl.sessions[key].start} onCommit={(v) => patchSession(key, { start: v })} />
          <SessionTime label="End" value={kl.sessions[key].end} onCommit={(v) => patchSession(key, { end: v })} />
        </KLGroup>
      ))}

      <KLGroup title="Monday Range" color={kl.monday.color} onColor={(c) => patch("monday", { color: c })}>
        <KLCheck label="Monday Range" checked={kl.monday.range} onChange={(v) => patch("monday", { range: v })} />
        <KLCheck label="Monday Mid" checked={kl.monday.mid} onChange={(v) => patch("monday", { mid: v })} />
      </KLGroup>

      <KLGroup title="Weekly" color={kl.weekly.color} onColor={(c) => patch("weekly", { color: c })}>
        <KLCheck label="Weekly Open" checked={kl.weekly.open} onChange={(v) => patch("weekly", { open: v })} />
        <KLCheck label="Previous Weekly Open" checked={kl.weekly.prevOpen} onChange={(v) => patch("weekly", { prevOpen: v })} />
        <KLCheck label="Previous H/L" checked={kl.weekly.prevHL} onChange={(v) => patch("weekly", { prevHL: v })} />
        <KLCheck label="Previous Mid" checked={kl.weekly.prevMid} onChange={(v) => patch("weekly", { prevMid: v })} />
      </KLGroup>

      <KLGroup title="Monthly" color={kl.monthly.color} onColor={(c) => patch("monthly", { color: c })}>
        <KLCheck label="Monthly Open" checked={kl.monthly.open} onChange={(v) => patch("monthly", { open: v })} />
        <KLCheck label="Previous Monthly Open" checked={kl.monthly.prevOpen} onChange={(v) => patch("monthly", { prevOpen: v })} />
        <KLCheck label="Previous H/L" checked={kl.monthly.prevHL} onChange={(v) => patch("monthly", { prevHL: v })} />
        <KLCheck label="Previous Mid" checked={kl.monthly.prevMid} onChange={(v) => patch("monthly", { prevMid: v })} />
      </KLGroup>

      <KLGroup title="Quarterly" color={kl.quarterly.color} onColor={(c) => patch("quarterly", { color: c })}>
        <KLCheck label="Quarterly Open" checked={kl.quarterly.open} onChange={(v) => patch("quarterly", { open: v })} />
        <KLCheck label="Previous Quarterly Open" checked={kl.quarterly.prevOpen} onChange={(v) => patch("quarterly", { prevOpen: v })} />
        <KLCheck label="Previous H/L" checked={kl.quarterly.prevHL} onChange={(v) => patch("quarterly", { prevHL: v })} />
        <KLCheck label="Previous Mid" checked={kl.quarterly.prevMid} onChange={(v) => patch("quarterly", { prevMid: v })} />
      </KLGroup>

      <KLGroup title="Yearly" color={kl.yearly.color} onColor={(c) => patch("yearly", { color: c })}>
        <KLCheck label="Yearly Open" checked={kl.yearly.open} onChange={(v) => patch("yearly", { open: v })} />
        <KLCheck label="Previous Yearly Open" checked={kl.yearly.prevOpen} onChange={(v) => patch("yearly", { prevOpen: v })} />
        <KLCheck label="Current H/L" checked={kl.yearly.currHL} onChange={(v) => patch("yearly", { currHL: v })} />
        <KLCheck label="Current Mid" checked={kl.yearly.currMid} onChange={(v) => patch("yearly", { currMid: v })} />
      </KLGroup>

      <KLGroup title="4H" color={kl.fourHour.color} onColor={(c) => patch("fourHour", { color: c })}>
        <KLCheck label="4H Open" checked={kl.fourHour.open} onChange={(v) => patch("fourHour", { open: v })} />
        <KLCheck label="Previous H/L" checked={kl.fourHour.prevHL} onChange={(v) => patch("fourHour", { prevHL: v })} />
        <KLCheck label="Previous Mid" checked={kl.fourHour.prevMid} onChange={(v) => patch("fourHour", { prevMid: v })} />
      </KLGroup>

      <button
        type="button"
        onClick={() => setKL(DEFAULT_KEY_LEVELS)}
        className="mt-1 self-end text-[10px] text-tv-text-muted underline hover:text-tv-text"
      >
        Reset to defaults
      </button>
    </div>
  );
}

/**
 * Saved profiles for one study: "Default" plus whatever the user named.
 *
 * A study has one set of inputs, so this is how an RSI 6 and the stock RSI 14
 * live side by side — pick one and it applies at once; "Save as" stores the
 * inputs in the form under a name (the same name overwrites).
 */
function PresetSection({
  target,
  draft,
  onPick,
}: {
  target: IndicatorKey;
  draft: IndicatorConfig;
  onPick: (values: Partial<IndicatorConfig>) => void;
}) {
  const presets = useChartStore((s) => s.indicatorPresets[target]) ?? [];
  const save = useChartStore((s) => s.saveIndicatorPreset);
  const remove = useChartStore((s) => s.deleteIndicatorPreset);
  const setConfig = useChartStore((s) => s.setConfig);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const defaults = pickPreset(target, DEFAULT_CONFIG);

  const pick = (values: Partial<IndicatorConfig>) => {
    const v = { ...defaults, ...pickPreset(target, values) };
    onPick(v);
    setConfig(v);
  };
  const commitName = () => {
    const n = name.trim();
    if (!n) return;
    save(target, n, pickPreset(target, draft));
    setNaming(false);
    setName("");
  };

  const row = (key: string, label: string, values: Partial<IndicatorConfig>, onDelete?: () => void) => {
    const active = samePreset(target, { ...defaults, ...values }, draft);
    return (
      <div
        key={key}
        className={cn(
          "group flex items-center gap-2 rounded-md px-2 py-1.5",
          active ? "bg-tv-text/15 text-tv-text" : "text-tv-text-muted hover:bg-tv-panel-hover",
        )}
      >
        <button
          type="button"
          onClick={() => pick(values)}
          className="flex min-w-0 flex-1 items-baseline gap-2 text-left"
          aria-pressed={active}
        >
          <span className="truncate text-xs font-medium">{label}</span>
          <span className="truncate font-mono text-[11px] opacity-70">
            {presetSummary(target, { ...defaults, ...values })}
          </span>
        </button>
        {onDelete && (
          <button
            type="button"
            onClick={onDelete}
            aria-label={`Delete profile ${label}`}
            className="shrink-0 rounded p-0.5 opacity-60 hover:bg-tv-panel-hover hover:opacity-100"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between">
        <SectionLabel>Profiles</SectionLabel>
        {!naming && (
          <button
            type="button"
            onClick={() => setNaming(true)}
            className="text-[11px] font-medium text-tv-text-muted hover:text-tv-text"
          >
            Save current as…
          </button>
        )}
      </div>
      {row("default", "Default", defaults)}
      {presets.map((p) => row(p.id, p.name, p.values, () => remove(target, p.id)))}
      {naming && (
        <div className="flex items-center gap-2 pt-1">
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitName();
              if (e.key === "Escape") setNaming(false);
            }}
            placeholder={`e.g. ${TITLES[target]} fast`}
            aria-label="Profile name"
            className="h-7 min-w-0 flex-1 rounded-md border border-tv-border bg-tv-bg px-2 text-xs text-tv-text outline-none focus:border-tv-text-dim"
          />
          <Button size="sm" onClick={commitName} disabled={!name.trim()}>
            Save
          </Button>
        </div>
      )}
    </div>
  );
}
