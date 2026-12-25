import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

// The shipped statement has gaps. This is the statement as content-12 leaves
// it: every gap filled, so the gate may let it go.
vi.mock("@/lib/content/accessibility-statement", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/lib/content/accessibility-statement")
  >()),
  ACCESSIBILITY_STATEMENT: [
    { type: "h2", text: "How accessible this service is" },
    { type: "p", content: [{ type: "text", text: "Audited text." }] },
  ],
}));

import AccessibilityStatementPage, {
  generateMetadata,
} from "@/app/accessibility/page";

afterEach(() => vi.unstubAllEnvs());

describe("accessibility statement: published and complete", () => {
  it("shows the statement with no draft notice, and may be indexed", () => {
    vi.stubEnv("ACCESSIBILITY_STATEMENT", "published");
    const { container } = render(<AccessibilityStatementPage />);
    expect(screen.queryByTestId("draft-notice")).toBeNull();
    expect(container.textContent).not.toMatch(/Draft/);
    expect(container.textContent).toContain("Audited text.");
    expect(
      screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)
    ).toEqual(["Accessibility statement for BenchNotes"]);
    expect(generateMetadata().robots).toEqual({ index: true, follow: true });
  });

  it("preview still shows the draft notice over a complete statement", () => {
    vi.stubEnv("ACCESSIBILITY_STATEMENT", "preview");
    render(<AccessibilityStatementPage />);
    expect(screen.getByTestId("draft-notice")).toBeTruthy();
    expect(generateMetadata().robots).toEqual({ index: false, follow: false });
  });
});
