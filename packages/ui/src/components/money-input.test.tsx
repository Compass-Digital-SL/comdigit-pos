import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { MoneyInput } from "./money-input.js";

function Harness({ initial = null }: { initial?: number | null }) {
  const [value, setValue] = useState<number | null>(initial);
  return (
    <div>
      <MoneyInput aria-label="price" value={value} onValueChange={setValue} />
      <output>{value === null ? "null" : value}</output>
    </div>
  );
}

describe("MoneyInput", () => {
  it("emits integer minor units as the user types", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.type(screen.getByLabelText("price"), "12.50");
    expect(screen.getByRole("status")).toHaveTextContent("1250");
  });

  it("shows the formatted major-unit value for an initial minor-unit value", () => {
    render(<Harness initial={999} />);
    expect(screen.getByLabelText("price")).toHaveValue("9.99");
  });

  it("re-formats the committed value on blur", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByLabelText("price");
    await user.type(input, "5.5");
    await user.tab();
    expect(input).toHaveValue("5.50");
  });

  it("emits null when cleared", async () => {
    const user = userEvent.setup();
    render(<Harness initial={100} />);
    const input = screen.getByLabelText("price");
    await user.clear(input);
    expect(screen.getByRole("status")).toHaveTextContent("null");
  });
});
