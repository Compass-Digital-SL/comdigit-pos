import { describe, expect, it } from "vitest";
import { ConflictError, NotFoundError, ValidationError } from "./errors.js";

describe("RFC 9457 problem documents", () => {
  it("renders a not-found problem", () => {
    const problem = new NotFoundError("nope").toProblem("/x");
    expect(problem).toMatchObject({
      type: "https://errors.comdigit.pos/not-found",
      title: "Not Found",
      status: 404,
      code: "not-found",
      detail: "nope",
      instance: "/x",
    });
  });

  it("carries field errors for validation failures", () => {
    const problem = new ValidationError([{ path: "body.name", message: "Required" }]).toProblem();
    expect(problem.status).toBe(422);
    expect(problem.errors).toEqual([{ path: "body.name", message: "Required" }]);
  });

  it("uses a custom conflict code", () => {
    expect(new ConflictError("dup", "idempotency-key-reuse").toProblem().code).toBe(
      "idempotency-key-reuse",
    );
  });
});
