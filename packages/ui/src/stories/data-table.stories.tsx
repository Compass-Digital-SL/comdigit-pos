import type { Story } from "@ladle/react";
import { type ColumnDef, DataTable } from "../components/data-table.js";

interface Item {
  sku: string;
  name: string;
  price: string;
}

const columns: ColumnDef<Item, unknown>[] = [
  { accessorKey: "sku", header: "SKU" },
  { accessorKey: "name", header: "Name" },
  { accessorKey: "price", header: "Price" },
];

const rows: Item[] = Array.from({ length: 500 }, (_, i) => ({
  sku: `47900${String(i).padStart(5, "0")}`,
  name: `Product ${i + 1}`,
  price: `${(i + 1) * 10}.00`,
}));

export default { title: "Data / DataTable" };

export const Virtualised: Story = () => (
  <DataTable columns={columns} data={rows} onRowActivate={(r) => alert(r.name)} />
);

export const Empty: Story = () => <DataTable columns={columns} data={[]} virtualized={false} />;

export const Loading: Story = () => (
  <DataTable columns={columns} data={[]} isLoading virtualized={false} />
);
