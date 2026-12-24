import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SUPPORT_EMAIL, supportContact } from "@/lib/support-contact";

const DEFAULT = {
  href: `mailto:${DEFAULT_SUPPORT_EMAIL}`,
  label: DEFAULT_SUPPORT_EMAIL,
  external: false,
};

describe("supportContact", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("defaults to the live Help address when unset", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPPORT_CONTACT", "");
    expect(DEFAULT_SUPPORT_EMAIL).toBe("JudicialTranscribe@justice.gov.uk");
    expect(supportContact()).toEqual(DEFAULT);
  });

  it("turns a bare email address into a mailto link", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPPORT_CONTACT", "help@example.gov.uk");
    expect(supportContact()).toEqual({
      href: "mailto:help@example.gov.uk",
      label: "help@example.gov.uk",
      external: false,
    });
  });

  it("trims whitespace around the value", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPPORT_CONTACT", "  help@example.gov.uk \n");
    expect(supportContact().href).toBe("mailto:help@example.gov.uk");
  });

  it("accepts a mailto: value without doubling the scheme", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPPORT_CONTACT", "mailto:help@example.gov.uk");
    expect(supportContact().href).toBe("mailto:help@example.gov.uk");
  });

  it("keeps an https URL (a Halo route) as an external link", () => {
    vi.stubEnv(
      "NEXT_PUBLIC_SUPPORT_CONTACT",
      "https://halo.example.gov.uk/new-ticket?jurisdiction=iac"
    );
    expect(supportContact()).toEqual({
      href: "https://halo.example.gov.uk/new-ticket?jurisdiction=iac",
      label: "Contact support",
      external: true,
    });
  });

  it.each([
    ["javascript: scheme", "javascript:alert(1)"],
    ["javascript: scheme with a space", "javascript: alert(1)"],
    ["data: scheme", "data:text/html,hi"],
    ["http (not https)", "http://halo.example.gov.uk"],
    ["a value with spaces", "help me@example.gov.uk"],
    ["two addresses", "a@example.gov.uk b@example.gov.uk"],
    ["not an address", "support"],
    ["an https value with no host", "https://"],
    ["an address with a header injection", "a@example.gov.uk?cc=x@y.z"],
    ["an address with ?cc= appended", "a@b.gov.uk?cc=x"],
    ["an address with ?subject= appended", "a@b.gov.uk?subject=x"],
    ["an address with a fragment", "a@b.gov.uk#x"],
    ["an address with an escape", "a@b.gov.uk%0aBcc:x"],
    ["a mailto with a query", "mailto:a@b.gov.uk?subject=Hi"],
  ])("falls back to the default for %s", (_name, value) => {
    vi.stubEnv("NEXT_PUBLIC_SUPPORT_CONTACT", value);
    expect(supportContact()).toEqual(DEFAULT);
  });
});
