//! Pre-update local backup and safe-mode file moves (T21b, ADR-0006).
//!
//! Before every app update the terminal snapshots its local DB + journal so a
//! bad update can be rolled back with data intact. When the startup self-check
//! finds a corrupt DB, the old store is moved aside (preserved for support,
//! T40) and a fresh empty DB + journal is started so selling continues — the
//! shell never blocks on a broken file.
//!
//! All of this is plain filesystem work over the store's own paths, so it is
//! unit-tested with `cargo test` on a real temp directory.

use std::io;
use std::path::{Path, PathBuf};

/// A timestamp-ish, filesystem-safe suffix derived from the system clock.
/// Monotonic enough to keep successive backups/preserved files distinct.
fn stamp() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    format!("{ms}")
}

/// Copy the live DB (and its WAL/SHM sidecars, if present) plus the journal
/// directory into a labelled backup folder beside the store. Returns the backup
/// directory path. The caller should checkpoint the WAL first so the copied DB
/// is self-contained.
pub fn backup(db_path: &Path, journal_dir: &Path, label: &str) -> Result<PathBuf, io::Error> {
    let base = db_path
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."));
    let dest = base.join("backups").join(format!("{label}-{}", stamp()));
    std::fs::create_dir_all(&dest)?;

    // DB file and its WAL/SHM sidecars.
    if let Some(name) = db_path.file_name() {
        copy_if_exists(db_path, &dest.join(name))?;
        for ext in ["-wal", "-shm"] {
            let side = sidecar(db_path, ext);
            if side.exists() {
                if let Some(side_name) = side.file_name() {
                    copy_if_exists(&side, &dest.join(side_name))?;
                }
            }
        }
    }

    // Journal directory.
    if journal_dir.exists() {
        let dest_journal = dest.join("journal");
        std::fs::create_dir_all(&dest_journal)?;
        for entry in std::fs::read_dir(journal_dir)? {
            let path = entry?.path();
            if path.is_file() {
                if let Some(name) = path.file_name() {
                    std::fs::copy(&path, dest_journal.join(name))?;
                }
            }
        }
    }

    Ok(dest)
}

/// Safe mode: move the corrupt DB (and sidecars) aside for support. Returns the
/// new path of the preserved DB. The journal is left in place so support can
/// reconcile it against the preserved DB.
pub fn preserve_corrupt_store(db_path: &Path) -> Result<PathBuf, io::Error> {
    let preserved = append_suffix(db_path, &format!(".corrupt-{}", stamp()));
    rename_if_exists(db_path, &preserved)?;
    for ext in ["-wal", "-shm"] {
        let side = sidecar(db_path, ext);
        if side.exists() {
            let dest = append_suffix(&preserved, ext);
            rename_if_exists(&side, &dest)?;
        }
    }
    Ok(preserved)
}

/// Safe mode: start a fresh empty journal directory so selling can continue.
/// The fresh DB itself is created by reopening the store at `db_path` (now
/// vacant after `preserve_corrupt_store`); this clears any stale journal.
pub fn start_fresh_journal(journal_dir: &Path) -> Result<(), io::Error> {
    if journal_dir.exists() {
        let preserved = append_suffix(journal_dir, &format!(".corrupt-{}", stamp()));
        std::fs::rename(journal_dir, &preserved)?;
    }
    std::fs::create_dir_all(journal_dir)?;
    Ok(())
}

fn sidecar(db_path: &Path, ext: &str) -> PathBuf {
    append_suffix(db_path, ext)
}

fn append_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut s = path.as_os_str().to_os_string();
    s.push(suffix);
    PathBuf::from(s)
}

fn copy_if_exists(from: &Path, to: &Path) -> Result<(), io::Error> {
    if from.exists() {
        std::fs::copy(from, to)?;
    }
    Ok(())
}

fn rename_if_exists(from: &Path, to: &Path) -> Result<(), io::Error> {
    if from.exists() {
        std::fs::rename(from, to)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backup_copies_db_and_journal() {
        let tmp = tempfile::tempdir().unwrap();
        let db = tmp.path().join("pos.sqlite");
        let journal = tmp.path().join("journal");
        std::fs::create_dir_all(&journal).unwrap();
        std::fs::write(&db, b"DBDATA").unwrap();
        std::fs::write(journal.join("journal-2026-12-28.jsonl"), b"{}\n").unwrap();

        let dest = backup(&db, &journal, "pre-update-0.4.0").unwrap();
        assert!(dest.join("pos.sqlite").exists());
        assert!(dest.join("journal").join("journal-2026-12-28.jsonl").exists());
    }

    #[test]
    fn preserve_moves_corrupt_db_aside() {
        let tmp = tempfile::tempdir().unwrap();
        let db = tmp.path().join("pos.sqlite");
        std::fs::write(&db, b"corrupt").unwrap();
        std::fs::write(append_suffix(&db, "-wal"), b"wal").unwrap();

        let preserved = preserve_corrupt_store(&db).unwrap();
        assert!(preserved.exists());
        assert!(!db.exists(), "the corrupt DB path must be vacant for a fresh store");
        assert!(append_suffix(&preserved, "-wal").exists());
    }

    #[test]
    fn fresh_journal_preserves_old_and_starts_empty() {
        let tmp = tempfile::tempdir().unwrap();
        let journal = tmp.path().join("journal");
        std::fs::create_dir_all(&journal).unwrap();
        std::fs::write(journal.join("journal-2026-12-28.jsonl"), b"{}\n").unwrap();

        start_fresh_journal(&journal).unwrap();
        assert!(journal.exists());
        assert_eq!(std::fs::read_dir(&journal).unwrap().count(), 0);
    }
}
