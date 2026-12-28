//! Crash-loop durability harness (T21b, ADR-0006 / sync-protocol §7).
//!
//! Two subcommands, driven by `scripts/pos-crash-loop.*`:
//!
//!   crash_writer write <db> <journal> <from_receipt>
//!       Record sales forever, each written durably (journal fsync, then DB
//!       commit under WAL + `synchronous=FULL`). The harness `kill -9`s this
//!       mid-write to simulate a power cut.
//!
//!   crash_writer check <db> <journal>
//!       Reopen the store, assert `PRAGMA quick_check` passes, reconcile the
//!       journal against the DB (re-importing journal-only sales), and confirm
//!       the two are consistent. Exits non-zero on any inconsistency.
//!
//! Running `write` then `check` in a loop 50× is the automated kill-during-write
//! acceptance criterion; the CI job on the Windows runner does exactly that.

use std::process::exit;
use std::time::{SystemTime, UNIX_EPOCH};

use pos_store::journal::JournalEntry;
use pos_store::store::Store;
use serde_json::json;

fn now_ms() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)
}

fn write(db: &str, journal: &str, from: i64) -> ! {
    let store = Store::open(std::path::Path::new(db), std::path::Path::new(journal))
        .expect("open store");
    let mut receipt = from;
    loop {
        let sale_id = format!("sale-{receipt}-{}", now_ms());
        let entry = JournalEntry {
            sale_id: sale_id.clone(),
            receipt_no: receipt,
            printed: false,
            occurred_at: "2026-12-28T10:00:00.000Z".to_string(),
            payload: json!({ "saleId": sale_id, "receiptNo": receipt, "totalMinor": receipt * 100 }),
        };
        store.record_sale(&entry).expect("record sale durably");
        // Flush stdout so the harness can read progress before it kills us.
        println!("wrote {receipt}");
        receipt += 1;
    }
}

fn check(db: &str, journal: &str) {
    let store = Store::open(std::path::Path::new(db), std::path::Path::new(journal))
        .expect("reopen store after crash");

    // 1. quick_check must pass — a torn WAL write must not corrupt the DB.
    if !store.quick_check().expect("quick_check") {
        eprintln!("FAIL: quick_check did not return ok");
        exit(2);
    }

    // 2. Reconcile: every journal-only sale is re-imported, as the self-check does.
    let journal_ids = store.journal_sale_ids().expect("journal ids");
    let db_ids = store.db_sale_ids().expect("db ids");
    let mut reimported = 0;
    for id in journal_ids.difference(&db_ids) {
        if let Some(entry) = store.read_journal_entry(id).expect("read journal entry") {
            store.reimport_sale(&entry).expect("reimport");
            reimported += 1;
        }
    }

    // 3. After reconciliation the DB must contain every journaled sale.
    let db_after = store.db_sale_ids().expect("db ids after reconcile");
    for id in store.journal_sale_ids().expect("journal ids").iter() {
        if !db_after.contains(id) {
            eprintln!("FAIL: journaled sale {id} is missing from the DB after reconcile");
            exit(3);
        }
    }

    println!(
        "OK: quick_check passed; {} sales in DB; {reimported} re-imported from journal",
        db_after.len()
    );
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    match args.get(1).map(String::as_str) {
        Some("write") if args.len() == 5 => {
            let from: i64 = args[4].parse().expect("from_receipt must be an integer");
            write(&args[2], &args[3], from);
        }
        Some("check") if args.len() == 4 => check(&args[2], &args[3]),
        _ => {
            eprintln!(
                "usage:\n  crash_writer write <db> <journal> <from_receipt>\n  crash_writer check <db> <journal>"
            );
            exit(64);
        }
    }
}
