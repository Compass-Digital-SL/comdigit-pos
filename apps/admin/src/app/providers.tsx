"use client";

import { createApiClient } from "@comdigit/sdk";
import { ApiProvider } from "@comdigit/sdk/react";
import { HotkeyProvider, ToastProvider } from "@comdigit/ui";
import { type ReactNode, useEffect, useMemo } from "react";

/**
 * Client providers shared by every route: the typed API client (pointed at the
 * same-origin BFF proxy), TanStack Query, the toast region and the global
 * hotkey registry that powers `Ctrl+K`. The service worker is registered here
 * for the installable/offline PWA shell.
 */
export function Providers({ children }: { children: ReactNode }) {
  const client = useMemo(() => createApiClient({ baseUrl: "/bff" }), []);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // A failed registration must never break the shell.
    });
  }, []);

  return (
    <ApiProvider client={client}>
      <HotkeyProvider>
        <ToastProvider>{children}</ToastProvider>
      </HotkeyProvider>
    </ApiProvider>
  );
}
