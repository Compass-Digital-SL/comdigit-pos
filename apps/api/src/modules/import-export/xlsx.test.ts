import type { Grid } from "@comdigit/core";
import { describe, expect, it } from "vitest";
import { readXlsx, writeXlsx } from "./xlsx.js";

/**
 * The dependency-free XLSX codec (T16). Round-trips the grid of string cells the
 * import/export framework works on, including the XML-significant characters and
 * values a formula-injection payload would start with (kept literal, since an
 * inline string is never evaluated as a formula).
 */
describe("xlsx codec", () => {
  it("round-trips a simple grid", () => {
    const grid: Grid = [
      ["SKU", "Name", "Price"],
      ["A1", "Widget", "10.50"],
      ["A2", "Gadget", "250.00"],
    ];
    expect(readXlsx(writeXlsx(grid))).toEqual(grid);
  });

  it("preserves XML-significant characters", () => {
    const grid: Grid = [["a&b", "x<y>z", 'he said "hi"', "'quoted"]];
    expect(readXlsx(writeXlsx(grid))).toEqual(grid);
  });

  it("keeps a leading formula character as literal text", () => {
    const grid: Grid = [["=SUM(A1)", "+1", "-2", "@x"]];
    // Inline strings are not formulas, so the exact text round-trips.
    expect(readXlsx(writeXlsx(grid))).toEqual(grid);
  });

  it("handles many rows", () => {
    const grid: Grid = [["col"]];
    for (let i = 0; i < 500; i++) grid.push([`v${i}`]);
    const back = readXlsx(writeXlsx(grid));
    expect(back.length).toBe(501);
    expect(back[500]).toEqual(["v499"]);
  });

  it("pads ragged rows to a rectangular grid", () => {
    const grid: Grid = [["a", "b", "c"], ["x"]];
    const back = readXlsx(writeXlsx(grid));
    expect(back[1]).toEqual(["x", "", ""]);
  });
});
