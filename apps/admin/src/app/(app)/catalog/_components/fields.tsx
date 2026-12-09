"use client";

import {
  Controller,
  FormControl,
  FormItem,
  FormLabel,
  FormMessage,
  Input,
  MoneyInput,
  useFormContext,
} from "@comdigit/ui";
import type { ReactNode } from "react";

/** A labelled text/number input bound to `name` via react-hook-form's register. */
export function TextField({
  name,
  label,
  type = "text",
  placeholder,
  autoFocus,
  valueAsNumber,
}: {
  name: string;
  label: string;
  type?: string;
  placeholder?: string;
  autoFocus?: boolean;
  valueAsNumber?: boolean;
}) {
  const { register } = useFormContext();
  return (
    <FormItem name={name}>
      <FormLabel>{label}</FormLabel>
      <FormControl>
        <Input
          type={type}
          placeholder={placeholder}
          autoFocus={autoFocus}
          {...register(name, valueAsNumber ? { valueAsNumber: true } : {})}
        />
      </FormControl>
      <FormMessage />
    </FormItem>
  );
}

/** A labelled native `<select>` bound to `name`. */
export function SelectField({
  name,
  label,
  options,
  placeholder,
}: {
  name: string;
  label: string;
  options: { value: string; label: string }[];
  placeholder?: string;
}) {
  const { register } = useFormContext();
  return (
    <FormItem name={name}>
      <FormLabel>{label}</FormLabel>
      <FormControl>
        <select
          {...register(name)}
          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </FormControl>
      <FormMessage />
    </FormItem>
  );
}

/** A labelled checkbox bound to `name`. */
export function CheckboxField({ name, label }: { name: string; label: string }) {
  const { register } = useFormContext();
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        {...register(name)}
        className="size-4 rounded border-input focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {label}
    </label>
  );
}

/** A labelled money input (integer minor units) bound to `name` via Controller. */
export function MoneyField({
  name,
  label,
  currency,
}: {
  name: string;
  label: string;
  currency?: string;
}) {
  const { control } = useFormContext();
  return (
    <FormItem name={name}>
      <FormLabel>{label}</FormLabel>
      <FormControl>
        <Controller
          control={control}
          name={name}
          render={({ field }) => (
            <MoneyInput
              value={(field.value as number | null) ?? null}
              onValueChange={(minor) => field.onChange(minor)}
              {...(currency ? { currency } : {})}
            />
          )}
        />
      </FormControl>
      <FormMessage />
    </FormItem>
  );
}

/** Wraps arbitrary field content with the label/message scaffolding. */
export function Field({
  name,
  label,
  children,
}: {
  name: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <FormItem name={name}>
      <FormLabel>{label}</FormLabel>
      {children}
      <FormMessage />
    </FormItem>
  );
}
