import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  lastTemplateKey,
  readLastTemplate,
  writeLastTemplate,
} from "@/lib/hearings/last-template";

// DIAAT-560a, SD-hearings-10: the last template is a per-browser, per-jurisdiction convenience.
// Storage can be missing or refuse, so nothing here may throw.

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("last template", () => {
  it("is keyed by the jurisdiction's code", () => {
    expect(lastTemplateKey("iac")).toBe("bn:last-template:iac");
  });

  it("reads back what was written, for that jurisdiction only", () => {
    writeLastTemplate("iac", "t-1");
    writeLastTemplate("tax", "t-2");
    expect(readLastTemplate("iac")).toBe("t-1");
    expect(readLastTemplate("tax")).toBe("t-2");
    expect(readLastTemplate("other")).toBeNull();
  });

  it("forgets it when a hearing is made with no template", () => {
    writeLastTemplate("iac", "t-1");
    writeLastTemplate("iac", null);
    expect(readLastTemplate("iac")).toBeNull();
    expect(window.localStorage.getItem("bn:last-template:iac")).toBeNull();
  });

  it("does nothing without a jurisdiction", () => {
    writeLastTemplate(null, "t-1");
    writeLastTemplate(undefined, "t-1");
    expect(readLastTemplate(null)).toBeNull();
    expect(window.localStorage.length).toBe(0);
  });

  it("treats a blank stored value as nothing", () => {
    window.localStorage.setItem("bn:last-template:iac", "  ");
    expect(readLastTemplate("iac")).toBeNull();
  });

  it("does not throw when storage refuses a read or a write", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readLastTemplate("iac")).toBeNull();
    expect(() => writeLastTemplate("iac", "t-1")).not.toThrow();
    expect(() => writeLastTemplate("iac", null)).not.toThrow();
  });
});
