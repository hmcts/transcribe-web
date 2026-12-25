import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const notFound = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  })
);
vi.mock("next/navigation", () => ({ notFound }));

import AccessibilityStatementPage, {
  dynamic,
  generateMetadata,
} from "@/app/accessibility/page";
import {
  ACCESSIBILITY_STATEMENT,
  type Block,
  DRAFT_NOTICE,
  placeholdersIn,
  statementComplete,
  statementView,
} from "@/lib/content/accessibility-statement";
import { accessibilityStatementVisible } from "@/lib/content/publication";
import { supportContact } from "@/lib/support-contact";

const MODE = "ACCESSIBILITY_STATEMENT";

afterEach(() => {
  vi.unstubAllEnvs();
  notFound.mockClear();
});

function renderPage() {
  return render(<AccessibilityStatementPage />);
}

describe("accessibility statement draft: the three-state gate (D16)", () => {
  it("unset: not found, and not linked", () => {
    vi.stubEnv(MODE, "");
    expect(() => renderPage()).toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalled();
    expect(accessibilityStatementVisible()).toBe(false);
    expect(statementView()).toBe("hidden");
  });

  it.each([
    "true",
    "1",
    "PUBLISHED",
    "draft",
  ])("fails closed on %j: not found", (value) => {
    vi.stubEnv(MODE, value);
    expect(() => renderPage()).toThrow("NEXT_NOT_FOUND");
    expect(accessibilityStatementVisible()).toBe(false);
  });

  it("preview: the draft under the draft notice, linked, kept out of search", () => {
    vi.stubEnv(MODE, "preview");
    renderPage();
    expect(screen.getByText("Draft for the redesigned service")).toBeTruthy();
    expect(screen.getByTestId("draft-notice").textContent).toContain(
      DRAFT_NOTICE
    );
    expect(accessibilityStatementVisible()).toBe(true);
    expect(statementView()).toBe("draft");
    expect(generateMetadata().robots).toEqual({ index: false, follow: false });
  });

  it("published with a placeholder left: still the draft rendering", () => {
    vi.stubEnv(MODE, "published");
    expect(statementComplete()).toBe(false);
    renderPage();
    expect(screen.getByTestId("draft-notice")).toBeTruthy();
    expect(statementView()).toBe("draft");
    expect(generateMetadata().robots).toEqual({ index: false, follow: false });
    // Linked, so a reviewer can find the draft, but not as the final statement.
    expect(accessibilityStatementVisible()).toBe(true);
  });

  it("published only when complete: preview never drops the notice", () => {
    const complete: Block[] = [{ type: "h2", text: "Done" }];
    expect(statementComplete(complete)).toBe(true);
    vi.stubEnv(MODE, "published");
    expect(statementView(complete)).toBe("published");
    expect(statementView(ACCESSIBILITY_STATEMENT)).toBe("draft");
    vi.stubEnv(MODE, "preview");
    expect(statementView(complete)).toBe("draft");
    vi.stubEnv(MODE, "");
    expect(statementView(complete)).toBe("hidden");
  });
});

describe("accessibility statement draft: the content", () => {
  it("ships with placeholders, so `published` cannot publish it as it is", () => {
    expect(placeholdersIn(ACCESSIBILITY_STATEMENT).length).toBeGreaterThan(0);
    expect(statementComplete()).toBe(false);
  });

  it("counts a placeholder inside a paragraph or a list", () => {
    const gap = {
      type: "placeholder" as const,
      id: "x",
      needs: "n",
      owner: "service owner" as const,
    };
    expect(
      statementComplete([
        { type: "p", content: [{ type: "text", text: "a" }, gap] },
      ])
    ).toBe(false);
    expect(statementComplete([{ type: "ul", items: [[gap]] }])).toBe(false);
    expect(statementComplete([gap])).toBe(false);
  });

  it("gives every placeholder a unique id and an owner", () => {
    const gaps = placeholdersIn(ACCESSIBILITY_STATEMENT);
    expect(new Set(gaps.map((g) => g.id)).size).toBe(gaps.length);
    for (const gap of gaps) {
      expect(gap.owner).toBeTruthy();
      expect(gap.needs.trim()).not.toBe("");
    }
  });

  it("puts the testing method in a placeholder, as a claim not yet true", () => {
    const tested = placeholdersIn(ACCESSIBILITY_STATEMENT).find(
      (g) => g.id === "how-tested"
    );
    expect(tested?.draft).toContain("axe-core");
  });

  it("has one h1 and the model's h2s in the prototype's order", () => {
    vi.stubEnv(MODE, "preview");
    renderPage();
    expect(
      screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)
    ).toEqual(["Accessibility statement for BenchNotes"]);
    expect(
      screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)
    ).toEqual([
      "How accessible this service is",
      "Feedback and contact information",
      "Reporting accessibility problems with this service",
      "Enforcement procedure",
      "Technical information about this service’s accessibility",
      "Non-accessible content",
      "What we’re doing to improve accessibility",
      "Preparation of this accessibility statement",
      "How we tested this service",
    ]);
    expect(
      screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)
    ).toEqual([
      "Compliance status",
      "Non-compliance with the accessibility regulations",
      "Disproportionate burden",
      "Content that’s not within the scope of the accessibility regulations",
    ]);
  });

  it("never uses the two-word spelling in what it shows or says", () => {
    vi.stubEnv(MODE, "preview");
    const { container } = renderPage();
    expect(container.textContent).not.toMatch(/Bench Notes/);
    expect(JSON.stringify(ACCESSIBILITY_STATEMENT)).not.toMatch(/Bench Notes/);
  });

  it("links to the right places, and every link is underlined", () => {
    vi.stubEnv(MODE, "preview");
    renderPage();
    const hrefOf = (name: RegExp) =>
      screen.getByRole("link", { name }).getAttribute("href");
    expect(hrefOf(/^AbilityNet$/)).toBe("https://mcmw.abilitynet.org.uk/");
    expect(hrefOf(/Equality Advisory and Support Service/)).toBe(
      "https://www.equalityadvisoryservice.com/"
    );
    expect(hrefOf(/Web Content Accessibility Guidelines version 2\.2/)).toBe(
      "https://www.w3.org/TR/WCAG22/"
    );
    for (const link of screen.getAllByRole("link")) {
      expect(link.className).toContain("underline");
    }
  });

  it("states WCAG 2.2 AA and does not claim a result", () => {
    vi.stubEnv(MODE, "preview");
    const { container } = renderPage();
    expect(container.textContent).toContain("version 2.2");
    expect(container.textContent).not.toMatch(/is fully compliant/);
    expect(container.textContent).not.toMatch(/was last tested on 20/);
  });

  it("does not mention Give feedback until that entry is live everywhere", () => {
    vi.stubEnv(MODE, "preview");
    const { container } = renderPage();
    expect(container.textContent).not.toMatch(/Give feedback/);
  });
});

describe("accessibility statement draft: the support address (D21)", () => {
  it("is the configured contact, in both places, not a placeholder", () => {
    vi.stubEnv(MODE, "preview");
    vi.stubEnv("NEXT_PUBLIC_SUPPORT_CONTACT", "a11y-help@example.test");
    renderPage();
    const contact = supportContact();
    const mails = screen.getAllByRole("link", { name: contact.label });
    expect(mails).toHaveLength(2);
    for (const mail of mails) {
      expect(mail.getAttribute("href")).toBe("mailto:a11y-help@example.test");
    }
    // The address is real text, so it is not offered as a gap to fill.
    expect(
      screen.queryByText(/support address/i, {
        selector: "[data-placeholder] *",
      })
    ).toBeNull();
  });

  it("a Halo route opens in a new tab and says so", () => {
    vi.stubEnv(MODE, "preview");
    vi.stubEnv("NEXT_PUBLIC_SUPPORT_CONTACT", "https://halo.example.test/new");
    renderPage();
    const links = screen.getAllByRole("link", { name: /Contact support/ });
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link.getAttribute("href")).toBe("https://halo.example.test/new");
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toContain("noopener");
      expect(link.textContent).toContain("opens in a new tab");
    }
  });
});

describe("accessibility statement draft: gaps are visible as text", () => {
  it("renders each placeholder as 'To complete:' with its owner, not by colour alone", () => {
    vi.stubEnv(MODE, "preview");
    const { container } = renderPage();
    const gaps = container.querySelectorAll("[data-placeholder]");
    expect(gaps).toHaveLength(placeholdersIn(ACCESSIBILITY_STATEMENT).length);
    for (const gap of Array.from(gaps)) {
      expect(gap.textContent).toMatch(/^To complete:/);
      expect(gap.textContent).toMatch(/Owner: /);
    }
  });

  it("keeps the response time and the compliance choice as gaps, not invented", () => {
    vi.stubEnv(MODE, "preview");
    const { container } = renderPage();
    const response = container.querySelector(
      '[data-placeholder="response-days"]'
    );
    expect(response?.textContent).toContain("the number of days");
    const level = container.querySelector(
      '[data-placeholder="compliance-level"]'
    );
    expect(level?.textContent).toContain("fully");
    expect(within(response as HTMLElement).queryByRole("link")).toBeNull();
  });

  it("is a server page that reads the mode per request", () => {
    expect(dynamic).toBe("force-dynamic");
  });
});
