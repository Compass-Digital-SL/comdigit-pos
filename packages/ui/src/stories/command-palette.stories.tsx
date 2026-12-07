import type { Story } from "@ladle/react";
import { Button } from "../components/button.js";
import { CommandPalette } from "../components/command-palette.js";
import { HotkeyProvider, useRegisterCommand } from "../hotkeys/use-hotkeys.js";

function DemoCommands() {
  useRegisterCommand({
    id: "nav.dashboard",
    label: "Go to Dashboard",
    group: "Navigation",
    hotkey: "g d",
    run: () => alert("Dashboard"),
  });
  useRegisterCommand({
    id: "nav.catalog",
    label: "Go to Catalog",
    group: "Navigation",
    hotkey: "g c",
    run: () => alert("Catalog"),
  });
  useRegisterCommand({
    id: "action.new-sale",
    label: "New sale",
    group: "Actions",
    run: () => alert("New sale"),
  });
  return null;
}

export default { title: "Overlays / Command palette" };

export const PressCtrlK: Story = () => (
  <HotkeyProvider>
    <DemoCommands />
    <p className="mb-3 text-sm text-muted-foreground">
      Press <kbd>Ctrl</kbd>+<kbd>K</kbd> (or <kbd>⌘</kbd>+<kbd>K</kbd>), or the sequence{" "}
      <kbd>g</kbd> <kbd>d</kbd>.
    </p>
    <Button>Focus the page, then press Ctrl+K</Button>
    <CommandPalette />
  </HotkeyProvider>
);
