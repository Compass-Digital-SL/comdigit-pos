import { type KeyboardEvent, useCallback, useRef, useState } from "react";

export type Orientation = "vertical" | "horizontal";

export interface RovingListOptions {
  orientation?: Orientation;
  /** Wrap from the last item back to the first (and vice versa). Default true. */
  loop?: boolean;
  initialIndex?: number;
}

export interface RovingItemProps {
  tabIndex: number;
  ref: (el: HTMLElement | null) => void;
  "data-active": boolean;
}

export interface RovingList {
  activeIndex: number;
  setActiveIndex: (index: number) => void;
  containerProps: { onKeyDown: (event: KeyboardEvent) => void };
  getItemProps: (index: number) => RovingItemProps;
}

/**
 * Roving-tabindex keyboard navigation for a list: arrow keys move the active
 * item (and DOM focus), Home/End jump to the ends. One Tab stop for the whole
 * list — the backbone of keyboard-only list interaction (CLAUDE.md §3).
 */
export function useRovingList(count: number, options: RovingListOptions = {}): RovingList {
  const { orientation = "vertical", loop = true, initialIndex = 0 } = options;
  const [activeIndex, setActive] = useState(initialIndex);
  const items = useRef<(HTMLElement | null)[]>([]);

  const focus = useCallback((index: number) => {
    setActive(index);
    items.current[index]?.focus();
  }, []);

  const setActiveIndex = useCallback(
    (index: number) => {
      if (index >= 0 && index < count) focus(index);
    },
    [count, focus],
  );

  const move = useCallback(
    (delta: number) => {
      if (count === 0) return;
      let next = activeIndex + delta;
      if (next < 0) next = loop ? count - 1 : 0;
      else if (next >= count) next = loop ? 0 : count - 1;
      focus(next);
    },
    [activeIndex, count, loop, focus],
  );

  const prevKey = orientation === "vertical" ? "ArrowUp" : "ArrowLeft";
  const nextKey = orientation === "vertical" ? "ArrowDown" : "ArrowRight";

  const onKeyDown = useCallback(
    (event: KeyboardEvent) => {
      switch (event.key) {
        case nextKey:
          event.preventDefault();
          move(1);
          break;
        case prevKey:
          event.preventDefault();
          move(-1);
          break;
        case "Home":
          event.preventDefault();
          focus(0);
          break;
        case "End":
          event.preventDefault();
          if (count > 0) focus(count - 1);
          break;
        default:
          break;
      }
    },
    [move, focus, count, nextKey, prevKey],
  );

  const getItemProps = useCallback(
    (index: number): RovingItemProps => ({
      tabIndex: index === activeIndex ? 0 : -1,
      ref: (el: HTMLElement | null) => {
        items.current[index] = el;
      },
      "data-active": index === activeIndex,
    }),
    [activeIndex],
  );

  return { activeIndex, setActiveIndex, containerProps: { onKeyDown }, getItemProps };
}
