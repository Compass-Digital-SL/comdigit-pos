// Fixtures for `semgrep --test .semgrep`. Paired with comdigit.yml by name.
// `ruleid:` marks an expected finding; `ok:` marks a line that must NOT match.
// This file is NOT scanned by the CI `semgrep scan` step (it targets apps/ and
// packages/ only), so these intentional violations do not fail the real scan.

declare const db: any;
declare const sql: any;
declare const ctx: any;
declare const userId: string;
declare const someVar: string;
declare function doThing(): void;

// ---- no-raw-string-sql -----------------------------------------------------

// ruleid: no-raw-string-sql
db.execute("SELECT * FROM products WHERE id = " + userId);

// ruleid: no-raw-string-sql
db.query(`SELECT * FROM products WHERE id = ${userId}`);

// ruleid: no-raw-string-sql
db.execute(sql.raw("DROP TABLE " + userId));

// ok: no-raw-string-sql
db.execute(sql`SELECT * FROM products WHERE id = ${userId}`);

// ok: no-raw-string-sql
db.query("SELECT * FROM products WHERE id = $1", [userId]);

// ---- no-tenant-conditional -------------------------------------------------

// ruleid: no-tenant-conditional
if (ctx.tenantId === "acme") {
  doThing();
}

// ruleid: no-tenant-conditional
if (ctx.tenant.slug !== "acme-corp") {
  doThing();
}

// ok: no-tenant-conditional
if (someVar === "acme") {
  doThing();
}

// ok: no-tenant-conditional
if (ctx.tenantId === someVar) {
  doThing();
}
