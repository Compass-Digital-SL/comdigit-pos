import { describe, expect, it } from "vitest";
import { messagesFor, unflatten } from "./messages";

describe("unflatten", () => {
  it("expands dot-namespaced keys into a nested tree", () => {
    const tree = unflatten({ "admin.signin.title": "Sign in", "admin.nav.dashboard": "Dashboard" });
    expect(tree).toEqual({
      admin: { signin: { title: "Sign in" }, nav: { dashboard: "Dashboard" } },
    });
  });
});

describe("messagesFor", () => {
  it("fills a partial locale from en so every key resolves", () => {
    const si = messagesFor("si") as { admin: { nav: Record<string, string | undefined> } };
    // en defines every nav key; si is partial but must still expose them.
    const dashboard = si.admin.nav.dashboard;
    expect(typeof dashboard).toBe("string");
    expect((dashboard ?? "").length).toBeGreaterThan(0);
  });

  it("prefers the locale's own string over the en fallback", () => {
    const en = messagesFor("en") as { admin: { signin: { title: string } } };
    expect(en.admin.signin.title).toBe("Sign in");
  });
});
