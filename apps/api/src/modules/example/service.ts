import type { TenantTx } from "../../db.js";
import { NotFoundError } from "../../errors.js";
import { enqueueOutbox } from "../../outbox.js";
import type { CreateExampleItem, ExampleItem } from "./schemas.js";

/**
 * The example module's service — the *only* public surface other modules may
 * call (ADR-0002: modules talk through exported service interfaces, never each
 * other's tables). Every function takes the request's {@link TenantTx}, so all
 * queries run under RLS; there is no un-scoped query path.
 */

export const EXAMPLE_ITEM_CREATED = "example.item.created";

type Row = {
  id: string;
  name: string;
  sku: string | null;
  price: string | null;
  currency: string;
  on_hand: string | null;
  note: string | null;
};

function toDto(row: Row): ExampleItem {
  return {
    id: row.id,
    name: row.name,
    sku: row.sku,
    // bigint columns come back as strings from postgres.js; minor units fit a
    // JS safe integer for the example scale.
    price: row.price === null ? null : Number(row.price),
    currency: row.currency,
    onHand: row.on_hand,
    note: row.note,
  };
}

export async function listItems(tx: TenantTx): Promise<ExampleItem[]> {
  const rows = (await tx`
    select id, name, sku, price, currency, on_hand, note
    from example_items
    order by created_at desc
    limit 100
  `) as unknown as Row[];
  return rows.map(toDto);
}

export async function getItem(tx: TenantTx, id: string): Promise<ExampleItem> {
  const rows = (await tx`
    select id, name, sku, price, currency, on_hand, note
    from example_items
    where id = ${id}
  `) as unknown as Row[];
  const row = rows[0];
  if (!row) throw new NotFoundError(`example_item ${id} not found`);
  return toDto(row);
}

export async function createItem(tx: TenantTx, input: CreateExampleItem): Promise<ExampleItem> {
  const rows = (await tx`
    insert into example_items (tenant_id, name, sku, price, note)
    values (
      nullif(current_setting('app.tenant_id', true), '')::uuid,
      ${input.name}, ${input.sku ?? null}, ${input.price ?? null}, ${input.note ?? null}
    )
    returning id, name, sku, price, currency, on_hand, note
  `) as unknown as Row[];
  const item = toDto(rows[0] as Row);

  // State change + outbox row commit together (overview.md step 5).
  await enqueueOutbox(tx, EXAMPLE_ITEM_CREATED, { id: item.id, name: item.name });

  return item;
}
