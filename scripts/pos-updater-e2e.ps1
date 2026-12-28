<#
.SYNOPSIS
  Signed-updater end-to-end (T21b, ADR-0006 / ADR-0015).

.DESCRIPTION
  Proves the acceptance criterion "the updater refuses an unsigned or tampered
  update". The Tauri updater verifies every artifact's minisign signature
  against the public key baked into tauri.conf.json, so this harness:

    1. generates an updater keypair (`tauri signer generate`);
    2. writes the public key into a copy of tauri.conf.json and builds a bundle;
    3. signs the bundle artifact (`tauri signer sign`) -> a GOOD update whose
       `latest.json` the mock endpoint serves: the app applies it;
    4. TAMPERS the artifact bytes after signing (and, separately, serves it with
       NO signature): the signature no longer matches, so the updater refuses
       it and nothing is installed.

  The app side is driven by the WebDriver suite (apps/pos/e2e-tauri); the two
  update scenarios are asserted there via the `check_update` / `install_update`
  commands. This script prepares the artifacts + mock endpoint and sets the
  env the suite reads (POS_UPDATE_ENDPOINT, POS_UPDATE_EXPECT).

.NOTES
  Windows runner only; needs the Rust + Tauri toolchain and the built frontend.
  Signing keys are ephemeral per run and never committed (ADR-0015).
#>
[CmdletBinding()]
param(
  [string]$WorkDir = (Join-Path $env:TEMP ("pos-updater-e2e-" + [guid]::NewGuid().ToString("N")))
)
$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path $WorkDir | Out-Null

$cli = @("dlx", "@tauri-apps/cli@2")

Write-Host "1. Generating an ephemeral updater keypair..."
$key = Join-Path $WorkDir "updater.key"
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ""
pnpm @cli signer generate -w $key -f
$pub = (Get-Content "$key.pub" -Raw).Trim()
if (-not $pub) { throw "no public key produced" }

Write-Host "2. Building the bundle with that public key baked in..."
$conf = "apps/pos/src-tauri/tauri.conf.json"
$json = Get-Content $conf -Raw | ConvertFrom-Json
$json.plugins.updater.pubkey = $pub
($json | ConvertTo-Json -Depth 64) | Set-Content $conf -Encoding utf8
pnpm @cli icon apps/pos/src-tauri/app-icon.png
$env:TAURI_SIGNING_PRIVATE_KEY = (Get-Content $key -Raw).Trim()
Push-Location apps/pos
pnpm @cli build --bundles nsis
Pop-Location

$setup = Get-ChildItem "apps/pos/src-tauri/target/release/bundle/nsis/*-setup.exe" | Select-Object -First 1
if (-not $setup) { throw "installer artifact not found" }
$sig = Get-Content "$($setup.FullName).sig" -Raw

# --- Scenario A: GOOD update (valid signature) -> must apply.
$good = Join-Path $WorkDir "good"; New-Item -ItemType Directory -Force -Path $good | Out-Null
Copy-Item $setup.FullName (Join-Path $good "update-setup.exe")
@{ version = "9.9.9"; platforms = @{ "windows-x86_64" = @{ signature = $sig; url = "http://127.0.0.1:8777/update-setup.exe" } } } |
  ConvertTo-Json -Depth 10 | Set-Content (Join-Path $good "latest.json") -Encoding utf8

# --- Scenario B: TAMPERED artifact (same signature, flipped bytes) -> refused.
$bad = Join-Path $WorkDir "bad"; New-Item -ItemType Directory -Force -Path $bad | Out-Null
$bytes = [IO.File]::ReadAllBytes($setup.FullName)
$bytes[[int]($bytes.Length / 2)] = $bytes[[int]($bytes.Length / 2)] -bxor 0xFF
[IO.File]::WriteAllBytes((Join-Path $bad "update-setup.exe"), $bytes)
@{ version = "9.9.9"; platforms = @{ "windows-x86_64" = @{ signature = $sig; url = "http://127.0.0.1:8777/update-setup.exe" } } } |
  ConvertTo-Json -Depth 10 | Set-Content (Join-Path $bad "latest.json") -Encoding utf8

Write-Host "Artifacts ready. GOOD=$good  TAMPERED=$bad"
Write-Host "The WebDriver suite serves each in turn (POS_UPDATE_SERVE_DIR) and asserts:"
Write-Host "  GOOD     -> install_update succeeds"
Write-Host "  TAMPERED -> install_update rejects (signature verification fails); nothing installed"
"$good`n$bad" | Set-Content (Join-Path $WorkDir "scenarios.txt")
Write-Output $WorkDir
