import { t } from "@comdigit/i18n";
import { Command as CmdkCommand } from "cmdk";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useCommands, useRegisterCommand } from "../hotkeys/use-hotkeys.js";
import { cn } from "../lib/cn.js";
import { Dialog, DialogContent, DialogTitle } from "./dialog.js";

export interface CommandPaletteProps {
  /** Controlled open state; omit to let the palette manage its own. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Placeholder for the search input (defaults to the i18n string). */
  placeholder?: string;
  /** Empty-state message (defaults to the i18n string). */
  emptyMessage?: string;
}

/**
 * The `Ctrl+K` command palette. It lists every command in the shared hotkey
 * registry, so any navigable page registered as a command is reachable here —
 * the mechanism behind "`Ctrl+K` finds every navigable page" (T11). Opens on
 * `mod+k` (registered as a command itself) and on the controlled `open` prop.
 */
export function CommandPalette({
  open: controlledOpen,
  onOpenChange,
  placeholder,
  emptyMessage,
}: CommandPaletteProps): React.ReactNode {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : uncontrolledOpen;

  const setOpen = useCallback(
    (next: boolean) => {
      if (!isControlled) setUncontrolledOpen(next);
      onOpenChange?.(next);
    },
    [isControlled, onOpenChange],
  );

  const commands = useCommands();

  // The palette registers its own opener, so Ctrl+K is discoverable in the list.
  useRegisterCommand(
    {
      id: "command-palette.open",
      label: t("ui.command.label"),
      hotkey: "mod+k",
      keywords: ["command", "palette", "search"],
      run: () => setOpen(true),
    },
    [setOpen],
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  // Group commands by their `group`, preserving first-seen order.
  const groups = useMemo(() => {
    const byGroup = new Map<string, typeof commands>();
    for (const command of commands) {
      if (command.id === "command-palette.open") continue;
      const key = command.group ?? "";
      const list = byGroup.get(key) ?? [];
      list.push(command);
      byGroup.set(key, list);
    }
    return [...byGroup.entries()];
  }, [commands]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-xl gap-0 p-0" aria-label={t("ui.command.label")}>
        <DialogTitle className="sr-only">{t("ui.command.label")}</DialogTitle>
        <CmdkCommand label={t("ui.command.label")} className="flex flex-col">
          <CmdkCommand.Input
            placeholder={placeholder ?? t("ui.command.placeholder")}
            className={cn(
              "h-12 w-full border-b border-border bg-transparent px-4 text-sm outline-none",
              "placeholder:text-muted-foreground",
            )}
          />
          <CmdkCommand.List className="max-h-80 overflow-y-auto p-2">
            <CmdkCommand.Empty className="py-6 text-center text-sm text-muted-foreground">
              {emptyMessage ?? t("ui.command.empty")}
            </CmdkCommand.Empty>
            {groups.map(([group, items]) => (
              <CmdkCommand.Group
                key={group || "_"}
                heading={group || undefined}
                className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-muted-foreground"
              >
                {items.map((command) => (
                  <CmdkCommand.Item
                    key={command.id}
                    value={`${command.label} ${(command.keywords ?? []).join(" ")}`}
                    onSelect={() => {
                      setOpen(false);
                      command.run();
                    }}
                    className={cn(
                      "flex cursor-pointer items-center rounded-sm px-2 py-2 text-sm",
                      "data-[selected=true]:bg-muted data-[selected=true]:text-foreground",
                    )}
                  >
                    {command.label}
                  </CmdkCommand.Item>
                ))}
              </CmdkCommand.Group>
            ))}
          </CmdkCommand.List>
        </CmdkCommand>
      </DialogContent>
    </Dialog>
  );
}
