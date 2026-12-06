import { fireEvent, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { HotkeyProvider, useRegisterCommand } from "../hotkeys/use-hotkeys.js";
import { CommandPalette } from "./command-palette.js";

function RegisterNav({ run }: { run: () => void }) {
  useRegisterCommand({ id: "nav.dashboard", label: "Dashboard", group: "Navigation", run }, [run]);
  return null;
}

describe("CommandPalette", () => {
  it("opens on Ctrl+K and lists every registered command", () => {
    render(
      <HotkeyProvider>
        <RegisterNav run={() => {}} />
        <CommandPalette />
      </HotkeyProvider>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("Dashboard")).toBeInTheDocument();
  });

  it("runs a command when selected and closes", async () => {
    const run = vi.fn();
    const user = userEvent.setup();
    render(
      <HotkeyProvider>
        <RegisterNav run={run} />
        <CommandPalette />
      </HotkeyProvider>,
    );
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    await user.click(screen.getByText("Dashboard"));
    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
