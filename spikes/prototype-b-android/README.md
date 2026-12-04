# Prototype B — Android (Tauri 2 + camera scan + Bluetooth Classic SPP print)

> **DESCOPED FOR R1 — see [ADR-0013-A1](../../docs/adr/0013-A1-defer-native-mobile-app.md) (Accepted, 2026-12-04).**
> R1 has **no native mobile app**; mobile = the PWA in a browser (Prototype C).
> This prototype (native Android build + Bluetooth Classic SPP) is kept for the
> future release that re-adds the app, and is **not an R1 deliverable**. The notes
> below remain valid for that future work.


Validates the two Android-only risks for ADR-0012 and ADR-0013:
- the Tauri 2 Android build runs on a low-end phone (Android 9+, 3 GB);
- the camera barcode-scanner plugin decodes ≤ 300 ms;
- **Bluetooth Classic SPP** printing to a portable thermal printer (which web
  APIs cannot reach — the whole reason the Android app exists alongside the PWA).

## Why this needs real hardware
Everything here depends on a physical Android phone and a Bluetooth Classic
portable printer (e.g. Xprinter XP-P300 / Rongta RPP02). Neither was available
in this session, and no Android SDK/NDK/`adb` is installed on the dev machine.
So this prototype is **pending hardware** (allowed by the T01 task file), with a
follow-up in PROGRESS.md.

## Build steps (to run on a provisioned machine)
```
# prerequisites: Rust + Android targets, Android Studio SDK/NDK, a phone in USB debug
rustup target add aarch64-linux-android armv7-linux-androideabi
pnpm create tauri-app@latest spike-android --template react-ts   # then: pnpm tauri android init
pnpm tauri android dev            # deploy to the attached phone
```

## Checks (fill in during the hardware lab)
| Check | Target | Result |
|---|---|---|
| App builds + launches on Android 9, 3 GB | cold start ≤ 3.5 s | pending |
| Camera continuous scan (beep/vibrate, de-dupe 1.5 s, torch) | decode ≤ 300 ms | pending |
| Bluetooth Classic SPP print to portable printer | receipt prints | pending |

## Bluetooth Classic SPP bridge (design, to implement in the app)
Android's Bluetooth Classic is reached from the Tauri Rust/Kotlin side, not from
the webview. The bridge:
1. Kotlin: `BluetoothAdapter.getBondedDevices()` → pick by MAC from the device
   profile → `createRfcommSocketToServiceRecord(SPP_UUID)` where
   `SPP_UUID = 00001101-0000-1000-8000-00805F9B34FB`.
2. Write the ESC/POS bytes (from `packages/printing`) to the socket `OutputStream`.
3. Expose it to the webview as a Tauri command `bt_print(mac, bytes)`, the
   Android sibling of the desktop `raw_print` (see ../prototype-a-desktop).

`android.permission.BLUETOOTH_CONNECT` (runtime, Android 12+) is required and is
requested on first print.
