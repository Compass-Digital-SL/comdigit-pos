import { fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { HotkeyProvider, useRegisterCommand } from "./use-hotkeys.js";

function Command({ id, hotkey, run }: { id: string; hotkey: string; run: () => void }) {
  const runRef = useRef(run);
  runRef.current = run;
  useRegisterCommand({ id, label: id, hotkey, run: () => runRef.current() }, []);
  return null;
}

describe("useGlobalHotkeys", () => {
  it("fires a single-combo hotkey (mod+k)", () => {
    const run = vi.fn();
    render(
      <HotkeyProvider>
        <Command id="palette" hotkey="mod+k" run={run} />
      </HotkeyProvider>,
    );
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("fires a chord sequence (g d)", () => {
    const run = vi.fn();
    render(
      <HotkeyProvider>
        <Command id="go-dash" hotkey="g d" run={run} />
      </HotkeyProvider>,
    );
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "d" });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("does not fire a bare-key chord while typing in a field", () => {
    const run = vi.fn();
    render(
      <HotkeyProvider>
        <Command id="go-dash" hotkey="g d" run={run} />
        <input aria-label="search" />
      </HotkeyProvider>,
    );
    const input = screen.getByLabelText("search");
    fireEvent.keyDown(input, { key: "g" });
    fireEvent.keyDown(input, { key: "d" });
    expect(run).not.toHaveBeenCalled();
  });
});
