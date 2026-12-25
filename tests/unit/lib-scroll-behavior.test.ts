import { afterEach, describe, expect, it, vi } from "vitest";
import { scrollBehavior } from "@/lib/scroll-behavior";

function reducedMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduce && query === "(prefers-reduced-motion: reduce)",
    media: query,
  }));
}

describe("scrollBehavior", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is smooth by default", () => {
    reducedMotion(false);
    expect(scrollBehavior()).toBe("smooth");
  });

  it("is auto (an instant jump) when the reader asks for less motion", () => {
    reducedMotion(true);
    expect(scrollBehavior()).toBe("auto");
  });

  it("reads the setting each time, as it can change while the page is open", () => {
    reducedMotion(false);
    expect(scrollBehavior()).toBe("smooth");
    reducedMotion(true);
    expect(scrollBehavior()).toBe("auto");
  });

  it("is smooth where matchMedia is missing", () => {
    vi.stubGlobal("matchMedia", undefined);
    expect(scrollBehavior()).toBe("smooth");
  });
});
