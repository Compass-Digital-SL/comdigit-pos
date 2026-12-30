/**
 * Prescription (Rx) capture for an Rx-only line (T22; PH-6).
 *
 * An Rx-only medicine may not be dispensed without a prescription record —
 * prescriber, patient, reference and date (an optional photo) — and the operator
 * must hold `pharmacy.dispense_rx` or get a manager override. Both the record and
 * the permission gate are enforced on the terminal, offline, so a line without a
 * valid Rx cannot reach payment. This is the pure validation; the capture dialog
 * and the override prompt are the screen's job.
 */

import type { Operator } from "./overrides.js";
import type { RxRecord } from "./types.js";

/** The raw dialog input before validation (fields may be blank). */
export interface RxDraft {
  readonly prescriber: string;
  readonly patient: string;
  readonly reference: string;
  readonly date: string;
  readonly photoRef?: string;
}

export type RxValidation =
  | { readonly ok: true; readonly record: RxRecord }
  | { readonly ok: false; readonly missing: readonly (keyof RxDraft)[] };

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Validate an Rx draft: prescriber, patient, reference and a valid date are required. */
export function validateRx(draft: RxDraft): RxValidation {
  const missing: (keyof RxDraft)[] = [];
  if (draft.prescriber.trim() === "") missing.push("prescriber");
  if (draft.patient.trim() === "") missing.push("patient");
  if (draft.reference.trim() === "") missing.push("reference");
  if (!ISO_DAY.test(draft.date.trim())) missing.push("date");
  if (missing.length > 0) return { ok: false, missing };
  const record: RxRecord = {
    prescriber: draft.prescriber.trim(),
    patient: draft.patient.trim(),
    reference: draft.reference.trim(),
    date: draft.date.trim(),
    ...(draft.photoRef ? { photoRef: draft.photoRef } : {}),
  };
  return { ok: true, record };
}

/** Whether the operator may dispense Rx without a manager override. */
export function canDispenseRx(op: Operator): boolean {
  return op.permissions.has("pharmacy.dispense_rx");
}

/** Whether a line is blocked from payment for want of a valid Rx record. */
export function rxBlocked(rxOnly: boolean, record: RxRecord | undefined): boolean {
  return rxOnly && record === undefined;
}
