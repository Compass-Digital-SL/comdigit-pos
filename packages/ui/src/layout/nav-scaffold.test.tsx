import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NavScaffold } from "./nav-scaffold.js";

const items = [
  { id: "dash", label: "Dashboard" },
  { id: "cat", label: "Catalog" },
  { id: "rep", label: "Reports" },
];

describe("NavScaffold", () => {
  it("renders a labelled nav landmark with the items and marks the active one", () => {
    render(<NavScaffold items={items} activeId="cat" label="Primary navigation" />);
    expect(screen.getByRole("navigation", { name: "Primary navigation" })).toBeInTheDocument();
    const active = screen.getByRole("button", { name: "Catalog" });
    expect(active).toHaveAttribute("aria-current", "page");
    // Only the active item is a tab stop (roving tabindex).
    expect(active).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("button", { name: "Dashboard" })).toHaveAttribute("tabindex", "-1");
  });

  it("fires onSelect when an item is activated", async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(
      <NavScaffold
        items={[{ id: "dash", label: "Dashboard", onSelect }]}
        activeId="dash"
        label="Primary navigation"
      />,
    );
    await user.click(screen.getByRole("button", { name: "Dashboard" }));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});
