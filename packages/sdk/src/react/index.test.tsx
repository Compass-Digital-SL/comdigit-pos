import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "../client.js";
import { ApiProvider, apiQueryKey, QueryClient, useApiMutation, useApiQuery } from "./index.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function wrapperWith(fetch: typeof globalThis.fetch) {
  const client = createApiClient({ baseUrl: "https://api.test", fetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // biome-ignore lint/correctness/noComponentHookFactories: a test-only renderHook wrapper
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <ApiProvider client={client} queryClient={queryClient}>
        {children}
      </ApiProvider>
    );
  };
}

describe("apiQueryKey", () => {
  it("is derived from path, params and query", () => {
    expect(apiQueryKey({ path: "/items/{id}", params: { id: "1" }, query: { q: "a" } })).toEqual([
      "/items/{id}",
      { id: "1" },
      { q: "a" },
    ]);
  });
});

describe("useApiQuery", () => {
  it("fetches and returns data from the client", async () => {
    const fetch = vi.fn(async () =>
      jsonResponse([{ id: "1" }, { id: "2" }]),
    ) as unknown as typeof globalThis.fetch;
    const { result } = renderHook(() => useApiQuery<{ id: string }[]>({ path: "/example/items" }), {
      wrapper: wrapperWith(fetch),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toHaveLength(2);
  });

  it("throws when used without an ApiProvider", () => {
    expect(() => renderHook(() => useApiQuery({ path: "/x" }))).toThrow(/ApiProvider/);
  });
});

describe("useApiMutation", () => {
  it("sends the write request with the given variables", async () => {
    const fetch = vi.fn(async () => jsonResponse({ id: "9" }, 201));
    const { result } = renderHook(
      () => useApiMutation<{ id: string }>({ method: "POST", path: "/example/items" }),
      { wrapper: wrapperWith(fetch as unknown as typeof globalThis.fetch) },
    );
    const created = await result.current.mutateAsync({ body: { name: "New" } });
    expect(created).toEqual({ id: "9" });
    const [, init] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(init.method).toBe("POST");
  });
});
