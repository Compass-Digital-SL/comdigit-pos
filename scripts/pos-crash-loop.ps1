<#
.SYNOPSIS
  POS crash-loop durability harness (T21b, ADR-0006 / sync-protocol §7).

.DESCRIPTION
  Proves the "kill the process during a write N times" acceptance criterion on a
  real Windows filesystem. Each iteration:
    1. starts the native writer (crash_writer), which records sales durably
       (journal fsync, then WAL + synchronous=FULL DB commit);
    2. kills it with -Force after a short random delay (a simulated power cut);
    3. reopens the store and asserts PRAGMA quick_check passes and the journal
       reconciles against the DB (journal-only sales re-imported).
  Any inconsistency fails the run (non-zero exit), failing the CI job.

.NOTES
  Run from the repo root. Builds the crash_writer bin in release mode. The CI
  job on the Windows runner invokes this with -Iterations 50.
#>
[CmdletBinding()]
param(
  [int]$Iterations = 50,
  [string]$WorkDir = (Join-Path $env:TEMP ("pos-crashloop-" + [guid]::NewGuid().ToString("N")))
)

$ErrorActionPreference = "Stop"
$manifest = "apps/pos/src-tauri/Cargo.toml"

Write-Host "Building crash_writer (release)..."
# crash_writer is a bin of the `pos-store` workspace member, not of the root
# (`comdigit-pos`) package. `--bin` alone searches only the default-run package,
# so the member must be selected explicitly with `-p pos-store`.
cargo build --release -p pos-store --bin crash_writer --manifest-path $manifest
if ($LASTEXITCODE -ne 0) { throw "cargo build failed" }

$bin = "apps/pos/src-tauri/target/release/crash_writer.exe"
if (-not (Test-Path $bin)) { throw "crash_writer binary not found at $bin" }

New-Item -ItemType Directory -Force -Path $WorkDir | Out-Null
$db = Join-Path $WorkDir "pos.sqlite"
$journal = Join-Path $WorkDir "journal"
Write-Host "Crash-loop: $Iterations iterations in $WorkDir"

for ($i = 0; $i -lt $Iterations; $i++) {
  # A distinct receipt-number range per iteration keeps the unique index clean
  # across repeated crashes.
  $from = 1 + ($i * 1000000)
  $proc = Start-Process -FilePath $bin `
    -ArgumentList @("write", $db, $journal, "$from") `
    -PassThru -WindowStyle Hidden

  # Let a handful of durable writes land, then pull the plug mid-write.
  Start-Sleep -Milliseconds (Get-Random -Minimum 40 -Maximum 350)
  try { Stop-Process -Id $proc.Id -Force -ErrorAction Stop } catch {}
  $proc.WaitForExit()

  & $bin check $db $journal
  if ($LASTEXITCODE -ne 0) {
    throw "DURABILITY FAILURE on iteration $i (exit $LASTEXITCODE): store inconsistent after crash"
  }
  if ($i % 10 -eq 0) { Write-Host "  iteration $i ok" }
}

Write-Host "PASS: $Iterations crash iterations; store intact and consistent every time."
& $bin check $db $journal
exit $LASTEXITCODE
