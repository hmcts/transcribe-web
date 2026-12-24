import { describe, expect, it } from "vitest";
import {
  DECISIONS_HREF,
  DICTATION_BASE_PATH,
  DICTATION_HREF,
  DICTATION_UPLOAD_PATH,
  HEARING_RECORDINGS_HREF,
  isPathActive,
} from "@/lib/navigation";
import { ROUTES } from "@/lib/routes";

describe("the live constants the legacy header and proxy use", () => {
  it("keeps every export, with its value", () => {
    expect(DECISIONS_HREF).toBe("/decisions");
    expect(DICTATION_BASE_PATH).toBe("/record");
    expect(DICTATION_HREF).toBe("/record?mode=mic");
    expect(DICTATION_UPLOAD_PATH).toBe("/upload");
    expect(HEARING_RECORDINGS_HREF).toBe("/recording");
  });

  it("is what ROUTES reads, so a legacy path changes in one place", () => {
    expect(ROUTES.decisions).toBe(DECISIONS_HREF);
    expect(ROUTES.recordings).toBe(HEARING_RECORDINGS_HREF);
    expect(ROUTES.dictate).toBe(DICTATION_HREF);
  });
});

describe("isPathActive with the new routes", () => {
  it("treats the hearing workspace and the Hearings list as different prefixes", () => {
    expect(isPathActive("/hearings/new", "/hearings")).toBe(true);
    expect(isPathActive("/hearing/h1/transcript", "/hearings")).toBe(false);
    expect(isPathActive("/hearing/h1/transcript", "/hearing")).toBe(true);
    expect(isPathActive("/hearings", "/hearing")).toBe(false);
  });
});

describe("isPathActive", () => {
  it("matches the base path and its subtree", () => {
    expect(isPathActive("/recording", "/recording")).toBe(true);
    expect(isPathActive("/recording/jobs/1", "/recording")).toBe(true);
  });

  it("does not treat /recording as part of /record", () => {
    expect(isPathActive("/recording", "/record")).toBe(false);
    expect(isPathActive("/record", "/recording")).toBe(false);
    expect(isPathActive("/record", "/record")).toBe(true);
  });

  it("is false for a missing pathname", () => {
    expect(isPathActive(null, "/record")).toBe(false);
  });
});
