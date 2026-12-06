import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { type ColumnDef, DataTable } from "./data-table.js";

interface Row {
  sku: string;
  name: string;
}
const columns: ColumnDef<Row, unknown>[] = [
  { accessorKey: "sku", header: "SKU" },
  { accessorKey: "name", header: "Name" },
];
const data: Row[] = [
  { sku: "A1", name: "Apple" },
  { sku: "B2", name: "Banana" },
  { sku: "C3", name: "Cherry" },
];

describe("DataTable", () => {
  it("shows the empty state when there are no rows", () => {
    render(<DataTable columns={columns} data={[]} virtualized={false} />);
    expect(screen.getByText("No rows to show.")).toBeInTheDocument();
  });

  it("shows the loading state", () => {
    render(<DataTable columns={columns} data={[]} isLoading virtualized={false} />);
    expect(screen.getByText("Loading…")).toBeInTheDocument();
  });

  it("renders header and rows", () => {
    render(<DataTable columns={columns} data={data} virtualized={false} />);
    expect(screen.getByRole("columnheader", { name: "SKU" })).toBeInTheDocument();
    expect(screen.getByText("Banana")).toBeInTheDocument();
  });

  it("activates a row with Enter via the keyboard", async () => {
    const onRowActivate = vi.fn();
    const user = userEvent.setup();
    render(
      <DataTable columns={columns} data={data} virtualized={false} onRowActivate={onRowActivate} />,
    );
    const grid = screen.getByRole("table").parentElement as HTMLElement;
    grid.focus();
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onRowActivate).toHaveBeenCalledWith(data[1]);
  });
});
