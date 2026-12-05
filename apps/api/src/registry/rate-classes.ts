/**
 * Rate-limit classes (security.md: "Rate-limit classes (auth, write, read,
 * sync, public)"). Every route declares exactly one class; the security plugin
 * turns the class into a concrete `@fastify/rate-limit` config. Limits are
 * conservative defaults for a single customer instance and are tuned in T42.
 */
export interface RateClassConfig {
  /** Max requests per `windowMs` per client key. */
  max: number;
  windowMs: number;
}

export const RATE_CLASSES = {
  /** Login / token endpoints — strict, to blunt credential stuffing (T07). */
  auth: { max: 10, windowMs: 60_000 },
  /** Mutating endpoints (POST/PUT/PATCH/DELETE). */
  write: { max: 120, windowMs: 60_000 },
  /** Read endpoints. */
  read: { max: 600, windowMs: 60_000 },
  /** POS sync push/pull — higher ceiling for batch traffic (T20). */
  sync: { max: 1_200, windowMs: 60_000 },
  /** Unauthenticated public endpoints (receipt links, health is exempt). */
  public: { max: 60, windowMs: 60_000 },
} as const satisfies Record<string, RateClassConfig>;

export type RateClass = keyof typeof RATE_CLASSES;

export const RATE_CLASS_NAMES = Object.keys(RATE_CLASSES) as RateClass[];

export function isRateClass(value: unknown): value is RateClass {
  return typeof value === "string" && value in RATE_CLASSES;
}
