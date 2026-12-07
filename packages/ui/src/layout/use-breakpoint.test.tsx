import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useBreakpoint } from "./use-breakpoint.js";

function setMatch(predicate: (query: string) => boolean) {
  window.matchMedia = ((query: string) =>
    ({
      matches: predicate(query),
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList) as typeof window.matchMedia;
}

function Probe() {
  return <span>{useBreakpoint()}</span>;
}

describe("useBreakpoint", () => {
  afterEach(() => vi.restoreAllMocks());

  it("is phone when no min-width query matches", () => {
    setMatch(() => false);
    render(<Probe />);
    expect(screen.getByText("phone")).toBeInTheDocument();
  });

  it("is desktop when the desktop query matches", () => {
    setMatch((q) => q.includes("1024"));
    render(<Probe />);
    expect(screen.getByText("desktop")).toBeInTheDocument();
  });

  it("is tablet when only the tablet query matches", () => {
    setMatch((q) => q.includes("768"));
    render(<Probe />);
    expect(screen.getByText("tablet")).toBeInTheDocument();
  });
});
