/**
 * Reduced sync load test (T20, acceptance: "a load test with 200 simulated
 * terminals (k6, reduced)"). Not wired into CI — k6 is not a repo dependency; run
 * it by hand against a staging cell with the k6 binary. T42 extends this into the
 * full performance/load suite.
 *
 * It does NOT enrol (enrolment needs a manager session per device); instead it
 * reads pre-enrolled device access tokens from a JSON file so the hot path under
 * test is push + pull, which is what the budget targets:
 *   - pull of 10k rows ≤ 3 s
 *   - push of 200 commands ≤ 2 s
 *
 * Prepare tokens (one per terminal) as a JSON array of
 * `{ terminalId, accessToken }` and point TOKENS_FILE at it, then:
 *
 *   k6 run -e BASE_URL=https://staging-cell.example \
 *          -e TENANT_ID=<uuid> \
 *          -e TOKENS_FILE=./tokens.json \
 *          apps/api/load/sync-load.k6.js
 */

import { uuidv4 } from "https://jslib.k6.io/k6-utils/1.4.0/index.js";
import { check, sleep } from "k6";
import { SharedArray } from "k6/data";
import http from "k6/http";

const BASE_URL = __ENV.BASE_URL || "http://localhost:3000";
const TENANT_ID = __ENV.TENANT_ID || "";
const TOKENS_FILE = __ENV.TOKENS_FILE || "./tokens.json";

const tokens = new SharedArray("device tokens", () => JSON.parse(open(TOKENS_FILE)));

export const options = {
  scenarios: {
    terminals: {
      executor: "per-vu-iterations",
      vus: Math.min(200, tokens.length || 200),
      iterations: 10,
      maxDuration: "5m",
    },
  },
  thresholds: {
    // Budgets from the task acceptance criteria.
    "http_req_duration{op:push}": ["p(95)<2000"],
    "http_req_duration{op:pull}": ["p(95)<3000"],
    http_req_failed: ["rate<0.01"],
  },
};

export default function () {
  const device = tokens[__VU % tokens.length];
  const headers = {
    "Content-Type": "application/json",
    "x-tenant-id": TENANT_ID,
    Authorization: `Bearer ${device.accessToken}`,
  };

  // Push a batch of 200 commands in terminal_seq order.
  const base = __ITER * 200;
  const commands = Array.from({ length: 200 }, (_, i) => ({
    commandId: uuidv4(),
    terminalSeq: base + i,
    type: "shift.cash_movement",
    occurredAt: new Date().toISOString(),
    payload: { amountMinor: 1000 },
  }));
  const push = http.post(
    `${BASE_URL}/sync/v1/push`,
    JSON.stringify({ terminalId: device.terminalId, protocol: 1, commands }),
    { headers, tags: { op: "push" } },
  );
  check(push, { "push 200": (r) => r.status === 200 });

  // Pull a catalog delta page.
  const pull = http.get(`${BASE_URL}/sync/v1/pull?scope=catalog&limit=10000`, {
    headers,
    tags: { op: "pull" },
  });
  check(pull, { "pull ok": (r) => r.status === 200 });

  sleep(1);
}
