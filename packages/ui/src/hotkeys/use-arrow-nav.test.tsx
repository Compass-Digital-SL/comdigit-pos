import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useRovingList } from "./use-arrow-nav.js";

function List({ loop = true }: { loop?: boolean }) {
  const items = ["one", "two", "three"];
  const roving = useRovingList(items.length, { loop });
  return (
    <ul {...roving.containerProps} aria-label="list">
      {items.map((label, i) => {
        const props = roving.getItemProps(i);
        return (
          <li
            key={label}
            tabIndex={props.tabIndex}
            ref={props.ref as (el: HTMLLIElement | null) => void}
            data-active={props["data-active"]}
          >
            {label}
          </li>
        );
      })}
    </ul>
  );
}

describe("useRovingList", () => {
  it("gives exactly one item tabindex 0 and moves focus with arrows", () => {
    render(<List />);
    const list = screen.getByRole("list");
    const items = screen.getAllByRole("listitem");
    expect(items[0]).toHaveAttribute("tabindex", "0");
    expect(items[1]).toHaveAttribute("tabindex", "-1");

    fireEvent.keyDown(list, { key: "ArrowDown" });
    expect(items[1]).toHaveAttribute("tabindex", "0");
    expect(items[1]).toHaveFocus();

    fireEvent.keyDown(list, { key: "End" });
    expect(items[2]).toHaveAttribute("tabindex", "0");
  });

  it("wraps from the first item to the last when looping", () => {
    render(<List loop />);
    fireEvent.keyDown(screen.getByRole("list"), { key: "ArrowUp" });
    expect(screen.getAllByRole("listitem")[2]).toHaveAttribute("tabindex", "0");
  });

  it("clamps at the first item when not looping", () => {
    render(<List loop={false} />);
    fireEvent.keyDown(screen.getByRole("list"), { key: "ArrowUp" });
    expect(screen.getAllByRole("listitem")[0]).toHaveAttribute("tabindex", "0");
  });
});
