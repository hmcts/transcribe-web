import { afterEach, describe, expect, it, vi } from "vitest";
import {
  accessibilityStatementVisible,
  publicationMode,
} from "@/lib/content/publication";

describe("publication mode (D16, D17)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["privacy", "PRIVACY_NOTICE"],
    ["accessibility", "ACCESSIBILITY_STATEMENT"],
  ] as const)("reads %s from %s at the time it is asked", (name, env) => {
    vi.stubEnv(env, "preview");
    expect(publicationMode(name)).toBe("preview");
    vi.stubEnv(env, "published");
    expect(publicationMode(name)).toBe("published");
    vi.stubEnv(env, "");
    expect(publicationMode(name)).toBe("unset");
  });

  it.each([
    undefined,
    "",
    " ",
    "true",
    "1",
    "PUBLISHED",
    "Preview",
    "draft",
  ])("treats %j as unset: it fails closed", (value) => {
    vi.stubEnv("PRIVACY_NOTICE", value as string);
    vi.stubEnv("ACCESSIBILITY_STATEMENT", value as string);
    expect(publicationMode("privacy")).toBe("unset");
    expect(publicationMode("accessibility")).toBe("unset");
  });

  it("keeps the two pages apart", () => {
    vi.stubEnv("PRIVACY_NOTICE", "published");
    vi.stubEnv("ACCESSIBILITY_STATEMENT", "");
    expect(publicationMode("privacy")).toBe("published");
    expect(publicationMode("accessibility")).toBe("unset");
  });

  it("shows the accessibility statement link for preview and published only", () => {
    vi.stubEnv("ACCESSIBILITY_STATEMENT", "");
    expect(accessibilityStatementVisible()).toBe(false);
    vi.stubEnv("ACCESSIBILITY_STATEMENT", "preview");
    expect(accessibilityStatementVisible()).toBe(true);
    vi.stubEnv("ACCESSIBILITY_STATEMENT", "published");
    expect(accessibilityStatementVisible()).toBe(true);
    vi.stubEnv("PRIVACY_NOTICE", "published");
    vi.stubEnv("ACCESSIBILITY_STATEMENT", "nonsense");
    expect(accessibilityStatementVisible()).toBe(false);
  });
});
