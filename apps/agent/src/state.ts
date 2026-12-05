/**
 * Agent state: the per-customer record of which version is currently serving.
 * Stored as JSON under `<cellDir>/agent/state.json`, root-only. This is the
 * agent's own memory between runs; it is backed up as "server config" (not
 * secrets) per disaster-recovery.md.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";

const CustomerStateSchema = z.object({
  slug: z.string(),
  version: z.string(),
  updatedAt: z.iso.datetime(),
});

const StateSchema = z.object({
  schema: z.literal(1),
  customers: z.record(z.string(), CustomerStateSchema).default({}),
});

export type AgentState = z.infer<typeof StateSchema>;

export function statePath(cellDir: string): string {
  return join(cellDir, "agent", "state.json");
}

export async function loadState(cellDir: string): Promise<AgentState> {
  try {
    const text = await readFile(statePath(cellDir), "utf8");
    return StateSchema.parse(JSON.parse(text));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return { schema: 1, customers: {} };
    }
    throw err;
  }
}

export async function saveState(cellDir: string, state: AgentState): Promise<void> {
  const path = statePath(cellDir);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
}

export function recordVersion(state: AgentState, slug: string, version: string): AgentState {
  return {
    ...state,
    customers: {
      ...state.customers,
      [slug]: { slug, version, updatedAt: new Date().toISOString() },
    },
  };
}
