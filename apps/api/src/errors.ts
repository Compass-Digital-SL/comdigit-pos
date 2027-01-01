import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

/**
 * RFC 9457 "problem details" errors (security.md: RFC 9457 errors, no stack
 * traces in production). Every error leaving the API is a `application/
 * problem+json` document with a stable machine-readable `type`.
 */

export const PROBLEM_CONTENT_TYPE = "application/problem+json";

/** The JSON body shape of an RFC 9457 problem document. */
export interface ProblemDocument {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  /** Optional machine code and field-level errors for validation failures. */
  code?: string;
  errors?: { path: string; message: string }[];
  [key: string]: unknown;
}

/** Base class for errors the API maps to a problem document. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly title: string;
  readonly detail: string | undefined;
  readonly errors: { path: string; message: string }[] | undefined;

  constructor(opts: {
    status: number;
    code: string;
    title: string;
    detail?: string;
    errors?: { path: string; message: string }[];
  }) {
    super(opts.detail ?? opts.title);
    this.name = new.target.name;
    this.status = opts.status;
    this.code = opts.code;
    this.title = opts.title;
    this.detail = opts.detail;
    this.errors = opts.errors;
  }

  toProblem(instance?: string): ProblemDocument {
    const problem: ProblemDocument = {
      type: `https://errors.comdigit.pos/${this.code}`,
      title: this.title,
      status: this.status,
      code: this.code,
    };
    if (this.detail !== undefined) problem.detail = this.detail;
    if (instance !== undefined) problem.instance = instance;
    if (this.errors !== undefined) problem.errors = this.errors;
    return problem;
  }
}

export class BadRequestError extends ApiError {
  constructor(detail?: string, errors?: { path: string; message: string }[]) {
    super({
      status: 400,
      code: "bad-request",
      title: "Bad Request",
      ...(detail !== undefined ? { detail } : {}),
      ...(errors ? { errors } : {}),
    });
  }
}

export class ValidationError extends ApiError {
  constructor(
    errors: { path: string; message: string }[],
    where: "request" | "response" = "request",
  ) {
    super({
      status: where === "response" ? 500 : 422,
      code: where === "response" ? "response-validation" : "validation",
      title: where === "response" ? "Response Validation Failed" : "Unprocessable Entity",
      detail:
        where === "response"
          ? "The server produced a response that did not match its schema."
          : "The request did not match the expected schema.",
      errors,
    });
  }
}

export class UnauthorizedError extends ApiError {
  constructor(detail = "Authentication is required.") {
    super({ status: 401, code: "unauthorized", title: "Unauthorized", detail });
  }
}

export class ForbiddenError extends ApiError {
  constructor(detail = "You do not have permission to perform this action.", code = "forbidden") {
    super({ status: 403, code, title: "Forbidden", detail });
  }
}

export class NotFoundError extends ApiError {
  constructor(detail = "The requested resource was not found.") {
    super({ status: 404, code: "not-found", title: "Not Found", detail });
  }
}

export class ConflictError extends ApiError {
  constructor(detail?: string, code = "conflict") {
    super({ status: 409, code, title: "Conflict", ...(detail !== undefined ? { detail } : {}) });
  }
}

export class RateLimitedError extends ApiError {
  constructor(detail = "Rate limit exceeded.") {
    super({ status: 429, code: "rate-limited", title: "Too Many Requests", detail });
  }
}

/**
 * Install the RFC 9457 error handler and 404 handler. In production the `detail`
 * of an unexpected (non-`ApiError`) error is replaced by a generic message and
 * the stack is never serialised; it is only logged server-side.
 */
export function registerErrorHandler(app: FastifyInstance, opts: { isProduction: boolean }): void {
  app.setNotFoundHandler((request: FastifyRequest, reply: FastifyReply) => {
    sendProblem(
      reply,
      new NotFoundError(`Route ${request.method} ${request.url} not found.`),
      request.id,
    );
  });

  app.setErrorHandler((error: unknown, request: FastifyRequest, reply: FastifyReply) => {
    if (error instanceof ApiError) {
      if (error.status >= 500) request.log.error({ err: error }, error.title);
      return sendProblem(reply, error, request.id);
    }

    // Fastify's own validation errors (should be rare — we compile Zod), and
    // any thrown non-ApiError, are normalised. Never leak internals in prod.
    const statusCode = (error as { statusCode?: number })?.statusCode;
    if (typeof statusCode === "number" && statusCode < 500) {
      const message = (error as Error)?.message ?? "Request could not be processed.";
      return sendProblem(reply, new BadRequestError(message), request.id);
    }

    request.log.error({ err: error }, "Unhandled error");
    const generic = new ApiError({
      status: 500,
      code: "internal",
      title: "Internal Server Error",
      detail: opts.isProduction
        ? "An unexpected error occurred."
        : ((error as Error)?.message ?? "An unexpected error occurred."),
    });
    return sendProblem(reply, generic, request.id);
  });
}

export function sendProblem(reply: FastifyReply, error: ApiError, instance?: string): FastifyReply {
  return reply
    .code(error.status)
    .header("content-type", PROBLEM_CONTENT_TYPE)
    .send(error.toProblem(instance));
}
