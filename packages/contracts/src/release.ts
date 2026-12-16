import { z } from "zod";

/**
 * The four release channels (ADR-0015). Staging updates on every merge.
 * Single source of truth for licences (`packages/modules`) and release
 * manifests. `apps/agent` keeps a runtime copy (its image ships without
 * workspace packages); a test there asserts the two stay equal.
 */
export const ReleaseChannel = z.enum(["staging", "beta", "stable", "security-only"]);
export type ReleaseChannel = z.infer<typeof ReleaseChannel>;
