import { text } from "drizzle-orm/pg-core";
import { currency, money, quantity, tenantTable } from "./_helpers.js";

/**
 * A sample tenant table that exercises every helper (money, currency, quantity,
 * the standard columns, FORCE RLS, the row_version trigger). It is the fixture
 * the generated isolation suite runs against; business tables arrive in their
 * own tasks (catalog → T13, inventory → T17, …).
 */
export const exampleItems = tenantTable("example_items", {
  name: text("name").notNull(),
  sku: text("sku"),
  price: money("price"),
  currency: currency(),
  onHand: quantity("on_hand"),
  note: text("note"),
});
