import { describe, expect, it, vi } from "vitest";
import { ApiError, buildPath, buildQuery, createApiClient } from "./client.js";

describe("buildPath / buildQuery", () => {
  it("substitutes and encodes path params", () => {
    expect(buildPath("/example/items/{id}", { id: "a b" })).toBe("/example/items/a%20b");
    expect(() => buildPath("/x/{id}")).toThrow(/Missing path param/);
  });

  it("serialises query, skipping null/undefined", () => {
    expect(buildQuery({ q: "milk", page: 2, archived: null, cursor: undefined })).toBe(
      "?q=milk&page=2",
    );
    expect(buildQuery()).toBe("");
  });
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("createApiClient", () => {
  it("builds the URL, sends headers, and returns parsed JSON for GET", async () => {
    const fetch = vi.fn(async () => jsonResponse({ id: "1", name: "Apple" }));
    const client = createApiClient({
      baseUrl: "https://api.test/",
      headers: { authorization: "Bearer t", "x-tenant": "acme" },
      fetch: fetch as unknown as typeof globalThis.fetch,
    });

    const data = await client.get<{ id: string }>("/example/items/{id}", {
      params: { id: "1" },
      query: { expand: "stock" },
    });
    expect(data).toEqual({ id: "1", name: "Apple" });

    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.test/example/items/1?expand=stock");
    expect(init.method).toBe("GET");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer t");
    expect((init.headers as Record<string, string>)["x-tenant"]).toBe("acme");
  });

  it("serialises a JSON body with a content-type for POST", async () => {
    const fetch = vi.fn(async () => jsonResponse({ ok: true }, 201));
    const client = createApiClient({
      baseUrl: "https://api.test",
      fetch: fetch as unknown as typeof globalThis.fetch,
    });
    await client.post("/example/items", { body: { name: "Banana" } });
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.body).toBe(JSON.stringify({ name: "Banana" }));
    expect((init.headers as Record<string, string>)["content-type"]).toBe("application/json");
  });

  it("throws an ApiError carrying the status and parsed body on failure", async () => {
    const fetch = vi.fn(async () => jsonResponse({ message: "Not found" }, 404));
    const client = createApiClient({
      baseUrl: "https://api.test",
      fetch: fetch as unknown as typeof globalThis.fetch,
    });
    await expect(client.get("/example/items/{id}", { params: { id: "x" } })).rejects.toMatchObject({
      name: "ApiError",
      status: 404,
      message: "Not found",
    });
    await expect(client.get("/example/items/{id}", { params: { id: "x" } })).rejects.toBeInstanceOf(
      ApiError,
    );
  });

  it("resolves headers lazily from a function", async () => {
    let token = "first";
    const fetch = vi.fn(async () => jsonResponse({}));
    const client = createApiClient({
      baseUrl: "https://api.test",
      headers: () => ({ authorization: `Bearer ${token}` }),
      fetch: fetch as unknown as typeof globalThis.fetch,
    });
    await client.get("/example/items");
    token = "second";
    await client.get("/example/items");
    const h1 = (fetch.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Record<
      string,
      string
    >;
    const h2 = (fetch.mock.calls[1] as unknown as [string, RequestInit])[1].headers as Record<
      string,
      string
    >;
    expect(h1.authorization).toBe("Bearer first");
    expect(h2.authorization).toBe("Bearer second");
  });
});
