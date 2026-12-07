import {
  LicencePayload,
  type LicencePayload as LicencePayloadType,
  type SignedLicence,
} from "@comdigit/modules";
import type { Sql } from "../client.js";

/**
 * Licensing/settings seeding (T10): install a signed licence for a tenant and
 * set a module's enablement. The `tx`-taking helpers run inside a caller's
 * transaction that has already set `app.tenant_id`; the standalone wrappers open
 * their own tenant-scoped transaction. These trust the licence they are given
 * (the API verifies the signature before install; seeds hand in a
 * locally-signed licence for tests), so there is no verification here.
 */

/**
 * Build a well-formed licence document for seeding (tests, demo provisioning).
 * The signature is a placeholder — this is for the *read* path (the service
 * reads only the payload), never for the install route, which verifies the
 * signature. Defaults to unlimited limits and no licensable modules; override as
 * needed. Use `signLicence` (with a real key) when you need a verifiable licence.
 */
export function seedLicenceDoc(overrides: Partial<LicencePayloadType> = {}): SignedLicence {
  const payload = LicencePayload.parse({
    customerId: "seed",
    instanceId: "seed",
    modules: [],
    limits: { locations: null, terminals: null, users: null },
    channel: "stable",
    issuedAt: "2026-01-01T00:00:00.000Z",
    serviceUntil: "2099-01-01T00:00:00.000Z",
    hostingUntil: null,
    expiresAt: "2099-01-01T00:00:00.000Z",
    ...overrides,
  });
  return { payload, signature: "seeded-unverified" };
}

/** Insert a signed licence row (the latest row_version becomes the current licence). */
export async function insertLicence(
  tx: Sql,
  tenantId: string,
  signed: SignedLicence,
  installedBy?: string | null,
): Promise<void> {
  const p = signed.payload;
  await tx`
    INSERT INTO tenant_licences (
      tenant_id, customer_id, instance_id, channel, payload, signature,
      service_until, hosting_until, expires_at, installed_by
    )
    VALUES (
      ${tenantId}, ${p.customerId}, ${p.instanceId}, ${p.channel},
      ${tx.json(signed as never)}, ${signed.signature},
      ${p.serviceUntil}, ${p.hostingUntil ?? null}, ${p.expiresAt}, ${installedBy ?? null}
    )
  `;
}

/** Upsert a module's enablement choice for the tenant. */
export async function setModuleEnabled(
  tx: Sql,
  tenantId: string,
  moduleId: string,
  enabled: boolean,
): Promise<void> {
  await tx`
    INSERT INTO tenant_modules (tenant_id, module_id, enabled)
    VALUES (${tenantId}, ${moduleId}, ${enabled})
    ON CONFLICT (tenant_id, module_id)
    DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = now()
  `;
}

/** Standalone: open a tenant-scoped tx and install a licence. */
export async function seedLicence(
  sql: Sql,
  tenantId: string,
  signed: SignedLicence,
  installedBy?: string | null,
): Promise<void> {
  await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
    await insertLicence(tx as unknown as Sql, tenantId, signed, installedBy);
  });
}
