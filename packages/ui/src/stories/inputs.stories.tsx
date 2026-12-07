import type { Story } from "@ladle/react";
import { useState } from "react";
import { Input } from "../components/input.js";
import { Label } from "../components/label.js";
import { MoneyInput } from "../components/money-input.js";
import { QuantityInput } from "../components/quantity-input.js";

export default {
  title: "Primitives / Inputs",
};

export const Text: Story = () => (
  <div className="flex max-w-xs flex-col gap-1.5">
    <Label htmlFor="sku">SKU</Label>
    <Input id="sku" placeholder="e.g. 4790000000001" />
  </div>
);

export const Money: Story = () => {
  const [value, setValue] = useState<number | null>(1250);
  return (
    <div className="flex max-w-xs flex-col gap-2">
      <MoneyInput value={value} onValueChange={setValue} currency="LKR" />
      <p className="text-sm text-muted-foreground">Minor units: {value ?? "null"}</p>
    </div>
  );
};

export const Quantity: Story = () => {
  const [value, setValue] = useState<string | null>("2.5");
  return (
    <div className="flex max-w-xs flex-col gap-2">
      <QuantityInput value={value} onValueChange={setValue} />
      <p className="text-sm text-muted-foreground">numeric(14,3): {value ?? "null"}</p>
    </div>
  );
};
