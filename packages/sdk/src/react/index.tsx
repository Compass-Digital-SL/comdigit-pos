/**
 * TanStack Query bindings for the typed API client. An {@link ApiProvider}
 * supplies both the {@link ApiClient} and a `QueryClient`; {@link useApiQuery}
 * and {@link useApiMutation} wrap `useQuery`/`useMutation` so callers describe a
 * request (path, params, query, body) instead of wiring fetch and keys by hand.
 */
import {
  QueryClient,
  QueryClientProvider,
  type UseMutationOptions,
  type UseMutationResult,
  type UseQueryOptions,
  type UseQueryResult,
  useMutation,
  useQuery,
} from "@tanstack/react-query";
import { createContext, useContext, useMemo } from "react";
import type { ApiClient, RequestOptions } from "../client.js";

export {
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
export type { ApiClient } from "../client.js";

const ApiClientContext = createContext<ApiClient | null>(null);

export interface ApiProviderProps {
  client: ApiClient;
  queryClient?: QueryClient;
  children: React.ReactNode;
}

/** Provides the API client and a React Query `QueryClient` to the tree. */
export function ApiProvider({ client, queryClient, children }: ApiProviderProps): React.ReactNode {
  const qc = useMemo(() => queryClient ?? new QueryClient(), [queryClient]);
  return (
    <QueryClientProvider client={qc}>
      <ApiClientContext.Provider value={client}>{children}</ApiClientContext.Provider>
    </QueryClientProvider>
  );
}

/** The API client from the nearest {@link ApiProvider}. Throws if absent. */
export function useApiClient(): ApiClient {
  const client = useContext(ApiClientContext);
  if (!client) throw new Error("useApiClient must be used within an ApiProvider");
  return client;
}

export interface ApiQueryArgs extends Omit<RequestOptions, "body" | "signal"> {
  path: string;
}

/** A stable query key for a GET request: its path plus params/query. */
export function apiQueryKey(args: ApiQueryArgs): readonly unknown[] {
  return [args.path, args.params ?? {}, args.query ?? {}] as const;
}

/** `useQuery` for a GET endpoint. The request is cancelled when the query is. */
export function useApiQuery<T = unknown>(
  args: ApiQueryArgs,
  options?: Omit<UseQueryOptions<T, Error, T>, "queryKey" | "queryFn">,
): UseQueryResult<T, Error> {
  const client = useApiClient();
  return useQuery<T, Error, T>({
    queryKey: apiQueryKey(args),
    queryFn: ({ signal }) =>
      client.get<T>(args.path, {
        ...(args.params ? { params: args.params } : {}),
        ...(args.query ? { query: args.query } : {}),
        ...(args.headers ? { headers: args.headers } : {}),
        signal,
      }),
    ...options,
  });
}

export interface ApiMutationArgs {
  method: "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
}

/** `useMutation` for a write endpoint; the mutation variable is the request options. */
export function useApiMutation<T = unknown, V extends RequestOptions = RequestOptions>(
  args: ApiMutationArgs,
  options?: Omit<UseMutationOptions<T, Error, V>, "mutationFn">,
): UseMutationResult<T, Error, V> {
  const client = useApiClient();
  return useMutation<T, Error, V>({
    mutationFn: (variables: V) => client.request<T>(args.method, args.path, variables),
    ...options,
  });
}
