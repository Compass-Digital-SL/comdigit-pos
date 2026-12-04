# OS check — Ubuntu 24.04 vs 26.04 LTS for the server blueprint (T01 §6)

The cell/self-owned server blueprint (ADR-0003) runs Docker Compose on Ubuntu
LTS. This compares the two candidate LTS lines for Docker, Postgres 18 and WAL-G.

| Concern | Ubuntu 24.04 LTS (Noble) | Ubuntu 26.04 LTS |
|---|---|---|
| Standard support | to Apr 2029 (ESM to 2034) | to ~Apr 2031 (ESM later) |
| Released | Apr 2024 — mature, every image/driver tested against it | Apr 2026 — newer, fewer third-party guides |
| Docker Engine | official `docker-ce` apt repo publishes a `noble` suite | repo coverage trails a new release for weeks–months |
| Postgres 18 | runs as the `postgres:18` **container**, so host libc version is irrelevant | same |
| WAL-G | shipped as a **static release binary** (no apt dependency) | same |
| Kernel / cloud-init | long-proven on all target VPS providers | newer kernel; verify provider images exist |

**Recommendation: Ubuntu 24.04 LTS for v1.0.** Everything we deploy is a
container or a static binary, so the host only needs Docker + cloud-init, which
24.04 supports today with the widest provider image coverage and the longest
track record. 26.04 is re-evaluated at the first major-version server refresh
(its own task + ADR amendment, per ADR-0001's runtime-upgrade policy). This does
not change ADR-0001's row ("Ubuntu LTS 24.04 or 26.04; T01 decides") — it fills
the decision in: **24.04**.

> Not executed in this environment (no Ubuntu host / Docker daemon available).
> Verify the `docker-ce` `noble` suite and the pinned WAL-G release tag during
> the T06 hosting-blueprint task.
