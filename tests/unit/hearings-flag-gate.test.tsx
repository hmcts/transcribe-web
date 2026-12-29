import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-548a, D18: /hearings is behind redesign_hearings.

let flags = new Set<string>();
let flagsRead = true;
let flagsFailed = false;
const reloadFlags = vi.fn(async () => undefined);
vi.mock("@/providers/runtime-flags", () => ({
  useRedesignFlag: (name: string) => flags.has(name),
  useRuntimeFlags: () => ({
    redesignManageLoaded: flagsRead,
    redesignManageSettled: flagsRead || flagsFailed,
    reload: reloadFlags,
  }),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import { HearingsFlagGate } from "@/components/hearings/hearings-flag-gate";

beforeEach(() => {
  flags = new Set();
  flagsRead = true;
  flagsFailed = false;
  reloadFlags.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("HearingsFlagGate", () => {
  it("shows the page with redesign_hearings on", () => {
    flags = new Set(["redesign_hearings"]);
    render(
      <HearingsFlagGate>
        <p>the list</p>
      </HearingsFlagGate>
    );
    expect(screen.getByText("the list")).toBeTruthy();
  });

  it("is the not-found page with the flag off: not 'not available in your role'", () => {
    expect(() =>
      render(
        <HearingsFlagGate>
          <p>the list</p>
        </HearingsFlagGate>
      )
    ).toThrow("NEXT_NOT_FOUND");
  });

  it("waits, and does not flash not-found, until the flags have been read", () => {
    flagsRead = false;
    render(
      <HearingsFlagGate>
        <p>the list</p>
      </HearingsFlagGate>
    );
    expect(screen.getByRole("status").textContent).toBe("Loading");
    expect(screen.queryByText("the list")).toBeNull();
  });

  it("says it could not load when the flags cannot be read, and Try again reads them", () => {
    flagsRead = false;
    flagsFailed = true;
    render(
      <HearingsFlagGate>
        <p>the list</p>
      </HearingsFlagGate>
    );
    expect(screen.queryByText("the list")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("couldn’t load");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reloadFlags).toHaveBeenCalledTimes(1);
  });

  it("is not other flags that are on", () => {
    flags = new Set(["redesign_today", "redesign_new_hearing"]);
    expect(() =>
      render(
        <HearingsFlagGate>
          <p>the list</p>
        </HearingsFlagGate>
      )
    ).toThrow("NEXT_NOT_FOUND");
  });
});
