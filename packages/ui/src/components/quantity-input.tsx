import { forwardRef, useEffect, useState } from "react";
import { cn } from "../lib/cn.js";
import { normalizeQuantity } from "../lib/money.js";

export interface QuantityInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "defaultValue"> {
  /** Canonical fixed-point quantity string (matches `numeric(14,3)`), or `null` when empty. */
  value: string | null;
  /** Maximum fractional digits. Defaults to 3 to match `numeric(14,3)`. */
  scale?: number;
  /** Called with the normalised quantity string, or `null` when cleared/invalid. */
  onValueChange: (quantity: string | null) => void;
}

/**
 * A quantity input backed by a fixed-point decimal **string** (not a float), so
 * it round-trips the database's `numeric(14,3)` exactly (CLAUDE.md §3). The
 * committed value is normalised on blur ("2.500" → "2.5").
 */
export const QuantityInput = forwardRef<HTMLInputElement, QuantityInputProps>(
  ({ value, scale = 3, onValueChange, className, inputMode, onBlur, ...props }, ref) => {
    const [text, setText] = useState(() => value ?? "");

    useEffect(() => {
      const normalized = text === "" ? null : normalizeQuantity(text, scale);
      if (normalized !== value) setText(value ?? "");
    }, [value, scale, text]);

    return (
      <input
        ref={ref}
        type="text"
        inputMode={inputMode ?? "decimal"}
        value={text}
        onChange={(e) => {
          const next = e.target.value;
          setText(next);
          onValueChange(next === "" ? null : normalizeQuantity(next, scale));
        }}
        onBlur={(e) => {
          if (value !== null) setText(value);
          onBlur?.(e);
        }}
        className={cn(
          "h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-right text-sm tabular-nums",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
          "disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        {...props}
      />
    );
  },
);
QuantityInput.displayName = "QuantityInput";
