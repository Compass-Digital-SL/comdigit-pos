//! T01 Prototype A — native desktop pieces.
//!
//! Two subcommands:
//!   spike bench [n_products] [n_barcodes] [n_scans]
//!       native rusqlite (WAL, synchronous=FULL) load + in-memory index + scan replay.
//!   spike print "<PRINTER NAME>" <file>
//!       RAW bytes to a Windows printer via the spooler (ESC/POS passthrough).
//!
//! The two functions here map 1:1 onto Tauri commands in the real POS:
//!   `catalog_lookup(code)`  <- the in-memory index built from SQLite
//!   `raw_print(printer, bytes)` <- the spooler call below
//!
//! Build:  cargo run --release -- bench
//!         cargo run --release -- print "XP-80" receipt.bin

use std::collections::HashMap;
use std::time::Instant;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    match args.get(1).map(String::as_str) {
        Some("bench") => bench(&args[2..]),
        Some("print") => print_cmd(&args[2..]),
        _ => {
            eprintln!("usage: spike <bench|print> ...");
            std::process::exit(2);
        }
    }
}

fn bench(rest: &[String]) {
    let n_products: i64 = rest.first().and_then(|s| s.parse().ok()).unwrap_or(100_000);
    let n_barcodes: i64 = rest.get(1).and_then(|s| s.parse().ok()).unwrap_or(300_000);
    let n_scans: usize = rest.get(2).and_then(|s| s.parse().ok()).unwrap_or(100_000);

    let dir = std::env::temp_dir().join(format!("comdigit-rust-bench-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let db_path = dir.join("bench.db");
    let conn = rusqlite::Connection::open(&db_path).unwrap();
    // Durability + perf pragmas per ADR-0006.
    conn.pragma_update(None, "journal_mode", "WAL").unwrap();
    conn.pragma_update(None, "synchronous", "FULL").unwrap();
    conn.execute_batch(
        "CREATE TABLE products(id INTEGER PRIMARY KEY, sku TEXT, name TEXT, price_minor INTEGER, tax_code TEXT);
         CREATE TABLE barcodes(code TEXT PRIMARY KEY, product_id INTEGER);",
    )
    .unwrap();

    let t0 = Instant::now();
    let tx = conn.unchecked_transaction().unwrap();
    {
        let mut ip = tx
            .prepare("INSERT INTO products VALUES(?,?,?,?,?)")
            .unwrap();
        for i in 1..=n_products {
            ip.execute(rusqlite::params![
                i,
                format!("SKU{:07}", i),
                format!("Product {}", i),
                50 + (i * 37) % 500_000,
                ["STD", "ZERO", "EXEMPT"][(i % 3) as usize]
            ])
            .unwrap();
        }
        let mut ib = tx.prepare("INSERT INTO barcodes VALUES(?,?)").unwrap();
        for j in 0..n_barcodes {
            let code = (4_600_000_000_000i64 + j).to_string();
            ib.execute(rusqlite::params![code, (j % n_products) + 1])
                .unwrap();
        }
    }
    tx.commit().unwrap();
    let insert_ms = t0.elapsed().as_secs_f64() * 1000.0;

    // Build the in-memory index (barcode -> price_minor), as the POS does on startup.
    let t1 = Instant::now();
    let mut index: HashMap<String, i64> = HashMap::with_capacity(n_barcodes as usize);
    {
        let mut q = conn
            .prepare("SELECT b.code, p.price_minor FROM barcodes b JOIN products p ON p.id=b.product_id")
            .unwrap();
        let rows = q
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))
            .unwrap();
        for row in rows {
            let (c, pm) = row.unwrap();
            index.insert(c, pm);
        }
    }
    let index_ms = t1.elapsed().as_secs_f64() * 1000.0;

    // Replay random scans against the index.
    let codes: Vec<String> = (0..n_scans)
        .map(|s| (4_600_000_000_000i64 + (s as i64 * 2_654_435_761) % n_barcodes).to_string())
        .collect();
    let mut timings: Vec<u128> = Vec::with_capacity(n_scans);
    let mut checksum: i64 = 0;
    for c in &codes {
        let t = Instant::now();
        if let Some(pm) = index.get(c) {
            checksum = checksum.wrapping_add(*pm);
        }
        timings.push(t.elapsed().as_nanos());
    }
    timings.sort_unstable();
    let p = |pc: usize| timings[(timings.len() * pc / 100).min(timings.len() - 1)] as f64 / 1e6;

    let qc: String = conn
        .query_row("PRAGMA quick_check", [], |r| r.get(0))
        .unwrap();
    drop(conn);
    let _ = std::fs::remove_dir_all(&dir);

    println!("{{");
    println!("  \"engine\": \"rusqlite(bundled)\",");
    println!("  \"products\": {n_products}, \"barcodes\": {n_barcodes}, \"scans\": {n_scans},");
    println!("  \"insert_ms\": {insert_ms:.1}, \"index_build_ms\": {index_ms:.1},");
    println!(
        "  \"lookup_p50_ms\": {:.4}, \"lookup_p95_ms\": {:.4}, \"lookup_p99_ms\": {:.4},",
        p(50),
        p(95),
        p(99)
    );
    println!("  \"quick_check\": \"{qc}\", \"checksum\": {checksum}");
    println!("}}");
    eprintln!(
        "[rust-bench] in-memory lookup p95={:.4}ms  budget<=50ms: {}",
        p(95),
        if p(95) <= 50.0 { "PASS" } else { "FAIL" }
    );
}

#[cfg(windows)]
fn print_cmd(rest: &[String]) {
    let printer = rest.first().expect("usage: spike print <printer> <file>");
    let file = rest.get(1).expect("usage: spike print <printer> <file>");
    let bytes = std::fs::read(file).expect("read payload");
    match raw_print(printer, &bytes) {
        Ok(n) => println!("sent {n} bytes to \"{printer}\""),
        Err(e) => {
            eprintln!("print failed: {e}");
            std::process::exit(1);
        }
    }
}

/// RAW passthrough to a Windows printer via the spooler (ADR-0012).
/// Mirrors the Tauri `raw_print` command. ESC/POS bytes go straight to the
/// device with no driver rendering.
#[cfg(windows)]
fn raw_print(printer: &str, data: &[u8]) -> Result<usize, String> {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::Graphics::Printing::{
        ClosePrinter, EndDocPrinter, EndPagePrinter, OpenPrinterW, StartDocPrinterW,
        StartPagePrinter, WritePrinter, DOC_INFO_1W,
    };

    let mut name: Vec<u16> = printer.encode_utf16().chain(std::iter::once(0)).collect();
    let mut doc: Vec<u16> = "COMDIGIT RAW\0".encode_utf16().collect();
    let mut datatype: Vec<u16> = "RAW\0".encode_utf16().collect();

    unsafe {
        let mut h: HANDLE = HANDLE::default();
        OpenPrinterW(PCWSTR(name.as_mut_ptr()), &mut h, None).map_err(|e| e.to_string())?;
        let info = DOC_INFO_1W {
            pDocName: windows::core::PWSTR(doc.as_mut_ptr()),
            pOutputFile: windows::core::PWSTR::null(),
            pDatatype: windows::core::PWSTR(datatype.as_mut_ptr()),
        };
        let job = StartDocPrinterW(h, 1, &info);
        if job == 0 {
            let _ = ClosePrinter(h);
            return Err("StartDocPrinter failed".into());
        }
        StartPagePrinter(h).ok().map_err(|e| e.to_string())?;
        let mut written: u32 = 0;
        WritePrinter(h, data.as_ptr() as *const _, data.len() as u32, &mut written)
            .ok()
            .map_err(|e| e.to_string())?;
        let _ = EndPagePrinter(h);
        let _ = EndDocPrinter(h);
        let _ = ClosePrinter(h);
        Ok(written as usize)
    }
}

#[cfg(not(windows))]
fn print_cmd(_rest: &[String]) {
    eprintln!("raw_print is Windows-only (spooler); run on the reference PC.");
    std::process::exit(2);
}
