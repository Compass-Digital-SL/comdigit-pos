import { describe, expect, it } from "vitest";
import type { JournalEntry } from "./driver.js";
import { MemoryStorageDriver } from "./memory-driver.js";
import { backupBeforeUpdate, findReceiptGaps, runStartupSelfCheck } from "./self-check.js";

function sale(saleId: string, receiptNo: number, printed = true): JournalEntry {
  return {
    saleId,
    receiptNo,
    printed,
    occurredAt: "2026-12-28T00:00:00.000Z",
    payload: { saleId },
  };
}

const NOW = () => Date.parse("2026-12-28T08:00:00.000Z");

describe("receipt gap scan", () => {
  it("finds missing numbers inside the range", () => {
    expect(findReceiptGaps([1, 2, 4, 7])).toEqual([3, 5, 6]);
  });
  it("returns nothing for a contiguous or tiny range", () => {
    expect(findReceiptGaps([5, 6, 7])).toEqual([]);
    expect(findReceiptGaps([9])).toEqual([]);
    expect(findReceiptGaps([])).toEqual([]);
  });
});

describe("startup self-check (healthy DB)", () => {
  it("re-imports journal-only sales and reports gaps + reprint prompts", async () => {
    const driver = new MemoryStorageDriver();
    driver.seedCommitted(sale("s1", 1));
    driver.seedCommitted(sale("s2", 3, /* printed */ false)); // reprint prompt + gap at 2
    driver.seedJournalOnly(sale("s3", 4)); // crash after journal, before DB

    const report = await runStartupSelfCheck(driver, NOW);

    expect(report.ok).toBe(true);
    expect(report.safeMode).toBe(false);
    expect(report.reimportedSaleIds).toEqual(["s3"]);
    // after re-import, s3 (receipt 4) is in the DB → gap is just 2
    expect(report.receiptGaps).toEqual([2]);
    expect(report.reprintPromptSaleIds).toEqual(["s2"]);
    expect(report.ranAt).toBe("2026-12-28T08:00:00.000Z");

    // s3 is now in the DB
    expect(await driver.dbSaleIds()).toContain("s3");
  });
});

describe("safe mode (corrupt DB)", () => {
  it("preserves the corrupt store and starts fresh so selling continues", async () => {
    const driver = new MemoryStorageDriver();
    driver.seedCommitted(sale("s1", 1));
    driver.corrupt = true;

    const report = await runStartupSelfCheck(driver, NOW);

    expect(report.ok).toBe(false);
    expect(report.safeMode).toBe(true);
    expect(report.quickCheckPassed).toBe(false);
    expect(report.preservedStore).toMatch(/^corrupt-/);
    // fresh store: old data gone, DB usable again
    expect(await driver.quickCheck()).toBe(true);
    expect((await driver.dbSaleIds()).size).toBe(0);
  });

  it("treats a quick_check that throws as corrupt", async () => {
    const driver = new MemoryStorageDriver();
    driver.quickCheck = async () => {
      throw new Error("cannot open database file");
    };
    const report = await runStartupSelfCheck(driver, NOW);
    expect(report.safeMode).toBe(true);
    expect(report.ok).toBe(false);
  });
});

describe("pre-update backup", () => {
  it("snapshots the store before an update", async () => {
    const driver = new MemoryStorageDriver();
    const name = await backupBeforeUpdate(driver, "0.4.1");
    expect(name).toContain("pre-update-0.4.1");
  });
});
