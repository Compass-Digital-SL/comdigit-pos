/**
 * Unit-conversion validation (T13). A tenant defines units (piece, box, kg, g, …)
 * and conversions between them (1 box = 12 piece, 1 kg = 1000 g). The factor is
 * held as an **integer in milli units** (×1000) so a decimal ratio never becomes
 * a float — 1 piece = 0.5 box is stored as `500`. This pure rule (ADR-0008) is
 * what the API runs before persisting a conversion and what the POS reuses to
 * resolve a scanned box barcode to its piece quantity offline.
 *
 * The conversion set must form a **DAG** — no cycle can be reachable, so every
 * unit resolves to a base unit by following edges, and there is no ambiguous or
 * self-reinforcing ratio.
 */

/** 1 `fromUnit` equals `factorMilli / 1000` of `toUnit`. */
export interface UnitConversion {
  fromUnit: string;
  toUnit: string;
  /** The ratio ×1000, a positive integer (1 box = 12 piece → 12000). */
  factorMilli: number;
}

export type UnitConversionValidation =
  | { ok: true }
  | { ok: false; reason: "non-integer-factor"; edge: UnitConversion }
  | { ok: false; reason: "non-positive-factor"; edge: UnitConversion }
  | { ok: false; reason: "self-conversion"; edge: UnitConversion }
  | { ok: false; reason: "duplicate-edge"; edge: UnitConversion }
  | { ok: false; reason: "cycle"; cycle: string[] };

/**
 * Validate a tenant's set of unit conversions. Rejects a non-integer or
 * non-positive factor, a unit converting to itself, a duplicated edge, and any
 * cycle (which would make the ratios inconsistent). On a cycle it returns the
 * unit path that closes the loop.
 */
export function validateUnitConversions(
  conversions: readonly UnitConversion[],
): UnitConversionValidation {
  const adjacency = new Map<string, string[]>();
  const seenEdges = new Set<string>();

  for (const edge of conversions) {
    if (!Number.isInteger(edge.factorMilli)) {
      return { ok: false, reason: "non-integer-factor", edge };
    }
    if (edge.factorMilli <= 0) {
      return { ok: false, reason: "non-positive-factor", edge };
    }
    if (edge.fromUnit === edge.toUnit) {
      return { ok: false, reason: "self-conversion", edge };
    }
    const key = `${edge.fromUnit}\u0000${edge.toUnit}`;
    if (seenEdges.has(key)) {
      return { ok: false, reason: "duplicate-edge", edge };
    }
    seenEdges.add(key);
    const list = adjacency.get(edge.fromUnit);
    if (list) list.push(edge.toUnit);
    else adjacency.set(edge.fromUnit, [edge.toUnit]);
  }

  // Depth-first cycle detection over the directed graph.
  const UNVISITED = 0;
  const IN_STACK = 1;
  const DONE = 2;
  const state = new Map<string, number>();
  const stack: string[] = [];

  const visit = (node: string): string[] | null => {
    state.set(node, IN_STACK);
    stack.push(node);
    for (const next of adjacency.get(node) ?? []) {
      const s = state.get(next) ?? UNVISITED;
      if (s === IN_STACK) {
        // Found a back-edge: slice the stack from where `next` first appeared.
        const start = stack.indexOf(next);
        return [...stack.slice(start), next];
      }
      if (s === UNVISITED) {
        const cycle = visit(next);
        if (cycle) return cycle;
      }
    }
    stack.pop();
    state.set(node, DONE);
    return null;
  };

  for (const node of adjacency.keys()) {
    if ((state.get(node) ?? UNVISITED) === UNVISITED) {
      const cycle = visit(node);
      if (cycle) return { ok: false, reason: "cycle", cycle };
    }
  }

  return { ok: true };
}
