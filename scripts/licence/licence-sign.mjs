#!/usr/bin/env node
/**
 * `licence sign` — the offline Compass licensing CLI (T10; ADR-0010).
 *
 * Signs a licence payload with the Ed25519 **private key**, producing a signed
 * licence document the API installs and verifies offline against the embedded
 * (or pinned) public key. The private key lives offline at Compass — it is
 * never committed and never shipped to an instance. The fleet console (T39)
 * will issue licences through a UI; this CLI is the ops path until then and for
 * offline sites.
 *
 * Prerequisite: build the modules package once so the signing logic is
 * available —  `pnpm --filter @comdigit/modules build`.
 *
 * Usage:
 *   node scripts/licence/licence-sign.mjs keygen [--out-dir DIR]
 *       Generate an Ed25519 key pair. Prints the raw base64url PUBLIC key (to
 *       embed as COMPASS_LICENCE_PUBLIC_KEY or set as LICENCE_PUBLIC_KEY) and
 *       writes the PKCS#8 PRIVATE key PEM to DIR/licence-private.pem (default
 *       cwd). Keep the private key offline; never commit it.
 *
 *   node scripts/licence/licence-sign.mjs sign --payload FILE --key FILE [--out FILE]
 *       Sign the JSON payload in FILE with the private key PEM in FILE. Writes
 *       the signed licence JSON to --out (or stdout). The key may instead come
 *       from the LICENCE_PRIVATE_KEY env var (PEM text).
 *
 * The payload JSON matches the LicencePayload schema, e.g.:
 *   {
 *     "customerId": "acme-001", "instanceId": "acme-prod",
 *     "modules": ["pos-core", "customers", "loyalty"],
 *     "limits": { "locations": 2, "terminals": 5, "users": 10 },
 *     "channel": "stable",
 *     "issuedAt": "2026-12-05T00:00:00.000Z",
 *     "serviceUntil": "2027-03-05T00:00:00.000Z",
 *     "hostingUntil": null,
 *     "expiresAt": "2031-12-05T00:00:00.000Z"
 *   }
 */
import { generateKeyPairSync } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
// Import the shared signing logic from the built modules package (single source
// of truth for the canonical bytes — the API verifies against the same logic).
const licenceModule = resolve(here, "../../packages/modules/dist/licence.js");

function fail(message) {
  process.stderr.write(`licence-sign: ${message}\n`);
  process.exit(1);
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        args[key] = next;
        i++;
      } else {
        args[key] = true;
      }
    }
  }
  return args;
}

async function loadLicenceLib() {
  try {
    return await import(pathToFileURL(licenceModule).href);
  } catch (err) {
    fail(
      `could not load ${licenceModule} — build it first with ` +
        `"pnpm --filter @comdigit/modules build" (${err.message})`,
    );
  }
}

function cmdKeygen(args) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const rawPub = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64url");
  const pem = privateKey.export({ format: "pem", type: "pkcs8" }).toString();
  const outDir = typeof args["out-dir"] === "string" ? args["out-dir"] : process.cwd();
  const keyPath = join(outDir, "licence-private.pem");
  writeFileSync(keyPath, pem, { mode: 0o600 });
  process.stdout.write(`PUBLIC KEY (base64url, embed / set LICENCE_PUBLIC_KEY):\n${rawPub}\n\n`);
  process.stdout.write(`PRIVATE KEY written to: ${keyPath}\n`);
  process.stderr.write("Keep the private key OFFLINE. Never commit it.\n");
}

async function cmdSign(args) {
  if (!args.payload || typeof args.payload !== "string") fail("--payload FILE is required");
  const keyPem = process.env.LICENCE_PRIVATE_KEY
    ? process.env.LICENCE_PRIVATE_KEY
    : args.key && typeof args.key === "string"
      ? readFileSync(args.key, "utf8")
      : fail("--key FILE or LICENCE_PRIVATE_KEY env is required");

  let payload;
  try {
    payload = JSON.parse(readFileSync(args.payload, "utf8"));
  } catch (err) {
    fail(`cannot read/parse payload: ${err.message}`);
  }

  const { signLicence, LicencePayload } = await loadLicenceLib();
  const checked = LicencePayload.safeParse(payload);
  if (!checked.success) {
    fail(`invalid payload:\n${checked.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n")}`);
  }

  let signed;
  try {
    signed = signLicence(checked.data, keyPem);
  } catch (err) {
    fail(`signing failed: ${err.message}`);
  }

  const out = `${JSON.stringify(signed, null, 2)}\n`;
  if (args.out && typeof args.out === "string") {
    writeFileSync(args.out, out);
    process.stderr.write(`signed licence written to ${args.out}\n`);
  } else {
    process.stdout.write(out);
  }
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);
  if (cmd === "keygen") return cmdKeygen(args);
  if (cmd === "sign") return cmdSign(args);
  fail("usage: licence-sign.mjs <keygen|sign> [options] (see file header)");
}

await main();
