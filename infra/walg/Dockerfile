# COMDIGIT POS — WAL-G sidecar (ADR-0014).
# Continuous WAL archiving + nightly per-DB encrypted pg_dump to Cloudflare R2.
# libsodium encryption; keys held by Compass ops (cells) or escrowed with the
# customer (self-owned). No secret is baked in: config comes from walg.env.
FROM postgres:18

ARG WALG_VERSION=v3.0.5
ADD https://github.com/wal-g/wal-g/releases/download/${WALG_VERSION}/wal-g-pg-ubuntu-22.04-amd64.tar.gz /tmp/walg.tar.gz
RUN tar -xzf /tmp/walg.tar.gz -C /usr/local/bin \
    && mv /usr/local/bin/wal-g-pg-ubuntu-22.04-amd64 /usr/local/bin/wal-g \
    && chmod +x /usr/local/bin/wal-g \
    && rm /tmp/walg.tar.gz

COPY dump-all.sh /usr/local/bin/dump-all.sh
RUN chmod +x /usr/local/bin/dump-all.sh

# Drop privileges: run as the postgres image's built-in unprivileged user
# (uid 999). Build-time steps above need root; the runtime dump loop and wal-g
# only talk to Postgres over the socket/network, so no root is required
# (Trivy DS-0002).
USER postgres

# Nightly dump at 02:15 cell time; WAL archiving is driven by postgres itself.
# A real deployment wires this to the host scheduler or a cron sidecar; shown
# here as the command the cell runs.
CMD ["bash", "-lc", "while true; do sleep 86400; /usr/local/bin/dump-all.sh; done"]
