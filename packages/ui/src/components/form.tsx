import { t } from "@comdigit/i18n";
import { standardSchemaResolver } from "@hookform/resolvers/standard-schema";
import { cloneElement, createContext, type ReactElement, useContext, useId } from "react";
import {
  type FieldValues,
  FormProvider,
  type UseFormProps,
  type UseFormReturn,
  useForm,
  useFormContext,
} from "react-hook-form";
import type { z } from "zod";
import { cn } from "../lib/cn.js";
import { Label } from "./label.js";

export type { FieldValues, UseFormProps, UseFormReturn } from "react-hook-form";
export {
  Controller,
  FormProvider,
  useFieldArray,
  useFormContext,
  useFormState,
  useWatch,
} from "react-hook-form";

/** Shorthand for a react-hook-form bound to a Zod schema (via the Standard Schema resolver). */
export function useZodForm<Schema extends z.ZodType<unknown, FieldValues>>(
  schema: Schema,
  props?: Omit<UseFormProps<z.input<Schema>, unknown, z.output<Schema>>, "resolver">,
): UseFormReturn<z.input<Schema>, unknown, z.output<Schema>> {
  return useForm<z.input<Schema>, unknown, z.output<Schema>>({
    ...props,
    resolver: standardSchemaResolver(schema),
  });
}

/** `<Form>` is a thin, typed alias of react-hook-form's provider. */
export const Form = FormProvider;

interface FieldContextValue {
  name: string;
  id: string;
  errorId: string;
}
const FieldContext = createContext<FieldContextValue | null>(null);

function useField(): FieldContextValue {
  const ctx = useContext(FieldContext);
  if (!ctx) throw new Error("Form field components must be used within <FormItem>");
  return ctx;
}

export interface FormItemProps extends React.HTMLAttributes<HTMLDivElement> {
  /** The field name; wires the label, control and error message together. */
  name: string;
}

/** Groups a label, control and message for one field, and shares their ids. */
export function FormItem({ name, className, children, ...props }: FormItemProps) {
  const base = useId();
  const value: FieldContextValue = { name, id: `${base}-input`, errorId: `${base}-error` };
  return (
    <FieldContext.Provider value={value}>
      <div className={cn("flex flex-col gap-1.5", className)} {...props}>
        {children}
      </div>
    </FieldContext.Provider>
  );
}

/** A `<Label>` wired to the field's control via `htmlFor`. */
export function FormLabel({ className, ...props }: React.ComponentProps<typeof Label>) {
  const field = useField();
  return <Label htmlFor={field.id} className={className} {...props} />;
}

/**
 * Supplies `id`, `aria-invalid` and `aria-describedby` to the single child
 * control, so the field is announced correctly to assistive tech.
 */
export function FormControl({ children }: { children: ReactElement<Record<string, unknown>> }) {
  const field = useField();
  const { formState } = useFormContext();
  const hasError = Boolean(formState.errors[field.name]);
  return cloneElement(children, {
    id: field.id,
    "aria-invalid": hasError,
    ...(hasError ? { "aria-describedby": field.errorId } : {}),
  });
}

/** Shows the field's validation error (falls back to the i18n "required" text). */
export function FormMessage({ className }: { className?: string }) {
  const field = useField();
  const { formState } = useFormContext();
  const error = formState.errors[field.name];
  if (!error) return null;
  const message =
    typeof error.message === "string" && error.message ? error.message : t("ui.form.required");
  return (
    <p id={field.errorId} className={cn("text-sm text-danger", className)}>
      {message}
    </p>
  );
}
