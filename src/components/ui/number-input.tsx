"use client";

import * as React from "react";
import { Input } from "@/components/ui/input";

type Props = Omit<React.ComponentProps<"input">, "value" | "onChange" | "type" | "min" | "max"> & {
  value: number;
  onValueChange: (n: number) => void;
  /** Whole numbers only (periods, lengths). */
  integer?: boolean;
  min?: number;
  max?: number;
  /** Render a bare <input> instead of the styled `Input`. */
  bare?: boolean;
};

/**
 * A numeric field that can be emptied while typing.
 *
 * A controlled `<input type="number" value={n}>` that only accepts parseable
 * values cannot be cleared: deleting the last digit yields "", which does not
 * parse, so nothing is stored and React puts the old number straight back —
 * "I can't delete the 9 to type another". This keeps what is being typed as a
 * local draft: a value that parses and is within `min`/`max` is passed on as
 * it is typed, and on blur an empty draft goes back to the last value while an
 * out-of-range one is clamped.
 */
export function NumberInput({ value, onValueChange, integer = false, min, max, bare = false, onBlur, onFocus, ...rest }: Props) {
  const [draft, setDraft] = React.useState(String(value));
  const focused = React.useRef(false);

  // Follow outside changes (reset to defaults, another control) while the
  // field is not being edited.
  React.useEffect(() => {
    if (!focused.current) setDraft(String(value));
  }, [value]);

  const parse = (s: string) => {
    const n = integer ? parseInt(s, 10) : parseFloat(s);
    return Number.isFinite(n) ? n : null;
  };
  const clamp = (n: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));

  const props: React.ComponentProps<"input"> = {
    ...rest,
    type: "number",
    inputMode: integer ? "numeric" : "decimal",
    min,
    max,
    value: draft,
    onFocus: (e) => {
      focused.current = true;
      onFocus?.(e);
    },
    onChange: (e) => {
      setDraft(e.target.value);
      const n = parse(e.target.value);
      // Only an in-range value goes out while typing: the "1" on the way to
      // "12" in a field whose minimum is 2 is not a value, it is half of one.
      if (n !== null && n === clamp(n)) onValueChange(n);
    },
    onBlur: (e) => {
      focused.current = false;
      const n = parse(draft);
      if (n === null) {
        setDraft(String(value));
      } else {
        const c = clamp(n);
        if (c !== n) onValueChange(c);
        setDraft(String(c));
      }
      onBlur?.(e);
    },
  };
  return bare ? <input {...props} /> : <Input {...props} />;
}
