import { ApiError } from "@comdigit/sdk";

/**
 * The RFC 9457 problem document the API returns (see `apps/api/src/errors.ts`).
 * Validation failures (422) and bad requests (400) carry `errors[]`, each a
 * `{ path, message }` where `path` is prefixed by its location (`body.name`,
 * `query.q`, …).
 */
export interface ProblemDocument {
  type?: string;
  title?: string;
  status?: number;
  code?: string;
  detail?: string;
  errors?: { path: string; message: string }[];
}

function isProblem(value: unknown): value is ProblemDocument {
  return typeof value === "object" && value !== null;
}

/** Extract the problem document from any thrown value, or null if it is not one. */
export function problemOf(error: unknown): ProblemDocument | null {
  if (error instanceof ApiError && isProblem(error.body)) return error.body as ProblemDocument;
  return null;
}

/** A human-readable message for a failed request: the problem `detail`, else `title`, else the message. */
export function problemMessage(error: unknown, fallback: string): string {
  const problem = problemOf(error);
  if (problem?.detail) return problem.detail;
  if (problem?.title) return problem.title;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

/**
 * Map a problem document's field errors to form field names, stripping the
 * leading location segment (`body.`, `query.`, `params.`). Used to show API
 * validation errors inline (AC: "Validation errors from the API are shown
 * inline (problem+json mapping)").
 */
export function fieldErrors(error: unknown): Record<string, string> {
  const problem = problemOf(error);
  const result: Record<string, string> = {};
  for (const entry of problem?.errors ?? []) {
    const field = entry.path.replace(/^(body|query|params)\./, "");
    if (!(field in result)) result[field] = entry.message;
  }
  return result;
}
