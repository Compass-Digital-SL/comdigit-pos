import { forwardRef, useEffect, useState } from "react";
import { cn } from "../lib/cn.js";
import { formatMinorUnits, parseToMinorUnits } from "../lib/money.js";

export interface MoneyInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "defaultValue"> {
  /** Value in integer minor units (e.g. cents). `null` means empty. */
  value: number | null;
  /** ISO currency code, shown as a prefix. Defaults to LKR. */
  currency?: string;
  /** Number of minor-unit digits (2 for LKR/USD, 0 for JPY). */
  minorUnitDigits?: number;
  /** Called with the parsed minor units, or `null` when the field is cleared/invalid. */
  onValueChange: (minorUnits: number | null) => void;
}

/**
 * A currency input that reads and writes **integer minor units** — the only
 * representation of money in the system (CLAUDE.md §3). The visible text is the
 * major-unit string; parsing never goes through a float. The committed value is
 * re-formatted on blur so "12.5" settles to "12.50".
 */
export const MoneyInput = forwardRef<HTMLInputElement, MoneyInputProps>(
  (
    {
      value,
      currency = "LKR",
      minorUnitDigits = 2,
      onValueChange,
      className,
      inputMode,
      onBlur,
      ...props
    },
    ref,
  ) => {
    const [text, setText] = useState(() =>
      value === null ? "" : formatMinorUnits(value, minorUnitDigits),
    );

    // Keep the text in sync when the value changes from outside (and is not the
    // value we just emitted).
    useEffect(() => {
      const parsed = text === "" ? null : parseToMinorUnits(text, minorUnitDigits);
      if (parsed !== value) {
        setText(value === null ? "" : formatMinorUnits(value, minorUnitDigits));
      }
    }, [value, minorUnitDigits, text]);

    return (
      <div
        className={cn("flex items-center rounded-md border border-input bg-background", className)}
      >
        <span className="px-3 text-sm text-muted-foreground select-none" aria-hidden="true">
          {currency}
        </span>
        <input
          ref={ref}
          type="text"
          inputMode={inputMode ?? "decimal"}
          value={text}
          onChange={(e) => {
            const next = e.target.value;
            setText(next);
            onValueChange(next === "" ? null : parseToMinorUnits(next, minorUnitDigits));
          }}
          onBlur={(e) => {
            if (value !== null) setText(formatMinorUnits(value, minorUnitDigits));
            onBlur?.(e);
          }}
          className={cn(
            "h-10 w-full rounded-r-md bg-transparent px-2 py-2 text-right text-sm tabular-nums",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
            "disabled:cursor-not-allowed disabled:opacity-50",
          )}
          {...props}
        />
      </div>
    );
  },
);
MoneyInput.displayName = "MoneyInput";
