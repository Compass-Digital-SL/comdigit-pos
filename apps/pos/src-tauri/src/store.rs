//! Native durable store (T21, ADR-0006) — **skeleton, finished in T21b**.
//!
//! Opens the terminal's SQLite database with `journal_mode=WAL` and
//! `synchronous=FULL`, the durability guarantee the offline-first POS depends
//! on. The sale line, tenders, the outbox command and the JSONL journal line
//! are written in one transaction and fsync'd (see `journal.rs`). Exposed to
//! the TypeScript shell as Tauri commands (`lib.rs`) that back the storage
//! driver seam in `apps/pos/src/storage`.

use rusqlite::Connection;
use std::path::Path;

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("sqlite: {0}")]
    Sqlite(#[from] rusqlite::Error),
}

pub struct Store {
    conn: Connection,
}

impl Store {
    /// Open (or create) the store with the durability pragmas ADR-0006 requires.
    pub fn open(path: &Path) -> Result<Self, StoreError> {
        let conn = Connection::open(path)?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "FULL")?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        Ok(Self { conn })
    }

    /// `PRAGMA quick_check` — returns true when the database is intact.
    pub fn quick_check(&self) -> Result<bool, StoreError> {
        let result: String =
            self.conn
                .query_row("PRAGMA quick_check", [], |row| row.get(0))?;
        Ok(result == "ok")
    }

    /// Receipt numbers recorded in the DB (startup gap scan, sync-protocol §7).
    pub fn receipt_numbers(&self) -> Result<Vec<i64>, StoreError> {
        let mut stmt = self
            .conn
            .prepare("SELECT receipt_no FROM sales ORDER BY receipt_no")?;
        let rows = stmt.query_map([], |row| row.get::<_, i64>(0))?;
        Ok(rows.filter_map(Result::ok).collect())
    }
}
