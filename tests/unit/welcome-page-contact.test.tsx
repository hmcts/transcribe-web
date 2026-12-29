import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// DIAAT-322: these screens as the IAC sees them.
// DIAAT-373: as a judge, the role whose permissions these screens are for.
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(
    (await import("../access-helpers")).ME.judge
  )
);

vi.mock("@/providers/jurisdiction", async () =>
  (await import("../jurisdiction-helpers")).mockJurisdictionModule("IAC")
);

vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
    [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({ isLoading: false, transcriptsMetadata: [] }),
}));

vi.mock("@/providers/user-settings", () => ({
  useUserSettings: () => ({
    user: { email: "test@example.com", name: "Test User" },
  }),
}));

vi.mock("@/hooks/use-media-query", () => ({
  default: () => false,
}));

vi.mock("@/lib/analytics", () => ({
  track: vi.fn(),
}));

vi.mock("@/components/meetings-list", () => ({
  default: () => <div>Meetings</div>,
}));

vi.mock("@/components/ui/start-new-recording-button", () => ({
  default: () => <button type="button">Start</button>,
}));

vi.mock("@/components/audio/upload/backup-recovery", () => ({
  default: () => null,
}));

vi.mock("@/components/audio/upload/backup-uploader", () => ({
  default: () => null,
}));

import WelcomePage from "@/components/welcome-page";
import { supportContact } from "@/lib/support-contact";

describe("WelcomePage contact link", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("links to the configured support contact (the default address)", () => {
    render(<WelcomePage />);
    const link = screen.getByRole("link", {
      name: /contact us/i,
    }) as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe(supportContact().href);
    expect(link.getAttribute("href")).toBe(
      "mailto:JudicialTranscribe@justice.gov.uk"
    );
    expect(link.getAttribute("aria-label")).toBe("Contact us via email");
  });

  it("follows a configured address, so it never disagrees with Help", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPPORT_CONTACT", "help@example.gov.uk");
    render(<WelcomePage />);
    const link = screen.getByRole("link", { name: /contact us/i });
    expect(link.getAttribute("href")).toBe("mailto:help@example.gov.uk");
    expect(link.getAttribute("href")).toBe(supportContact().href);
  });

  it("opens a configured https route in a new tab", () => {
    vi.stubEnv(
      "NEXT_PUBLIC_SUPPORT_CONTACT",
      "https://halo.example.gov.uk/new"
    );
    render(<WelcomePage />);
    const link = screen.getByRole("link", { name: /contact us/i });
    expect(link.getAttribute("href")).toBe("https://halo.example.gov.uk/new");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link.getAttribute("aria-label")).toBe(
      "Contact us (opens in a new tab)"
    );
  });

  it("offers a Recordings button, in the jurisdiction's wording, alongside Decisions", () => {
    render(<WelcomePage />);
    const link = screen.getByRole("link", {
      name: "Hearing recordings",
    }) as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe("/recording");
  });
});
