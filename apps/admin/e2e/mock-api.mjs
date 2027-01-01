/*
 * A tiny stand-in for the COMDIGIT POS API, used only by the Playwright e2e run
 * so the admin shell, the T12 user-management pages and the T15 catalog can be
 * exercised (and screenshotted at 360/tablet/desktop) without the real backend.
 * It returns fixed capabilities, users, roles, invitations and an audit page,
 * accepts the write calls the pages make (invite, accept, consent, …) with
 * canned responses, and keeps a small in-memory catalog so the product create →
 * variant → barcode flow (T15) works. NOT shipped.
 */
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";

const PORT = Number(process.env.MOCK_API_PORT ?? 4100);

const CAPABILITIES = {
  userId: "00000000-0000-0000-0000-000000000001",
  tenantId: "00000000-0000-0000-0000-0000000000aa",
  locationId: "00000000-0000-0000-0000-0000000000b1",
  isPlatformAdmin: false,
  // T12 pages and the T15 catalog are permission-gated; grant the admin
  // permissions so the pages and Settings cards are reachable in the e2e run.
  permissions: [
    "settings.read",
    "tenancy.location.read",
    "users.manage",
    "roles.manage",
    "audit.read",
    "catalog.read",
    "catalog.manage",
    "inventory.read",
    "inventory.manage",
    "inventory.approve_variance",
    "shift.read",
    "cash.reconcile",
  ],
  discountLimits: { maxLinePpm: 0, maxOrderPpm: 0, maxLineAmountMinor: null },
  canSetDefaultPrices: true,
  modules: [
    "pos-core",
    "catalog",
    "inventory",
    "settings",
    "tenancy",
    "access",
    "audit",
    "sync",
    "printing",
    "variants",
    "price-levels",
    "multi-location",
    "transfers",
    "stock-take",
  ],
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
        {
          roleId: ROLES.roles[1].id,
          locationId: LOCATIONS.locations[0].id,
          roleKey: "cashier",
          roleName: "Cashier",
        },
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

// --- In-memory catalog -----------------------------------------------------
const db = {
  products: [],
  variants: [],
  barcodes: [],
  prices: [],
  images: [],
  transfers: [],
  counts: [],
};

// A deterministic variant uuid for a scanned code, so repeated scans of the same
// code resolve to the same variant (used by the transfer builder and the count).
function variantForCode(code) {
  let h = 0;
  for (let i = 0; i < code.length; i++) h = (h * 31 + code.charCodeAt(i)) >>> 0;
  const hex = h.toString(16).padStart(8, "0");
  return `cccccccc-0000-4000-8000-0000${hex}`;
}

const q = (milli) => Number(milli); // identity; the API returns milli integers

function makeProduct(body) {
  const id = randomUUID();
  const product = {
    id,
    sku: body.sku ?? `SKU-${id.slice(0, 8)}`,
    name: body.name ?? "Untitled",
    description: body.description ?? null,
    categoryId: body.categoryId ?? null,
    brandId: body.brandId ?? null,
    taxClassId: body.taxClassId ?? null,
    baseUnitId: body.baseUnitId ?? null,
    trackSerial: body.trackSerial ?? false,
    trackBatch: body.trackBatch ?? false,
    sellByDecimal: body.sellByDecimal ?? false,
    rxOnly: body.rxOnly ?? false,
    controlledSchedule: null,
    warrantyMonths: body.warrantyMonths ?? null,
    warrantyType: body.warrantyType ?? "none",
    custom: body.custom ?? {},
    pharmacy: body.pharmacy ?? null,
    archivedAt: null,
  };
  db.products.push(product);
  // Every product gets a default variant (T13).
  db.variants.push({
    id: randomUUID(),
    productId: id,
    sku: product.sku,
    name: null,
    attributes: {},
    isDefault: true,
    archivedAt: null,
  });
  return product;
}

function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
    });
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        resolve({});
      }
    });
  });
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const { pathname, searchParams } = url;
  const method = req.method ?? "GET";

  // Test-only: clear the per-run in-memory stores so each Playwright test starts
  // from a clean slate (the three viewport projects share one mock process).
  if (pathname === "/__test__/reset" && method === "POST") {
    db.transfers = [];
    db.counts = [];
    return send(res, 200, { ok: true });
  }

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
    // Better Auth session reads; the 2FA sign-in POSTs are handled below.
    if (pathname.startsWith("/api/auth/")) return send(res, 200, {});
  }

  // Empty master-data lists are fine for the flow.
  if (pathname === "/catalog/categories") return send(res, 200, { categories: [] });
  if (pathname === "/catalog/brands") return send(res, 200, { brands: [] });
  if (pathname === "/catalog/tax-classes") return send(res, 200, { taxClasses: [] });
  if (pathname === "/catalog/units") return send(res, 200, { units: [] });
  if (pathname === "/catalog/custom-fields") return send(res, 200, { defs: [] });
  if (pathname === "/pricing/price-levels") return send(res, 200, { priceLevels: [] });
  if (pathname === "/catalog/search") return send(res, 200, { results: [] });
  if (pathname === "/catalog/product-images") return send(res, 200, { images: [] });

  if (pathname === "/catalog/products" && method === "GET") {
    return send(res, 200, { products: db.products, total: db.products.length });
  }
  if (pathname === "/catalog/products" && method === "POST") {
    const product = makeProduct(await readBody(req));
    return send(res, 201, { product });
  }
  const productMatch = pathname.match(/^\/catalog\/products\/([^/]+)$/);
  if (productMatch) {
    const product = db.products.find((p) => p.id === productMatch[1]);
    if (!product) return send(res, 404, { message: "not found" });
    return send(res, 200, { product });
  }

  if (pathname === "/catalog/variants" && method === "GET") {
    const productId = searchParams.get("productId");
    return send(res, 200, { variants: db.variants.filter((v) => v.productId === productId) });
  }
  if (pathname === "/catalog/variants" && method === "POST") {
    const body = await readBody(req);
    const variant = {
      id: randomUUID(),
      productId: body.productId,
      sku: body.sku,
      name: body.name ?? null,
      attributes: {},
      isDefault: false,
      archivedAt: null,
    };
    db.variants.push(variant);
    return send(res, 201, { variant });
  }

  if (pathname === "/catalog/barcodes" && method === "GET") {
    const variantId = searchParams.get("variantId");
    return send(res, 200, { barcodes: db.barcodes.filter((b) => b.variantId === variantId) });
  }
  if (
    (pathname === "/catalog/barcodes" || pathname === "/catalog/barcodes/generate") &&
    method === "POST"
  ) {
    const body = await readBody(req);
    const barcode = {
      id: randomUUID(),
      variantId: body.variantId,
      unitId: body.unitId ?? null,
      code: body.code ?? `2${Math.floor(Math.random() * 1e11)}`.padEnd(13, "0").slice(0, 13),
      symbology: "ean13",
      isPrimary: body.isPrimary ?? false,
    };
    db.barcodes.push(barcode);
    return send(res, 201, { barcode });
  }

  if (pathname === "/pricing/prices" && method === "GET") {
    const variantId = searchParams.get("variantId");
    return send(res, 200, { prices: db.prices.filter((p) => p.variantId === variantId) });
  }
  if (pathname === "/pricing/prices" && method === "POST") {
    const body = await readBody(req);
    const price = {
      id: randomUUID(),
      variantId: body.variantId,
      priceLevelId: body.priceLevelId ?? null,
      locationId: body.locationId ?? null,
      unitId: body.unitId ?? null,
      customerLevelId: null,
      effectiveFrom: new Date().toISOString(),
      effectiveTo: null,
      unitPrice: body.unitPrice,
      currency: body.currency ?? "LKR",
      archivedAt: null,
    };
    db.prices.push(price);
    return send(res, 201, { price });
  }

  // --- Inventory: barcode resolve, levels, transfers, stock-takes (T19) ---
  if (pathname === "/catalog/barcodes/resolve" && method === "GET") {
    const code = searchParams.get("code") ?? "";
    const vid = variantForCode(code);
    return send(res, 200, {
      match: {
        barcode: { id: randomUUID(), variantId: vid, code, symbology: "ean13", isPrimary: true },
        variant: {
          id: vid,
          productId: randomUUID(),
          sku: code,
          name: null,
          attributes: {},
          isDefault: true,
          archivedAt: null,
        },
        product: { id: randomUUID(), sku: code, name: `Item ${code.slice(-4)}` },
      },
    });
  }
  if (pathname === "/inventory/levels" && method === "GET") {
    return send(res, 200, { levels: [], total: 0 });
  }
  if (pathname === "/inventory/low-stock" && method === "GET") return send(res, 200, { items: [] });
  if (pathname === "/inventory/levels/negative" && method === "GET")
    return send(res, 200, { items: [] });
  if (pathname === "/inventory/movements" && method === "GET") {
    return send(res, 200, { movements: [], total: 0 });
  }
  if (pathname === "/inventory/warranty" && method === "GET") {
    return send(res, 404, { message: "not found" });
  }

  // Transfers
  if (pathname === "/inventory/transfers" && method === "GET") {
    const status = searchParams.get("status");
    const transfers = db.transfers
      .map((t) => t.transfer)
      .filter((t) => !status || t.status === status);
    return send(res, 200, { transfers, total: transfers.length });
  }
  if (pathname === "/inventory/transfers" && method === "POST") {
    const body = await readBody(req);
    const id = randomUUID();
    const transfer = {
      id,
      reference: body.reference ?? null,
      fromLocationId: body.fromLocationId,
      toLocationId: body.toLocationId,
      status: "draft",
      note: body.note ?? null,
      sentAt: null,
      receivedAt: null,
      closedAt: null,
    };
    const lines = (body.lines ?? []).map((l) => ({
      id: randomUUID(),
      transferId: id,
      variantId: l.variantId,
      batchId: l.batchId ?? null,
      serialId: l.serialId ?? null,
      qtyMilli: l.qtyMilli,
      receivedQtyMilli: 0,
      discrepancyReason: null,
      note: l.note ?? null,
    }));
    db.transfers.push({ transfer, lines });
    return send(res, 201, { transfer, lines });
  }
  const transferMatch = pathname.match(
    /^\/inventory\/transfers\/([^/]+)(\/(send|receive|close|cancel))?$/,
  );
  if (transferMatch) {
    const rec = db.transfers.find((t) => t.transfer.id === transferMatch[1]);
    if (!rec) return send(res, 404, { message: "not found" });
    const verb = transferMatch[3];
    if (!verb && method === "GET") return send(res, 200, rec);
    if (verb === "send") rec.transfer.status = "sent";
    if (verb === "cancel") rec.transfer.status = "cancelled";
    if (verb === "receive") {
      const body = await readBody(req);
      for (const r of body.lines ?? []) {
        const line = rec.lines.find((l) => l.id === r.lineId);
        if (line)
          line.receivedQtyMilli = Math.min(line.qtyMilli, line.receivedQtyMilli + r.receivedMilli);
      }
      if (rec.lines.every((l) => l.receivedQtyMilli >= l.qtyMilli))
        rec.transfer.status = "received";
    }
    if (verb === "close") {
      const body = await readBody(req);
      for (const l of rec.lines)
        if (l.receivedQtyMilli < l.qtyMilli) l.discrepancyReason = body.discrepancyReason ?? "";
      rec.transfer.status = "closed";
    }
    return send(res, 200, rec);
  }

  // Stock-takes
  if (pathname === "/inventory/stock-counts" && method === "GET") {
    const counts = db.counts.map((c) => c.count);
    return send(res, 200, { counts, total: counts.length });
  }
  if (pathname === "/inventory/stock-counts" && method === "POST") {
    const body = await readBody(req);
    const id = randomUUID();
    const count = {
      id,
      reference: body.reference ?? null,
      locationId: body.locationId,
      scope: body.scope ?? "full",
      scopeRef: body.scopeRef ?? null,
      status: "draft",
      note: body.note ?? null,
      frozenAt: null,
      approvedAt: null,
    };
    db.counts.push({ count, lines: [], entries: {} });
    return send(res, 201, { count, lines: [] });
  }
  const countMatch = pathname.match(
    /^\/inventory\/stock-counts\/([^/]+)(\/(freeze|entries|review|approve|cancel))?$/,
  );
  if (countMatch) {
    const rec = db.counts.find((c) => c.count.id === countMatch[1]);
    if (!rec) return send(res, 404, { message: "not found" });
    const verb = countMatch[3];
    const withVariance = () => ({
      count: rec.count,
      lines: rec.lines.map((l) => {
        // A single counter in the mock, so the merged count is also the caller's own.
        const counted = `${l.variantId}:` in rec.entries;
        return {
          ...l,
          counted,
          myQtyMilli: counted ? l.countedQtyMilli : null,
          varianceQtyMilli: counted ? l.countedQtyMilli - l.snapshotQtyMilli : 0,
        };
      }),
    });
    if (!verb && method === "GET") return send(res, 200, withVariance());
    if (verb === "freeze") {
      rec.count.status = "counting";
      rec.count.frozenAt = new Date().toISOString();
      // One expected product that the browser test never scans.
      rec.lines.push({
        id: randomUUID(),
        countId: rec.count.id,
        variantId: randomUUID(),
        batchId: null,
        snapshotQtyMilli: 7000,
        countedQtyMilli: 0,
      });
    }
    if (verb === "entries") {
      const body = await readBody(req);
      for (const e of body.entries ?? []) {
        const key = `${e.variantId}:${e.batchId ?? ""}`;
        rec.entries[key] = rec.entries[key] ?? {};
        rec.entries[key]["c"] = e.qtyMilli; // single counter in the mock
        let line = rec.lines.find(
          (l) => l.variantId === e.variantId && (l.batchId ?? "") === (e.batchId ?? ""),
        );
        if (!line) {
          line = {
            id: randomUUID(),
            countId: rec.count.id,
            variantId: e.variantId,
            batchId: e.batchId ?? null,
            snapshotQtyMilli: 0,
            countedQtyMilli: 0,
          };
          rec.lines.push(line);
        }
        line.countedQtyMilli = Object.values(rec.entries[key]).reduce((s, v) => s + q(v), 0);
      }
    }
    if (verb === "review") rec.count.status = "review";
    if (verb === "approve") {
      if ((await readBody(req)).uncountedAsZero) {
        for (const l of rec.lines) rec.entries[`${l.variantId}:`] ??= { c: 0 };
      }
      rec.count.status = "approved";
      rec.count.approvedAt = new Date().toISOString();
    }
    if (verb === "cancel") rec.count.status = "cancelled";
    return send(res, 200, withVariance());
  }

  // --- T12 user management, invitations, impersonation and 2FA auth ---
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
