/**
 * Agent configuration, validated from the environment (same fail-fast pattern as
 * `apps/api/src/config.ts`). The agent is outbound-only (ADR-0004): it needs the
 * release store location, the channel's public key, and the cell's local paths.
 * Secrets (R2 credentials, backup encryption key) come from the root-only
 * environment, never from flags or the repo.
 */
import { z } from "zod";
import { ChannelSchema } from "./manifest.js";

const ConfigSchema = z.object({
  /** Which release channel this cell follows. */
  channel: ChannelSchema.default("staging"),
  /** Ed25519 public key for this channel: a PEM SPKI block or a 32-byte base64 key. */
  releasePublicKey: z.string().min(1, "AGENT_RELEASE_PUBLIC_KEY is required"),
  /** Base URL of the release store (R2 bucket, public or presigned base). */
  releaseStoreUrl: z.url(),
  /** Root of the cell's runtime: compose files, per-customer secrets, agent state. */
  cellDir: z.string().min(1).default("/opt/comdigit"),
  /** Postgres host/port the API processes connect to (usually the cell's pg container). */
  pgHost: z.string().min(1).default("127.0.0.1"),
  pgPort: z.coerce.number().int().positive().default(5432),
  /** Optional fleet-console heartbeat endpoint (never carries business data). */
  heartbeatUrl: z.url().optional(),
});

export type AgentConfig = z.infer<typeof ConfigSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AgentConfig {
  const parsed = ConfigSchema.safeParse({
    channel: env.AGENT_CHANNEL,
    releasePublicKey: env.AGENT_RELEASE_PUBLIC_KEY,
    releaseStoreUrl: env.AGENT_RELEASE_STORE_URL,
    cellDir: env.AGENT_CELL_DIR,
    pgHost: env.AGENT_PG_HOST,
    pgPort: env.AGENT_PG_PORT,
    heartbeatUrl: env.AGENT_HEARTBEAT_URL,
  });
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid agent configuration:\n${issues}`);
  }
  return parsed.data;
}
