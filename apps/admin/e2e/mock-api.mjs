/*
 * A tiny stand-in for the COMDIGIT POS API, used only by the Playwright e2e run
 * so the admin shell can be exercised (and screenshotted at 360/tablet/desktop)
 * without the real backend. It returns a fixed capabilities set and location
 * list and accepts the Better Auth calls the shell makes. NOT shipped.
 */
import { createServer } from "node:http";

const PORT = Number(process.env.MOCK_API_PORT ?? 4100);

const CAPABILITIES = {
  userId: "00000000-0000-0000-0000-000000000001",
  tenantId: "00000000-0000-0000-0000-0000000000aa",
  locationId: "00000000-0000-0000-0000-0000000000b1",
  isPlatformAdmin: false,
  permissions: ["settings.read", "tenancy.location.read"],
  discountLimits: { maxLinePpm: 0, maxOrderPpm: 0, maxLineAmountMinor: null },
  modules: ["catalog", "inventory", "settings", "tenancy", "access", "audit", "sync", "printing"],
  limits: { locations: 5, terminals: 20, users: 50 },
  serviceStatus: "ok",
  settings: {},
};

const LOCATIONS = {
  locations: [
    {
      id: "00000000-0000-0000-0000-0000000000b1",
      code: "MAIN",
      name: "Main Store",
      address: null,
      phone: null,
      receiptPrefix: "MAIN",
    },
    {
      id: "00000000-0000-0000-0000-0000000000b2",
      code: "BR01",
      name: "Branch One",
      address: null,
      phone: null,
      receiptPrefix: "BR01",
    },
  ],
};

function send(res, status, body) {
  const json = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json" });
  res.end(json);
}

const server = createServer((req, res) => {
  const { pathname } = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  if (pathname === "/me/capabilities") return send(res, 200, CAPABILITIES);
  if (pathname === "/tenancy/locations") return send(res, 200, LOCATIONS);
  if (pathname.startsWith("/api/auth/")) return send(res, 200, {});
  return send(res, 404, { message: "not found" });
});

server.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`mock-api listening on ${PORT}`);
});
