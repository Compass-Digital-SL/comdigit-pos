/**
 * Object storage for product images (T13). The catalog service validates and
 * sniffs the bytes (via `@comdigit/core`), then hands them to an `ImageStore`
 * which persists them and returns a stable storage key the DB row records.
 *
 * The interface is the seam: production wires an S3-compatible adapter
 * (configurable endpoint, per-instance bucket); dev, tests and offline installs
 * use {@link InMemoryImageStore}. Re-encoding/resizing with a native image
 * library (sharp) is a follow-up — see the T13 handoff — so this stores the
 * validated original bytes under a content-addressed key.
 */
export interface StoredObject {
  key: string;
  contentType: string;
  byteSize: number;
}

export interface ImageStore {
  put(tenantId: string, bytes: Uint8Array, contentType: string): Promise<StoredObject>;
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
}

/** A process-local store (dev/test/offline). Not durable across restarts. */
export class InMemoryImageStore implements ImageStore {
  private readonly objects = new Map<string, { bytes: Uint8Array; contentType: string }>();

  async put(tenantId: string, bytes: Uint8Array, contentType: string): Promise<StoredObject> {
    const { createHash } = await import("node:crypto");
    const digest = createHash("sha256").update(bytes).digest("hex");
    const ext = contentType.split("/")[1] ?? "bin";
    const key = `${tenantId}/${digest}.${ext}`;
    this.objects.set(key, { bytes, contentType });
    return { key, contentType, byteSize: bytes.byteLength };
  }

  async get(key: string): Promise<Uint8Array | null> {
    return this.objects.get(key)?.bytes ?? null;
  }

  async delete(key: string): Promise<void> {
    this.objects.delete(key);
  }
}
