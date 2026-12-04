import { z } from "zod";

/**
 * Wire contracts for the example module. In a real module these Zod schemas
 * live in `packages/contracts` so the POS and SDK share them; the example keeps
 * them local to stay self-contained. Money is integer minor units (ADR-0008);
 * `onHand` is a decimal quantity carried as a string to preserve precision.
 */

export const ExampleItem = z.object({
  id: z.string().uuid(),
  name: z.string(),
  sku: z.string().nullable(),
  price: z.number().int().nullable(),
  currency: z.string().length(3),
  onHand: z.string().nullable(),
  note: z.string().nullable(),
});
export type ExampleItem = z.infer<typeof ExampleItem>;

export const CreateExampleItem = z.object({
  name: z.string().min(1).max(200),
  sku: z.string().max(100).optional(),
  price: z.number().int().nonnegative().optional(),
  note: z.string().max(1000).optional(),
});
export type CreateExampleItem = z.infer<typeof CreateExampleItem>;

export const ListExampleItemsResponse = z.object({
  items: z.array(ExampleItem),
});

export const CreateExampleItemResponse = z.object({
  item: ExampleItem,
  /** Confirms the outbox event enqueued in the same transaction. */
  event: z.object({ topic: z.string() }),
});

export const ExampleItemParams = z.object({
  id: z.string().uuid(),
});

export const GetExampleItemResponse = z.object({
  item: ExampleItem,
});
