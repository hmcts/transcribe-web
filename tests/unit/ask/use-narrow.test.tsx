import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ASK_NARROW_QUERY, useNarrow } from "@/lib/ask/use-narrow";

afterEach(() => vi.unstubAllGlobals());

describe("useNarrow", () => {
  it("is wide where matchMedia does not exist", () => {
    vi.stubGlobal("matchMedia", undefined);
    expect(renderHook(() => useNarrow()).result.current).toBe(false);
  });

  it("follows the 1100 px query and re-renders when it is crossed", () => {
    let matches = false;
    const listeners = new Set<() => void>();
    const queries: string[] = [];
    vi.stubGlobal("matchMedia", (query: string) => {
      queries.push(query);
      return {
        get matches() {
          return matches;
        },
        addEventListener: (_: string, l: () => void) => listeners.add(l),
        removeEventListener: (_: string, l: () => void) => listeners.delete(l),
      };
    });
    const { result, unmount } = renderHook(() => useNarrow());
    expect(result.current).toBe(false);
    expect(queries.every((q) => q === ASK_NARROW_QUERY)).toBe(true);
    expect(ASK_NARROW_QUERY).toBe("(max-width: 1100px)");

    matches = true;
    act(() => {
      for (const l of listeners) l();
    });
    expect(result.current).toBe(true);

    unmount();
    expect(listeners.size).toBe(0);
  });
});
