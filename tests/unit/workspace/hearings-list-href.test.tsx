import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  hearingsListHrefFor,
  uploadAgainHrefFor,
  useHearingsListHref,
  useUploadAgainHref,
} from "@/hooks/use-hearings-list-href";

// DIAAT-547 (gate B11): where the workspace's "Hearings" links and "Upload again" go, for each
// combination of `redesign_hearings`, `redesign_add_recording` and the kind of workspace.

const h = vi.hoisted(() => ({ flags: {} as Record<string, boolean> }));
vi.mock("@/providers/runtime-flags", () => ({
  useRedesignFlag: (name: string) => h.flags[name] === true,
}));

beforeEach(() => {
  h.flags = {};
});

describe("hearingsListHrefFor", () => {
  it.each([
    { on: true, subject: "recording", href: "/hearings" },
    { on: true, subject: "hearing", href: "/hearings" },
    { on: true, subject: "current", href: "/hearings" },
    { on: false, subject: "recording", href: "/recording" },
    { on: false, subject: "hearing", href: "/recording" },
    // A dictation-only judge has no recording.own: /recording is a dead end for them.
    { on: false, subject: "current", href: "/decisions" },
  ] as const)("redesign_hearings $on, subject $subject: $href", ({
    on,
    subject,
    href,
  }) => {
    expect(hearingsListHrefFor(on, subject)).toBe(href);
  });
});

describe("useHearingsListHref", () => {
  it("follows redesign_hearings", () => {
    expect(
      renderHook(() => useHearingsListHref("current")).result.current
    ).toBe("/decisions");
    h.flags = { redesign_hearings: true };
    expect(
      renderHook(() => useHearingsListHref("current")).result.current
    ).toBe("/hearings");
    expect(
      renderHook(() => useHearingsListHref("recording")).result.current
    ).toBe("/hearings");
  });

  it("ignores redesign_add_recording", () => {
    h.flags = { redesign_add_recording: true };
    expect(
      renderHook(() => useHearingsListHref("recording")).result.current
    ).toBe("/recording");
  });
});

describe("uploadAgainHrefFor and useUploadAgainHref", () => {
  it("is Add a recording with redesign_add_recording on, else the old upload page", () => {
    expect(uploadAgainHrefFor(true)).toBe("/hearings/add-recording");
    expect(uploadAgainHrefFor(false)).toBe("/recording");
    expect(renderHook(() => useUploadAgainHref()).result.current).toBe(
      "/recording"
    );
    h.flags = { redesign_add_recording: true };
    expect(renderHook(() => useUploadAgainHref()).result.current).toBe(
      "/hearings/add-recording"
    );
  });

  it("ignores redesign_hearings", () => {
    h.flags = { redesign_hearings: true };
    expect(renderHook(() => useUploadAgainHref()).result.current).toBe(
      "/recording"
    );
  });
});
