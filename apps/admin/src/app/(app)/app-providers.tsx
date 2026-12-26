"use client";

import { createApiClient } from "@comdigit/sdk";
import { ApiProvider } from "@comdigit/sdk/react";
import { HotkeyProvider } from "@comdigit/ui";
import { type ReactNode, useMemo } from "react";

/**
 * Providers scoped to the authenticated app shell: the typed API client
 * (pointed at the same-origin BFF proxy) with TanStack Query, and the global
 * hotkey registry that powers `Ctrl+K`. These are only reached once a user is
 * signed in, so they are deliberately kept out of the public auth routes to
 * keep their first-load JS small (see `providers.tsx` and
 * performance-budgets.md).
 */
export function AppProviders({ children }: { children: ReactNode }) {
  const client = useMemo(() => createApiClient({ baseUrl: "/bff" }), []);

  return (
    <ApiProvider client={client}>
      <HotkeyProvider>{children}</HotkeyProvider>
    </ApiProvider>
  );
}
