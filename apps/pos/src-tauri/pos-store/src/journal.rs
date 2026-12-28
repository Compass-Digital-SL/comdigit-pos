//! Append-only sale journal (T21b, ADR-0006).
//!
//! A second, independent copy of every completed sale, written as an fsync'd
//! JSONL line into one file per business day (`journal-YYYY-MM-DD.jsonl`). On
//! startup the shell cross-checks the journal against the DB and re-imports any
//! sale found only in the journal (a crash between the journal write and the DB
//! commit). The desktop app has this journal; the R1 PWA relies on
//! SQLite-WASM/OPFS alone (ADR-0013-A1), with a second OPFS journal file.
//!
//! The business day is taken from the first 10 characters of the sale's
//! `occurred_at` ISO timestamp, which the TypeScript layer already renders in
//! the tenant timezone (default Asia/Colombo), so this module needs no timezone
//! dependency.

use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::fs::{File, OpenOptions};
use std::io::{self, BufRead, BufReader, Write};
use std::path::{Path, PathBuf};

/// One journaled sale — the fsync'd JSONL line (mirrors the TS `JournalEntry`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JournalEntry {
    #[serde(rename = "saleId")]
    pub sale_id: String,
    #[serde(rename = "receiptNo")]
    pub receipt_no: i64,
    pub printed: bool,
    #[serde(rename = "occurredAt")]
    pub occurred_at: String,
    /// The full sale payload, replayed verbatim when re-importing.
    pub payload: serde_json::Value,
}

/// The journal file for a sale's business day: `journal-YYYY-MM-DD.jsonl`.
pub fn day_file(journal_dir: &Path, occurred_at: &str) -> PathBuf {
    let day = occurred_at.get(0..10).unwrap_or("0000-00-00");
    journal_dir.join(format!("journal-{day}.jsonl"))
}

/// Append one JSONL line and fsync it to disk before returning.
///
/// The sale is only "complete" once this returns (ADR-0006): the DB commit that
/// follows may be lost in a crash, but the journal copy survives and is
/// re-imported on the next startup self-check.
pub fn append_line(path: &Path, line: &str) -> Result<(), io::Error> {
    let mut file: File = OpenOptions::new().create(true).append(true).open(path)?;
    file.write_all(line.as_bytes())?;
    file.write_all(b"\n")?;
    file.sync_all()?;
    Ok(())
}

/// Every journal file in the directory, oldest day first.
fn journal_files(journal_dir: &Path) -> Result<Vec<PathBuf>, io::Error> {
    let mut files: Vec<PathBuf> = Vec::new();
    if !journal_dir.exists() {
        return Ok(files);
    }
    for dir_entry in std::fs::read_dir(journal_dir)? {
        let path = dir_entry?.path();
        if path.is_file() {
            let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
            if name.starts_with("journal-") && name.ends_with(".jsonl") {
                files.push(path);
            }
        }
    }
    files.sort();
    Ok(files)
}

/// Parse every valid line of every journal file, invoking `visit` per entry.
/// A truncated trailing line (torn by a crash before fsync completed) is
/// skipped silently — it was never a completed sale.
fn for_each_entry(
    journal_dir: &Path,
    mut visit: impl FnMut(JournalEntry),
) -> Result<(), io::Error> {
    for path in journal_files(journal_dir)? {
        let reader = BufReader::new(File::open(&path)?);
        for line in reader.lines() {
            let line = line?;
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            if let Ok(entry) = serde_json::from_str::<JournalEntry>(trimmed) {
                visit(entry);
            }
        }
    }
    Ok(())
}

/// Sale ids present across all journal files.
pub fn sale_ids(journal_dir: &Path) -> Result<BTreeSet<String>, io::Error> {
    let mut ids = BTreeSet::new();
    for_each_entry(journal_dir, |e| {
        ids.insert(e.sale_id);
    })?;
    Ok(ids)
}

/// Read one journal entry by sale id; the last (newest) copy wins.
pub fn read_entry(journal_dir: &Path, sale_id: &str) -> Result<Option<JournalEntry>, io::Error> {
    let mut found: Option<JournalEntry> = None;
    for_each_entry(journal_dir, |e| {
        if e.sale_id == sale_id {
            found = Some(e);
        }
    })?;
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn day_file_uses_business_date_prefix() {
        let p = day_file(Path::new("/j"), "2026-12-28T23:30:00.000+05:30");
        assert!(p.ends_with("journal-2026-12-28.jsonl"));
    }

    #[test]
    fn round_trips_entries_across_days() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        for (id, day) in [("a", "2026-12-27T09:00:00Z"), ("b", "2026-12-28T09:00:00Z")] {
            let e = JournalEntry {
                sale_id: id.into(),
                receipt_no: 1,
                printed: true,
                occurred_at: day.into(),
                payload: json!({}),
            };
            append_line(&day_file(dir, &e.occurred_at), &serde_json::to_string(&e).unwrap())
                .unwrap();
        }
        let ids = sale_ids(dir).unwrap();
        assert!(ids.contains("a") && ids.contains("b"));
        assert_eq!(read_entry(dir, "b").unwrap().unwrap().sale_id, "b");
        assert!(read_entry(dir, "missing").unwrap().is_none());
    }

    #[test]
    fn torn_trailing_line_is_skipped() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("journal-2026-12-28.jsonl");
        // A complete line, then a half-written one with no newline (crash).
        let good = json!({"saleId":"ok","receiptNo":1,"printed":true,
                          "occurredAt":"2026-12-28T09:00:00Z","payload":{}});
        std::fs::write(&file, format!("{}\n{{\"saleId\":\"tor", good)).unwrap();
        let ids = sale_ids(tmp.path()).unwrap();
        assert!(ids.contains("ok"));
        assert_eq!(ids.len(), 1);
    }
}
