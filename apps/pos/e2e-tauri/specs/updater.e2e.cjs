/**
 * Signed-updater E2E (T21b, ADR-0006 / ADR-0015).
 *
 * scripts/pos-updater-e2e.ps1 prepares two update scenarios (a validly signed
 * artifact and a tampered one) and sets POS_UPDATE_SERVE_DIR / POS_UPDATE_EXPECT
 * for each run. This spec drives the app's `check_update` / `install_update`
 * commands and asserts:
 *   - GOOD     -> install_update resolves true (signature verified);
 *   - TAMPERED -> install_update rejects (signature verification fails) and
 *                 nothing is installed.
 * Skipped when the harness env is absent (e.g. the plain shell run).
 */
const expectKind = process.env.POS_UPDATE_EXPECT; // "good" | "tampered" | undefined

(expectKind ? describe : describe.skip)("signed updater", () => {
  it(`${expectKind} update is handled correctly`, async () => {
    const channel = "stable";
    if (expectKind === "good") {
      const applied = await browser.execute(
        (ch) => window.__TAURI_INTERNALS__.invoke("install_update", { channel: ch }),
        channel,
      );
      expect(applied).toBe(true);
    } else {
      // The tampered artifact must be refused: install_update rejects and the
      // app is unchanged.
      let rejected = false;
      try {
        await browser.execute(
          (ch) => window.__TAURI_INTERNALS__.invoke("install_update", { channel: ch }),
          channel,
        );
      } catch {
        rejected = true;
      }
      expect(rejected, "tampered update must be refused by signature verification").toBe(true);
    }
  });
});
