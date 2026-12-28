//! COMDIGIT POS durable local store core (T21b, ADR-0006).
//!
//! The platform-agnostic durability layer the Tauri app wraps: a SQLite store
//! (`journal_mode=WAL`, `synchronous=FULL`) plus an fsync'd JSONL journal, with
//! pre-update backup and safe-mode file moves. Deliberately free of any Tauri
//! dependency so it compiles and unit-tests (`cargo test -p pos-store`) on a
//! Windows runner without the built frontend/icons that `generate_context!`
//! needs, and so the crash-loop harness links only this crate.

pub mod backup;
pub mod journal;
pub mod store;
