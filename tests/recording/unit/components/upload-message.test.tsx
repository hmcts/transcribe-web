import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UploadMessage } from "@/components/recording/audio-upload/upload-message";
import { DEFAULT_SUPPORT_EMAIL } from "@/lib/support-contact";

const REFERENCE = "0b6f1f0e-1d4a-4a52-9d0c-7f3c1d2a9e11";

function renderMessage() {
  return render(
    <UploadMessage
      outcome={{ state: "not_arrived", reference: REFERENCE }}
      headingRef={{ current: null }}
      onRetry={() => undefined}
      onDismiss={() => undefined}
    />
  );
}

describe("UploadMessage support line (D21: the one support contact)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("emails the default address when nothing is configured", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPPORT_CONTACT", "");
    renderMessage();
    expect(
      screen
        .getByRole("link", { name: DEFAULT_SUPPORT_EMAIL })
        .getAttribute("href")
    ).toBe(`mailto:${DEFAULT_SUPPORT_EMAIL}`);
  });

  it("uses the configured address", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPPORT_CONTACT", "help@example.gov.uk");
    renderMessage();
    expect(
      screen
        .getByRole("link", { name: "help@example.gov.uk" })
        .getAttribute("href")
    ).toBe("mailto:help@example.gov.uk");
    expect(screen.queryByText(DEFAULT_SUPPORT_EMAIL)).toBeNull();
  });

  it("links to a configured web link (a Halo route) in a new tab, with no address shown", () => {
    vi.stubEnv(
      "NEXT_PUBLIC_SUPPORT_CONTACT",
      "https://halo.example.gov.uk/new"
    );
    renderMessage();
    const link = screen.getByRole("link", { name: /contact support/ });
    expect(link.getAttribute("href")).toBe("https://halo.example.gov.uk/new");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(link.textContent).toContain("(opens in a new tab)");
    expect(document.body.textContent).not.toContain("@");
  });
});
