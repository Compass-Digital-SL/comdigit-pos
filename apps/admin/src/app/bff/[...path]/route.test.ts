import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { POST } from "./route";

vi.mock("server-only", () => ({}));

afterEach(() => vi.unstubAllGlobals());

it("forwards the session cookie but never a client-supplied identity header", async () => {
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response("{}"));
  vi.stubGlobal("fetch", fetchMock);

  await POST(
    new NextRequest("http://admin.test/bff/users/invite", {
      method: "POST",
      headers: {
        cookie: "comdigit.session_token=abc",
        "x-user-id": "someone-else",
        "X-Deny-Permissions": "users.manage",
      },
      body: "{}",
    }),
    { params: Promise.resolve({ path: ["users", "invite"] }) },
  );

  const sent = new Headers(fetchMock.mock.calls[0]?.[1].headers);
  expect(sent.get("cookie")).toBe("comdigit.session_token=abc");
  expect(sent.has("x-user-id")).toBe(false);
  expect(sent.has("x-deny-permissions")).toBe(false);
});
