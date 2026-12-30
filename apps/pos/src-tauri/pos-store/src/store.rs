//! Native durable store (T21b, ADR-0006).
//!
//! Opens the terminal's SQLite database with `journal_mode=WAL` and
//! `synchronous=FULL`, the durability guarantee the offline-first POS depends
//! on. A completed sale is written in two fsync'd steps whose **order** is the
//! durability contract (sync-protocol §7, ADR-0006):
//!
//!   1. the JSONL journal line is appended and `fsync`'d (`journal.rs`), then
//!   2. the sale row is committed in one SQLite transaction (WAL +
//!      `synchronous=FULL`, so the commit is fsync'd).
//!
//! A crash **between** the two leaves the sale in the journal only; the startup
//! self-check (`apps/pos/src/storage/self-check.ts`) re-imports it. A crash
//! during the DB commit cannot tear the WAL frame, so `quick_check` still
//! passes after reopen.
//!
//! This module is deliberately free of any Tauri dependency so the durability
//! behaviour is exercised by plain `cargo test` and by the crash-loop harness
//! (`scripts/pos-crash-loop.*`) on a real filesystem. The Tauri command layer
//! (`commands.rs`) resolves paths and exposes these operations to the
//! TypeScript `StorageDriver` seam.

use rusqlite::{Connection, OptionalExtension};
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use crate::journal::{self, JournalEntry};

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("sqlite: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("journal: {0}")]
    Journal(#[from] std::io::Error),
    #[error("json: {0}")]
    Json(#[from] serde_json::Error),
}

/// The local durable store: a SQLite database plus its sibling JSONL journal
/// directory (one file per business day).
pub struct Store {
    conn: Connection,
    db_path: PathBuf,
    journal_dir: PathBuf,
}

impl Store {
    /// Open (or create) the store with the durability pragmas ADR-0006 requires
    /// and ensure the local durability schema exists.
    ///
    /// `journal_dir` holds the per-business-day `journal-YYYY-MM-DD.jsonl`
    /// files; it is created if absent.
    pub fn open(db_path: &Path, journal_dir: &Path) -> Result<Self, StoreError> {
        std::fs::create_dir_all(journal_dir)?;
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(db_path)?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "FULL")?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        let store = Self {
            conn,
            db_path: db_path.to_path_buf(),
            journal_dir: journal_dir.to_path_buf(),
        };
        store.ensure_schema()?;
        Ok(store)
    }

    /// The local durability schema. Expand/contract only (CLAUDE.md): the
    /// selling schema (T22+) adds tables; it never rewrites these columns.
    fn ensure_schema(&self) -> Result<(), StoreError> {
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS sales (
                 sale_id     TEXT PRIMARY KEY,
                 receipt_no  INTEGER NOT NULL,
                 printed     INTEGER NOT NULL DEFAULT 0,
                 occurred_at TEXT NOT NULL,
                 payload     TEXT NOT NULL
             );
             CREATE UNIQUE INDEX IF NOT EXISTS sales_receipt_no ON sales (receipt_no);",
        )?;
        Ok(())
    }

    pub fn db_path(&self) -> &Path {
        &self.db_path
    }

    pub fn journal_dir(&self) -> &Path {
        &self.journal_dir
    }

    /// `PRAGMA quick_check` — returns true when the database is intact. A
    /// corrupt file typically surfaces here as `false` or as a thrown error
    /// (handled as corrupt by the caller / self-check orchestrator).
    pub fn quick_check(&self) -> Result<bool, StoreError> {
        let result: String = self
            .conn
            .query_row("PRAGMA quick_check", [], |row| row.get(0))?;
        Ok(result == "ok")
    }

    /// Record one completed sale durably. The journal line is fsync'd **first**
    /// so a crash before the DB commit leaves a journal-only sale that the
    /// startup self-check re-imports (ADR-0006 ordering).
    pub fn record_sale(&self, entry: &JournalEntry) -> Result<(), StoreError> {
        let line = serde_json::to_string(entry)?;
        journal::append_line(&journal::day_file(&self.journal_dir, &entry.occurred_at), &line)?;
        self.insert_sale(entry)?;
        Ok(())
    }

    /// Commit the sale row in one transaction (WAL, `synchronous=FULL`). Used by
    /// both the live write path and journal re-import. Idempotent on `sale_id`.
    pub fn insert_sale(&self, entry: &JournalEntry) -> Result<(), StoreError> {
        self.conn.execute(
            "INSERT OR IGNORE INTO sales (sale_id, receipt_no, printed, occurred_at, payload)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            rusqlite::params![
                entry.sale_id,
                entry.receipt_no,
                entry.printed as i64,
                entry.occurred_at,
                serde_json::to_string(&entry.payload)?,
            ],
        )?;
        Ok(())
    }

    /// Sale ids present in the SQLite DB.
    pub fn db_sale_ids(&self) -> Result<BTreeSet<String>, StoreError> {
        let mut stmt = self.conn.prepare("SELECT sale_id FROM sales")?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
        Ok(rows.filter_map(Result::ok).collect())
    }

    /// Sale ids present in any journal file.
    pub fn journal_sale_ids(&self) -> Result<BTreeSet<String>, StoreError> {
        Ok(journal::sale_ids(&self.journal_dir)?)
    }

    /// Read one journal entry by sale id (the newest copy wins).
    pub fn read_journal_entry(&self, sale_id: &str) -> Result<Option<JournalEntry>, StoreError> {
        Ok(journal::read_entry(&self.journal_dir, sale_id)?)
    }

    /// Re-import a sale found only in the journal back into the DB.
    pub fn reimport_sale(&self, entry: &JournalEntry) -> Result<(), StoreError> {
        self.insert_sale(entry)
    }

    /// Receipt numbers recorded in the DB (startup gap scan, sync-protocol §7).
    pub fn receipt_numbers(&self) -> Result<Vec<i64>, StoreError> {
        let mut stmt = self
            .conn
            .prepare("SELECT receipt_no FROM sales ORDER BY receipt_no")?;
        let rows = stmt.query_map([], |row| row.get::<_, i64>(0))?;
        Ok(rows.filter_map(Result::ok).collect())
    }

    /// Sale ids committed to the DB but not yet confirmed printed.
    pub fn committed_not_printed(&self) -> Result<Vec<String>, StoreError> {
        let mut stmt = self
            .conn
            .prepare("SELECT sale_id FROM sales WHERE printed = 0 ORDER BY receipt_no")?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
        Ok(rows.filter_map(Result::ok).collect())
    }

    /// Mark a sale printed (called once the receipt is confirmed printed).
    pub fn mark_printed(&self, sale_id: &str) -> Result<(), StoreError> {
        self.conn
            .execute("UPDATE sales SET printed = 1 WHERE sale_id = ?1", [sale_id])?;
        Ok(())
    }

    /// Checkpoint the WAL into the main DB file (used before a backup copy so
    /// the copied `.sqlite` is self-contained).
    pub fn checkpoint(&self) -> Result<(), StoreError> {
        self.conn
            .query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))
            .optional()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::journal::JournalEntry;
    use serde_json::json;

    fn entry(id: &str, receipt: i64, printed: bool) -> JournalEntry {
        JournalEntry {
            sale_id: id.to_string(),
            receipt_no: receipt,
            printed,
            occurred_at: "2026-12-28T10:00:00.000Z".to_string(),
            payload: json!({ "saleId": id, "total": 1000 }),
        }
    }

    fn open(tmp: &Path) -> Store {
        Store::open(&tmp.join("pos.sqlite"), &tmp.join("journal")).unwrap()
    }

    #[test]
    fn fresh_store_passes_quick_check() {
        let tmp = tempfile::tempdir().unwrap();
        let store = open(tmp.path());
        assert!(store.quick_check().unwrap());
        assert!(store.db_sale_ids().unwrap().is_empty());
    }

    #[test]
    fn record_sale_writes_journal_then_db() {
        let tmp = tempfile::tempdir().unwrap();
        let store = open(tmp.path());
        store.record_sale(&entry("s1", 1, true)).unwrap();
        assert!(store.db_sale_ids().unwrap().contains("s1"));
        assert!(store.journal_sale_ids().unwrap().contains("s1"));
        assert_eq!(store.receipt_numbers().unwrap(), vec![1]);
    }

    #[test]
    fn reopen_recovers_and_passes_quick_check() {
        let tmp = tempfile::tempdir().unwrap();
        {
            let store = open(tmp.path());
            store.record_sale(&entry("s1", 1, true)).unwrap();
            store.record_sale(&entry("s2", 2, false)).unwrap();
        }
        let store = open(tmp.path());
        assert!(store.quick_check().unwrap());
        assert_eq!(store.db_sale_ids().unwrap().len(), 2);
        assert_eq!(store.committed_not_printed().unwrap(), vec!["s2".to_string()]);
    }

    #[test]
    fn journal_only_sale_is_reimported() {
        let tmp = tempfile::tempdir().unwrap();
        let store = open(tmp.path());
        // Simulate a crash after the journal fsync but before the DB commit.
        let e = entry("ghost", 7, false);
        let line = serde_json::to_string(&e).unwrap();
        journal::append_line(&journal::day_file(store.journal_dir(), &e.occurred_at), &line)
            .unwrap();

        let journal_ids = store.journal_sale_ids().unwrap();
        let db_ids = store.db_sale_ids().unwrap();
        assert!(journal_ids.contains("ghost"));
        assert!(!db_ids.contains("ghost"));

        let found = store.read_journal_entry("ghost").unwrap().unwrap();
        store.reimport_sale(&found).unwrap();
        assert!(store.db_sale_ids().unwrap().contains("ghost"));
    }

    #[test]
    fn insert_is_idempotent_on_sale_id() {
        let tmp = tempfile::tempdir().unwrap();
        let store = open(tmp.path());
        store.insert_sale(&entry("s1", 1, true)).unwrap();
        store.insert_sale(&entry("s1", 1, true)).unwrap();
        assert_eq!(store.db_sale_ids().unwrap().len(), 1);
    }
}
