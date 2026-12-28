/**
 * Tauri WebDriver config (T21b). Runs the built COMDIGIT POS desktop shell
 * through `tauri-driver` (which proxies to Edge WebDriver via WebView2) on the
 * Windows runner. Not part of the pnpm workspace: the native CI job installs
 * WebdriverIO with `pnpm dlx` and `cargo install tauri-driver`, so the Linux PR
 * suite is untouched (ADR-0015).
 *
 * The app binary is built by `tauri build` before this runs; its path comes
 * from POS_TAURI_APP_BINARY (the workflow sets it to the release exe).
 */
const { spawn } = require("node:child_process");

const APP = process.env.POS_TAURI_APP_BINARY;
let tauriDriver;

exports.config = {
  runner: "local",
  specs: ["./specs/**/*.e2e.cjs"],
  maxInstances: 1,
  capabilities: [
    {
      "tauri:options": { application: APP },
      "wdio:maxInstances": 1,
    },
  ],
  hostname: "127.0.0.1",
  port: 4444,
  logLevel: "warn",
  framework: "mocha",
  reporters: ["spec"],
  mochaOpts: { ui: "bdd", timeout: 60000 },

  // Launch tauri-driver before the session and tear it down after.
  onPrepare: () => {
    tauriDriver = spawn("tauri-driver", [], { stdio: [null, process.stdout, process.stderr] });
  },
  onComplete: () => {
    if (tauriDriver) tauriDriver.kill();
  },
};
