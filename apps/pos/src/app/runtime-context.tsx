import { createContext, useContext } from "react";
import type { PosRuntime } from "./runtime.js";

const RuntimeContext = createContext<PosRuntime | null>(null);

export const RuntimeProvider = RuntimeContext.Provider;

export function useRuntime(): PosRuntime {
  const runtime = useContext(RuntimeContext);
  if (!runtime) throw new Error("useRuntime must be used within <RuntimeProvider>.");
  return runtime;
}
