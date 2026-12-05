import { defineSeeder } from "./index.js";

/** A trivial seeder proving the framework against the sample table. */
export const exampleItemsSeeder = defineSeeder({
  name: "example-items",
  async run({ sql, tenantId }) {
    await sql`
      INSERT INTO example_items (tenant_id, name, sku, price, on_hand)
      VALUES
        (${tenantId}, 'Sample widget', 'SKU-0001', ${1500}, ${10.5}),
        (${tenantId}, 'Sample gadget', 'SKU-0002', ${29900}, ${3})
    `;
  },
});
