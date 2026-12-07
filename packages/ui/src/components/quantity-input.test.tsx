import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { QuantityInput } from "./quantity-input.js";

function Harness() {
  const [value, setValue] = useState<string | null>(null);
  return (
    <div>
      <QuantityInput aria-label="qty" value={value} onValueChange={setValue} />
      <output>{value === null ? "null" : value}</output>
    </div>
  );
}

describe("QuantityInput", () => {
  it("emits a normalised fixed-point string", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.type(screen.getByLabelText("qty"), "2.500");
    expect(screen.getByRole("status")).toHaveTextContent("2.5");
  });

  it("rejects more than three decimals (null)", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.type(screen.getByLabelText("qty"), "1.2345");
    expect(screen.getByRole("status")).toHaveTextContent("null");
  });
});
