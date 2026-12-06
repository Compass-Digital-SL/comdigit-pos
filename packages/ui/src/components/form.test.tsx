import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { Button } from "./button.js";
import { Form, FormControl, FormItem, FormLabel, FormMessage, useZodForm } from "./form.js";
import { Input } from "./input.js";

const schema = z.object({ name: z.string().min(1, "Name is required") });

function NameForm({ onValid }: { onValid: (values: { name: string }) => void }) {
  const form = useZodForm(schema, { defaultValues: { name: "" } });
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onValid)}>
        <FormItem name="name">
          <FormLabel>Name</FormLabel>
          <FormControl>
            <Input {...form.register("name")} />
          </FormControl>
          <FormMessage />
        </FormItem>
        <Button type="submit">Submit</Button>
      </form>
    </Form>
  );
}

describe("useZodForm + form primitives", () => {
  it("shows the Zod message and wires aria-invalid on an invalid submit", async () => {
    const onValid = vi.fn();
    const user = userEvent.setup();
    render(<NameForm onValid={onValid} />);
    await user.click(screen.getByRole("button", { name: "Submit" }));
    expect(await screen.findByText("Name is required")).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toHaveAttribute("aria-invalid", "true");
    expect(onValid).not.toHaveBeenCalled();
  });

  it("calls the handler with parsed values on a valid submit", async () => {
    const onValid = vi.fn();
    const user = userEvent.setup();
    render(<NameForm onValid={onValid} />);
    await user.type(screen.getByLabelText("Name"), "Jo");
    await user.click(screen.getByRole("button", { name: "Submit" }));
    expect(onValid).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Jo" }),
      expect.anything(),
    );
  });
});
