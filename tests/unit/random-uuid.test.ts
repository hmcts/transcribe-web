import { afterEach, describe, expect, it, vi } from "vitest";
import { randomUuid } from "@/lib/random-uuid";

const VERSION_4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("randomUuid", () => {
  it("is the browser's own where it has one", () => {
    vi.stubGlobal("crypto", {
      randomUUID: () => "3f2a9c1b-7d4e-4b8a-9c2d-1e5f6a7b8c9d",
    });

    expect(randomUuid()).toBe("3f2a9c1b-7d4e-4b8a-9c2d-1e5f6a7b8c9d");
  });

  it.each([
    ["no crypto.randomUUID", {}],
    ["no crypto at all", undefined],
  ])("is a version 4 UUID, a new one each time, where the browser has %s", (_label, crypto) => {
    vi.stubGlobal("crypto", crypto);

    const made = Array.from({ length: 50 }, randomUuid);

    for (const id of made) expect(id).toMatch(VERSION_4);
    expect(new Set(made).size).toBe(made.length);
  });
});
