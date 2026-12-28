//! Append-only sale journal (T21, ADR-0006) — **skeleton, finished in T21b**.
//!
//! A second, independent copy of every completed sale, written as an fsync'd
//! JSONL line per business day. On startup the shell cross-checks the journal
//! against the DB and re-imports any sale found only in the journal (a crash
//! between the journal write and the DB commit). The desktop app has this
//! journal; the R1 PWA relies on SQLite-WASM/OPFS alone (ADR-0013-A1).

use std::fs::{File, OpenOptions};
use std::io::{Error, Write};
use std::path::Path;

/// Append one JSONL line and fsync it to disk before returning.
pub fn append_line(path: &Path, line: &str) -> Result<(), Error> {
    let mut file: File = OpenOptions::new().create(true).append(true).open(path)?;
    file.write_all(line.as_bytes())?;
    file.write_all(b"\n")?;
    // fsync: the sale is only "complete" once this returns (ADR-0006).
    file.sync_all()?;
    Ok(())
}
