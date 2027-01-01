import { buildShiftOpen, type ShiftOpenCommand, ShiftStore } from "./shift-store.js";

/** Test fixtures (T25). Not imported by runtime code. */

export const TEST_SHIFT_ID = "01900000-0000-7000-8000-0000000000aa";
export const TEST_TERMINAL_ID = "01900000-0000-7000-8000-0000000000bb";

export function openCommand(floatMinor = 100_000): ShiftOpenCommand {
  return buildShiftOpen({
    commandId: "01900000-0000-7000-8000-0000000000cc",
    shiftId: TEST_SHIFT_ID,
    terminalId: TEST_TERMINAL_ID,
    businessDate: "2026-12-31",
    floatMinor,
    currency: "LKR",
    openedBy: "cashier-1",
    at: "2026-12-31T02:30:00.000Z",
  });
}

/** A store with one open shift and a LKR 1,000.00 float. */
export const openShiftStore = (): ShiftStore => new ShiftStore([openCommand()]);
