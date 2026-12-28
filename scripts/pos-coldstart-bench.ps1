<#
.SYNOPSIS
  Desktop POS cold-start benchmark (T21b, performance-budgets.md).

.DESCRIPTION
  Launches the built app through the WebDriver suite N times and collects the
  "cold start to ready" number the shell marks (`pos:shell-ready`). Reports the
  median and p95 and fails if the median exceeds the 2.5 s budget. On the
  reference PC with the 100k-product catalogue loaded, the recorded median is
  written into docs/architecture/performance-budgets.md by the release.

.NOTES
  Windows runner / reference PC. Needs the built app (POS_TAURI_APP_BINARY) and
  the WebDriver prerequisites (tauri-driver, WebView2). This is a thin wrapper
  over the cold-start assertion already in apps/pos/e2e-tauri/specs/shell.e2e.cjs.
#>
[CmdletBinding()]
param(
  [int]$Runs = 10,
  [int]$BudgetMs = 2500
)
$ErrorActionPreference = "Stop"
$samples = @()

for ($i = 0; $i -lt $Runs; $i++) {
  $log = pnpm dlx @wdio/cli wdio apps/pos/e2e-tauri/wdio.conf.cjs 2>&1 | Out-String
  $m = [regex]::Match($log, "cold start to ready:\s*(\d+)\s*ms")
  if (-not $m.Success) { throw "run $i produced no cold-start sample`n$log" }
  $samples += [int]$m.Groups[1].Value
}

$sorted = $samples | Sort-Object
$median = $sorted[[int]([math]::Floor($sorted.Count / 2))]
$p95 = $sorted[[int]([math]::Ceiling($sorted.Count * 0.95)) - 1]
Write-Host ("cold start — samples: {0}" -f ($samples -join ", "))
Write-Host ("cold start — median {0} ms, p95 {1} ms (budget {2} ms)" -f $median, $p95, $BudgetMs)

if ($median -gt $BudgetMs) {
  throw "COLD-START BUDGET FAILURE: median ${median} ms > ${BudgetMs} ms"
}
Write-Host "PASS: cold-start median within budget."
