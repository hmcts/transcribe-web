import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import PrivacyPage, { generateMetadata } from "@/app/privacy/page";
import { PrivacyNotice } from "@/components/privacy/privacy-notice";
import {
  PRIVACY_NOTICE,
  type PrivacyNoticeContent,
  privacyNoticeComplete,
  privacyView,
} from "@/lib/content/privacy-notice";

const HEADINGS = [
  "Who we are and why we use your data",
  "The data we use",
  "Who we share it with",
  "How long we keep it",
  "Your rights",
  "International transfers",
  "How to complain",
  "Contact details",
];

// Not real notice text: a fixture that has no placeholder left.
const COMPLETE: PrivacyNoticeContent = HEADINGS.map((heading, i) => ({
  id: `fixture-${i}`,
  heading,
  blocks: [{ placeholder: false, paragraphs: [`Fixture text ${i}.`] }],
}));

const DRAFT_NOTICE =
  "This privacy notice is a draft and is being rewritten by the data protection officer.";

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe("privacy page: PRIVACY_NOTICE unset (legacy notice, parity)", () => {
  it("renders today's notice, unchanged in wording", () => {
    vi.stubEnv("PRIVACY_NOTICE", "");
    render(<PrivacyPage />);
    expect(
      screen.getByRole("heading", { level: 1, name: "Privacy Notice" })
    ).not.toBeNull();
    expect(screen.getByText(/the Cabinet Office\./)).not.toBeNull();
    expect(screen.getByText(/dpo@cabinetoffice\.gov\.uk/)).not.toBeNull();
    expect(screen.getByText(/AI support for the minute-takers/)).not.toBeNull();
    for (const heading of ["YOUR DATA", "YOUR RIGHTS", "COMPLAINTS"]) {
      expect(screen.getByRole("heading", { name: heading })).not.toBeNull();
    }
    expect(screen.queryByText(DRAFT_NOTICE)).toBeNull();
    expect(screen.queryByText(/TODO\(DPO\)/)).toBeNull();
  });

  it("does not nest a list inside a paragraph (invalid HTML)", () => {
    vi.stubEnv("PRIVACY_NOTICE", "");
    const { container } = render(<PrivacyPage />);
    expect(container.querySelector("p ul, p ol")).toBeNull();
    expect(
      screen.getByText(/creates the following three outputs/)
    ).not.toBeNull();
    expect(
      screen.getByText(/These outputs will contain the personal data/)
    ).not.toBeNull();
  });

  it("is titled and asks not to be indexed (the legacy notice names the Cabinet Office)", () => {
    vi.stubEnv("PRIVACY_NOTICE", "");
    expect(generateMetadata()).toEqual({
      title: "Privacy notice",
      robots: { index: false, follow: false },
    });
  });

  it.each([
    "draft",
    "true",
    "PUBLISHED",
  ])("treats an unknown value %j as unset", (value) => {
    vi.stubEnv("PRIVACY_NOTICE", value);
    render(<PrivacyPage />);
    expect(
      screen.getByRole("heading", { level: 1, name: "Privacy Notice" })
    ).not.toBeNull();
  });
});

describe("privacy page: preview (draft structure)", () => {
  it("renders one h1 and eight h2s in order, each with a placeholder", () => {
    vi.stubEnv("PRIVACY_NOTICE", "preview");
    render(<PrivacyPage />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(
      screen.getByRole("heading", { level: 1, name: "Privacy notice" })
    ).not.toBeNull();
    const h2s = screen.getAllByRole("heading", { level: 2 });
    expect(h2s.map((h) => h.textContent)).toEqual(HEADINGS);
    for (const h2 of h2s) {
      const region = screen.getByRole("region", { name: h2.textContent ?? "" });
      expect(region.textContent).toContain("TODO(DPO)");
      expect(region.textContent).toContain(
        "text to be supplied by the data protection officer."
      );
    }
    expect(screen.getAllByText("TODO(DPO)")).toHaveLength(8);
  });

  it("shows the draft notice and asks not to be indexed", () => {
    vi.stubEnv("PRIVACY_NOTICE", "preview");
    render(<PrivacyPage />);
    const notice = screen.getByTestId("privacy-draft-notice");
    expect(notice.textContent).toContain(DRAFT_NOTICE);
    expect(generateMetadata()).toEqual({
      title: "Privacy notice",
      robots: { index: false, follow: false },
    });
  });

  it("does not copy the prototype's note to the team", () => {
    vi.stubEnv("PRIVACY_NOTICE", "preview");
    render(<PrivacyPage />);
    expect(document.body.textContent).not.toMatch(/legacy text/i);
    expect(document.body.textContent).not.toMatch(/\[To be written\.\]/);
  });

  it("carries no legal wording of its own", () => {
    const { container } = render(
      <PrivacyNotice notice={PRIVACY_NOTICE} draft />
    );
    const text = container.textContent ?? "";
    for (const forbidden of [
      /Cabinet Office/i,
      /minute/i,
      /Whitehall/i,
      /dpo@/i,
      /@/,
      /\b\d{4} \d{3} \d{4}\b/,
      /legitimate interests/i,
      /consent/i,
      /\b(days|weeks|months|years)\b/i,
    ]) {
      expect(text).not.toMatch(forbidden);
    }
  });

  it("lists what the DPO should consider that the legacy notice omits", () => {
    vi.stubEnv("PRIVACY_NOTICE", "preview");
    render(<PrivacyPage />);
    const region = screen.getByRole("region", { name: "The data we use" });
    const items = within(region)
      .getAllByRole("listitem")
      .map((li) => li.textContent);
    expect(items.join(" ")).toMatch(/feedback recordings/i);
    expect(items.join(" ")).toMatch(/dictation audio/i);
    expect(items.join(" ")).toMatch(/notes and decision drafts/i);
    expect(items.join(" ")).toMatch(/parties/i);
  });
});

describe("privacy page: published", () => {
  it("behaves as preview while placeholders remain (fails closed)", () => {
    vi.stubEnv("PRIVACY_NOTICE", "published");
    render(<PrivacyPage />);
    expect(screen.getByTestId("privacy-draft-notice")).not.toBeNull();
    expect(screen.getAllByText("TODO(DPO)")).toHaveLength(8);
    expect(generateMetadata()).toMatchObject({
      robots: { index: false, follow: false },
    });
  });

  it("hides the draft notice for a notice with no placeholder left", () => {
    render(<PrivacyNotice notice={COMPLETE} draft={false} />);
    expect(screen.queryByTestId("privacy-draft-notice")).toBeNull();
    expect(screen.queryByText(/TODO\(DPO\)/)).toBeNull();
    expect(
      screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)
    ).toEqual(HEADINGS);
    expect(screen.getByText("Fixture text 0.")).not.toBeNull();
  });

  it("the page itself drops the banner but stays out of search engines once the content is complete", async () => {
    vi.resetModules();
    vi.doMock("@/lib/content/privacy-notice", async (importOriginal) => ({
      ...(await importOriginal<
        typeof import("@/lib/content/privacy-notice")
      >()),
      PRIVACY_NOTICE: COMPLETE,
    }));
    vi.stubEnv("PRIVACY_NOTICE", "published");
    try {
      const page = await import("@/app/privacy/page");
      render(<page.default />);
      expect(screen.queryByTestId("privacy-draft-notice")).toBeNull();
      expect(screen.getByText("Fixture text 7.")).not.toBeNull();
      expect(page.generateMetadata()).toEqual({
        title: "Privacy notice",
        robots: { index: false, follow: false },
      });
    } finally {
      vi.doUnmock("@/lib/content/privacy-notice");
      vi.resetModules();
    }
  });
});

describe("privacyNoticeComplete and privacyView", () => {
  it("is false for the shipped content, so it cannot be turned on by accident", () => {
    expect(PRIVACY_NOTICE).toHaveLength(8);
    expect(PRIVACY_NOTICE.map((s) => s.heading)).toEqual(HEADINGS);
    expect(privacyNoticeComplete()).toBe(false);
    expect(privacyNoticeComplete(PRIVACY_NOTICE)).toBe(false);
  });

  it("every shipped block is a typed placeholder", () => {
    for (const section of PRIVACY_NOTICE) {
      expect(section.blocks.length).toBeGreaterThan(0);
      for (const block of section.blocks) expect(block.placeholder).toBe(true);
    }
  });

  it("is true only when every section has text and no placeholder", () => {
    expect(privacyNoticeComplete(COMPLETE)).toBe(true);
    expect(privacyNoticeComplete([])).toBe(false);
    expect(
      privacyNoticeComplete([
        ...COMPLETE.slice(0, 7),
        { id: "x", heading: "x", blocks: [] },
      ])
    ).toBe(false);
    expect(
      privacyNoticeComplete([
        ...COMPLETE.slice(0, 7),
        {
          id: "x",
          heading: "x",
          blocks: [
            { placeholder: false, paragraphs: ["text"] },
            { placeholder: true, covers: "something" },
          ],
        },
      ])
    ).toBe(false);
  });

  it("chooses the view from the mode", () => {
    expect(privacyView("unset")).toBe("legacy");
    expect(privacyView("unset", COMPLETE)).toBe("legacy");
    expect(privacyView("preview")).toBe("draft");
    expect(privacyView("preview", COMPLETE)).toBe("draft");
    expect(privacyView("published")).toBe("draft");
    expect(privacyView("published", COMPLETE)).toBe("final");
  });
});
