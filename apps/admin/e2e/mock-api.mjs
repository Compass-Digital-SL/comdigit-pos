/*
 * A tiny stand-in for the COMDIGIT POS API, used only by the Playwright e2e run
 * so the admin shell and the T12 user-management pages can be exercised (and
 * screenshotted at 360/tablet/desktop) without the real backend. It returns
 * fixed capabilities, users, roles, invitations and an audit page, and accepts
 * the write calls the pages make (invite, accept, consent, …) with canned
 * responses. NOT shipped.
 */
import { createServer } from "node:http";

const PORT = Number(process.env.MOCK_API_PORT ?? 4100);

const CAPABILITIES = {
  userId: "00000000-0000-0000-0000-000000000001",
  tenantId: "00000000-0000-0000-0000-0000000000aa",
  locationId: "00000000-0000-0000-0000-0000000000b1",
  isPlatformAdmin: false,
  // T12 pages are permission-gated; grant the admin permissions so the pages
  // and Settings cards are reachable in the e2e run.
  permissions: [
    "settings.read",
    "tenancy.location.read",
    "users.manage",
    "roles.manage",
    "audit.read",
  ],
  discountLimits: { maxLinePpm: 0, maxOrderPpm: 0, maxLineAmountMinor: null },
  modules: ["catalog", "inventory", "settings", "tenancy", "access", "audit", "sync", "printing"],
  limits: { locations: 5, terminals: 20, users: 50 },
  serviceStatus: "ok",
  settings: {},
};

const MY_PERMISSIONS = {
  userId: CAPABILITIES.userId,
  tenantId: CAPABILITIES.tenantId,
  locationId: CAPABILITIES.locationId,
  isPlatformAdmin: true,
  permissions: [],
  discountLimits: CAPABILITIES.discountLimits,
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

const ROLES = {
  roles: [
    {
      id: "10000000-0000-0000-0000-000000000001",
      key: "owner",
      name: "Owner",
      description: "Full access",
      isSystem: true,
      maxLinePpm: 1000000,
      maxOrderPpm: 1000000,
      permissions: ["users.manage", "roles.manage"],
    },
    {
      id: "10000000-0000-0000-0000-000000000002",
      key: "cashier",
      name: "Cashier",
      description: null,
      isSystem: true,
      maxLinePpm: 50000,
      maxOrderPpm: 0,
      permissions: ["sales.ring"],
    },
    {
      id: "20000000-0000-0000-0000-000000000001",
      key: "floor_lead",
      name: "Floor Lead",
      description: "Custom",
      isSystem: false,
      maxLinePpm: 100000,
      maxOrderPpm: 50000,
      permissions: ["sales.ring"],
    },
  ],
};

const USERS = {
  users: [
    {
      id: CAPABILITIES.userId,
      email: "owner@example.com",
      name: "Olivia Owner",
      emailVerified: true,
      twoFactorEnabled: true,
      status: "active",
      defaultLocationId: CAPABILITIES.locationId,
      roles: [{ roleId: ROLES.roles[0].id, locationId: null, roleKey: "owner", roleName: "Owner" }],
      hasActivePin: true,
    },
    {
      id: "00000000-0000-0000-0000-000000000002",
      email: "carl@example.com",
      name: "Carl Cashier",
      emailVerified: true,
      twoFactorEnabled: false,
      status: "active",
      defaultLocationId: CAPABILITIES.locationId,
      roles: [
        { roleId: ROLES.roles[1].id, locationId: null, roleKey: "cashier", roleName: "Cashier" },
      ],
      hasActivePin: false,
    },
  ],
};

const INVITATIONS = {
  invitations: [
    {
      id: "30000000-0000-0000-0000-000000000001",
      email: "new.hire@example.com",
      name: null,
      roleId: ROLES.roles[1].id,
      locationIds: null,
      status: "pending",
      invitedBy: CAPABILITIES.userId,
      expiresAt: new Date(Date.now() + 7 * 864e5).toISOString(),
      acceptedAt: null,
    },
  ],
};

const AUDIT = {
  entries: [
    {
      id: "40000000-0000-0000-0000-000000000001",
      rowVersion: "2",
      action: "users.invited",
      entityType: "invitation",
      entityId: INVITATIONS.invitations[0].id,
      actorUserId: CAPABILITIES.userId,
      impersonatorUserId: null,
      reason: null,
      ip: "127.0.0.1",
      terminalId: null,
      occurredAt: new Date().toISOString(),
      hash: "abc",
      prevHash: null,
    },
  ],
  nextCursor: null,
};

const IMPERSONATION_STATUS = {
  active: false,
  impersonatorUserId: null,
  targetUserId: null,
  expiresAt: null,
};
const CONSENT_STATUS = { grant: null };

function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

const server = createServer((req, res) => {
  const { pathname } = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const method = req.method ?? "GET";

  if (method === "GET") {
    if (pathname === "/me/capabilities") return send(res, 200, CAPABILITIES);
    if (pathname === "/me/permissions") return send(res, 200, MY_PERMISSIONS);
    if (pathname === "/tenancy/locations") return send(res, 200, LOCATIONS);
    if (pathname === "/users") return send(res, 200, USERS);
    if (pathname === "/invitations") return send(res, 200, INVITATIONS);
    if (pathname === "/roles") return send(res, 200, ROLES);
    if (pathname === "/audit") return send(res, 200, AUDIT);
    if (pathname === "/impersonation/status") return send(res, 200, IMPERSONATION_STATUS);
    if (pathname === "/impersonation/consent") return send(res, 200, CONSENT_STATUS);
  }

  if (method === "POST") {
    if (pathname === "/users/invite") return send(res, 201, INVITATIONS.invitations[0]);
    if (pathname === "/invitations/accept") {
      return send(res, 201, {
        userId: "00000000-0000-0000-0000-000000000003",
        email: "new.hire@example.com",
      });
    }
    if (pathname === "/impersonation/consent") {
      return send(res, 201, {
        id: "50000000-0000-0000-0000-000000000001",
        grantedBy: CAPABILITIES.userId,
        reason: null,
        expiresAt: new Date(Date.now() + 36e5).toISOString(),
        revokedAt: null,
        active: true,
      });
    }
    // Exercise the 2FA step of the invite→accept→sign-in→2FA flow.
    if (pathname === "/api/auth/sign-in/email") return send(res, 200, { twoFactorRedirect: true });
    if (pathname === "/api/auth/two-factor/verify-totp") return send(res, 200, { token: "ok" });
    if (pathname.startsWith("/api/auth/")) return send(res, 200, {});
    // Generic OK for the remaining user/role mutations the pages may fire.
    return send(res, 200, { ok: true });
  }

  if (method === "PUT" && pathname.startsWith("/users/")) return send(res, 200, USERS.users[0]);
  if (method === "DELETE" && pathname.startsWith("/roles/")) return send(res, 200, { ok: true });

  return send(res, 404, { message: "not found" });
});

server.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`mock-api listening on ${PORT}`);
});
