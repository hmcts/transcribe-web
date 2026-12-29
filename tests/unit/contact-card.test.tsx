import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ContactCard } from "@/components/help/contact-card";

describe("ContactCard", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("gives each card its own heading id when rendered twice", () => {
    const { container } = render(
      <>
        <ContactCard />
        <ContactCard />
      </>
    );
    const sections = container.querySelectorAll("section");
    expect(sections).toHaveLength(2);
    const ids = Array.from(sections).map((s) =>
      s.getAttribute("aria-labelledby")
    );
    expect(ids[0]).toBeTruthy();
    expect(ids[0]).not.toBe(ids[1]);
    for (const section of sections) {
      const id = section.getAttribute("aria-labelledby") as string;
      expect(container.querySelectorAll(`[id="${id}"]`)).toHaveLength(1);
      expect(section.querySelector(`[id="${id}"]`)?.textContent).toBe(
        "Contact the BenchNotes team"
      );
    }
  });

  it("names the team and says what the address is for", () => {
    render(<ContactCard />);
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "Contact the BenchNotes team",
      })
    ).toBeTruthy();
    expect(
      screen.getByText(
        "One address for everything: problems, questions and ideas."
      )
    ).toBeTruthy();
  });

  it("links to the default address as an <a>, with the address visible", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPPORT_CONTACT", "");
    render(<ContactCard />);
    const link = screen.getByRole("link", { name: "Email us" });
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toBe(
      "mailto:JudicialTranscribe@justice.gov.uk"
    );
    expect(link.getAttribute("target")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("JudicialTranscribe@justice.gov.uk")).toBeTruthy();
  });

  it("turns a bare configured address into a mailto link", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPPORT_CONTACT", "help@example.gov.uk");
    render(<ContactCard />);
    expect(
      screen.getByRole("link", { name: "Email us" }).getAttribute("href")
    ).toBe("mailto:help@example.gov.uk");
    expect(screen.getByText("help@example.gov.uk")).toBeTruthy();
  });

  it("shows an https value as an external link that opens in a new tab", () => {
    vi.stubEnv(
      "NEXT_PUBLIC_SUPPORT_CONTACT",
      "https://halo.example.gov.uk/new"
    );
    render(<ContactCard />);
    const link = screen.getByRole("link", {
      name: "Contact support (opens in a new tab)",
    });
    expect(link.getAttribute("href")).toBe("https://halo.example.gov.uk/new");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(screen.queryByText(/@/)).toBeNull();
  });

  it("starts the accessible name with the visible text (label in name)", () => {
    for (const value of ["", "https://halo.example.gov.uk/new"]) {
      vi.stubEnv("NEXT_PUBLIC_SUPPORT_CONTACT", value);
      const { container, unmount } = render(<ContactCard />);
      const link = container.querySelector("a") as HTMLAnchorElement;
      const visible = (link.firstChild?.textContent ?? "").trim();
      expect(link.getAttribute("aria-label")).toBeNull();
      expect(link.textContent?.trim().startsWith(visible)).toBe(true);
      unmount();
    }
  });

  it("makes no claim about how quickly anyone replies", () => {
    const { container } = render(<ContactCard />);
    expect(container.textContent ?? "").not.toMatch(
      /within|working day|usually|reply|respond|hours/i
    );
  });
});
