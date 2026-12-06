import type { ReactNode } from "react";

/** Centered, single-column layout for the unauthenticated auth screens. Works
 * from 360 px (full-width card) up to desktop (max-width card). */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-muted/30 p-4">
      <div className="w-full max-w-sm rounded-lg border border-border bg-card p-6 shadow-sm">
        <h1 className="mb-6 text-center text-xl font-semibold">COMDIGIT POS</h1>
        {children}
      </div>
    </main>
  );
}
