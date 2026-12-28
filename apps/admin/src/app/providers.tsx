"use client";

import { ToastProvider } from "@comdigit/ui";
import { type ReactNode, useEffect } from "react";

/**
 * Global providers for every route, public auth screens included: the toast
 * region (used by the sign-in/reset/invite forms) and the service-worker
 * registration for the installable/offline PWA shell.
 *
 * The typed API client (TanStack Query + `@comdigit/sdk`) and the global hotkey
 * registry are NOT here: they are only needed behind authentication, so they
 * live in the `(app)` group layout (`AppProviders`). Keeping them out of the
 * public auth routes trims the JS the sign-in screen downloads and hydrates,
 * protecting the mobile LCP budget (performance-budgets.md: admin LCP ≤ 2.0 s —
 * route-level code splitting).
 */
export function Providers({ children }: { children: ReactNode }) {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // A failed registration must never break the shell.
    });
  }, []);

  return <ToastProvider>{children}</ToastProvider>;
}
