import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  forgetDraftLink,
  readDraftLink,
  rememberDraftLink,
} from "@/lib/workspace/draft-link";

// DIAAT-554, D2, D20 (workspace-26): the link the live draft holds to a hearing is an id and nothing
// else, kept per jurisdiction; nothing here makes one by itself.

const ID = "6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f";
const OTHER = "7a1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f";

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("the draft's link to a hearing", () => {
  it("is none until one is remembered", () => {
    expect(readDraftLink("IAC")).toBeNull();
  });

  it("is the id that was remembered, for that jurisdiction only", () => {
    expect(rememberDraftLink(ID, "IAC")).toBe(true);
    expect(readDraftLink("IAC")).toBe(ID);
    expect(readDraftLink("ET")).toBeNull();
    expect(readDraftLink(null)).toBeNull();
  });

  it("keeps nothing but the id", () => {
    rememberDraftLink(ID, "IAC");
    const stored = Object.entries(window.localStorage);
    expect(stored).toEqual([["bn:draft-hearing:IAC", ID]]);
  });

  it("refuses a value that is not a hearing id, and ignores one that was stored", () => {
    expect(rememberDraftLink("PA/05217/2025", "IAC")).toBe(false);
    expect(readDraftLink("IAC")).toBeNull();
    window.localStorage.setItem("bn:draft-hearing:IAC", "PA/05217/2025");
    expect(readDraftLink("IAC")).toBeNull();
  });

  it("is forgotten when asked, and a later one replaces an earlier", () => {
    rememberDraftLink(ID, "IAC");
    rememberDraftLink(OTHER, "IAC");
    expect(readDraftLink("IAC")).toBe(OTHER);
    forgetDraftLink("IAC");
    expect(readDraftLink("IAC")).toBeNull();
  });

  it("is none, without failing, where storage cannot be used", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readDraftLink("IAC")).toBeNull();
    expect(rememberDraftLink(ID, "IAC")).toBe(false);
    expect(() => forgetDraftLink("IAC")).not.toThrow();
  });
});
