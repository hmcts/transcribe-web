import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@/lib/access/types";
import {
  SCREEN_FLAGS,
  SCREEN_NAMES,
  SCREEN_PERMISSIONS,
  shippedScreensFrom,
  useShippedScreens,
} from "@/lib/help-screens";
import { ME } from "../access-helpers";

// content-4: Help's screen registry is derived from the screens' own flags.

// A judge who holds the Decision tab's permission (`hearing.own`, decision-21); `ME.judge` is the contract
// copy of the table, which predates it.
const OWNER: MeResponse = {
  ...ME.judge,
  permissions: [...ME.judge.permissions, "hearing.own"],
};
let persona: MeResponse = OWNER;
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => persona)
);

afterEach(() => {
  vi.unstubAllEnvs();
  persona = OWNER;
});

describe("shippedScreensFrom", () => {
  it("is all false when no flag is on", () => {
    const shipped = shippedScreensFrom(() => false);
    for (const name of SCREEN_NAMES) expect(shipped[name]).toBe(false);
  });

  it("needs every flag of a row", () => {
    const rules = {
      ...SCREEN_FLAGS,
      decision: ["hearing_workspace", "decision_tab"],
      details: ["hearing_workspace"],
    };
    const on = new Set(["hearing_workspace"]);
    const shipped = shippedScreensFrom((n) => on.has(n), rules);
    expect(shipped.details).toBe(true);
    expect(shipped.decision).toBe(false);
    on.add("decision_tab");
    expect(shippedScreensFrom((n) => on.has(n), rules).decision).toBe(true);
  });

  it("ships every screen Help has wording for with every flag on, so not Ask", () => {
    const shipped = shippedScreensFrom(() => true);
    expect(shipped).toEqual({
      hearings: true,
      details: true,
      notes: true,
      transcript: true,
      decision: true,
      ask: false,
    });
  });

  it("maps the workspace screens to the workspace flags", () => {
    expect(SCREEN_FLAGS.details).toEqual(["hearing_workspace"]);
    expect(SCREEN_FLAGS.notes).toEqual(["hearing_workspace"]);
    expect(SCREEN_FLAGS.transcript).toEqual(["hearing_workspace"]);
    expect(SCREEN_FLAGS.decision).toEqual([
      "hearing_workspace",
      "decision_tab",
    ]);
    expect(SCREEN_FLAGS.ask).toBeNull();
  });

  it("ships the workspace screens with hearing_workspace alone; Decision also needs decision_tab", () => {
    const on = new Set(["hearing_workspace"]);
    const shipped = shippedScreensFrom((n) => on.has(n));
    expect(shipped.details).toBe(true);
    expect(shipped.notes).toBe(true);
    expect(shipped.transcript).toBe(true);
    expect(shipped.decision).toBe(false);
    expect(shipped.hearings).toBe(false);
    on.add("decision_tab");
    expect(shippedScreensFrom((n) => on.has(n)).decision).toBe(true);
  });

  it("also needs hearing.own for Decision, and for nothing else (decision-21)", () => {
    expect(SCREEN_PERMISSIONS).toEqual({ decision: "hearing.own" });
    const without = shippedScreensFrom(
      () => true,
      SCREEN_FLAGS,
      (permission) => permission !== "hearing.own"
    );
    expect(without.decision).toBe(false);
    expect(without.details).toBe(true);
    expect(without.hearings).toBe(true);
    const withIt = shippedScreensFrom(
      () => true,
      SCREEN_FLAGS,
      () => true
    );
    expect(withIt.decision).toBe(true);
  });

  it("covers every screen name", () => {
    expect(Object.keys(SCREEN_FLAGS).sort()).toEqual([...SCREEN_NAMES].sort());
  });
});

describe("useShippedScreens", () => {
  it("is all false by default (no flag set)", () => {
    const { result } = renderHook(() => useShippedScreens());
    expect(Object.values(result.current)).toEqual(
      SCREEN_NAMES.map(() => false)
    );
  });

  it("follows the hearings list flag", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    const { result } = renderHook(() => useShippedScreens());
    expect(result.current.hearings).toBe(true);
    expect(result.current.ask).toBe(false);
  });

  it("follows the hearing workspace and decision tab flags", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    const first = renderHook(() => useShippedScreens());
    expect(first.result.current.details).toBe(true);
    expect(first.result.current.notes).toBe(true);
    expect(first.result.current.transcript).toBe(true);
    expect(first.result.current.decision).toBe(false);
    first.unmount();
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    vi.stubEnv("NEXT_PUBLIC_DECISION_TAB", "true");
    const second = renderHook(() => useShippedScreens());
    expect(second.result.current.decision).toBe(true);
    expect(second.result.current.ask).toBe(false);
  });

  it("leaves Decision out for a user without hearing.own, flags on", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    vi.stubEnv("NEXT_PUBLIC_DECISION_TAB", "true");
    persona = ME.judge;
    const { result } = renderHook(() => useShippedScreens());
    expect(result.current.decision).toBe(false);
    expect(result.current.details).toBe(true);
  });
});
