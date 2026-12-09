import { ApiError } from "@comdigit/sdk";
import { describe, expect, it } from "vitest";
import { fieldErrors, problemMessage, problemOf } from "./problem";

const makeError = (body: unknown) => new ApiError(422, "Unprocessable Entity", body);

describe("problemOf", () => {
  it("returns the problem body of an ApiError", () => {
    const problem = { title: "x", status: 422 };
    expect(problemOf(makeError(problem))).toEqual(problem);
  });
  it("returns null for a non-ApiError", () => {
    expect(problemOf(new Error("boom"))).toBeNull();
  });
});

describe("fieldErrors", () => {
  it("strips the location prefix and maps path → message", () => {
    const error = makeError({
      errors: [
        { path: "body.name", message: "Required" },
        { path: "body.code", message: "Too long" },
      ],
    });
    expect(fieldErrors(error)).toEqual({ name: "Required", code: "Too long" });
  });
  it("keeps the first message when a field repeats", () => {
    const error = makeError({
      errors: [
        { path: "body.sku", message: "first" },
        { path: "body.sku", message: "second" },
      ],
    });
    expect(fieldErrors(error).sku).toBe("first");
  });
  it("is empty when there are no field errors", () => {
    expect(fieldErrors(makeError({ title: "nope" }))).toEqual({});
  });
});

describe("problemMessage", () => {
  it("prefers detail, then title, then the fallback", () => {
    expect(problemMessage(makeError({ detail: "d", title: "t" }), "fb")).toBe("d");
    expect(problemMessage(makeError({ title: "t" }), "fb")).toBe("t");
    expect(problemMessage("not an error", "fb")).toBe("fb");
  });
});
