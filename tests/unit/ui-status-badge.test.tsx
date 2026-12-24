import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HEARING_STATUS_TONE } from "@/components/hearings/status-badge";
import {
  STATUS_LABELS,
  STATUS_ORDER,
  STATUS_VARIANTS,
  StatusBadge,
} from "@/components/ui/status-badge";
import { HEARING_STATUS_LABEL } from "@/lib/hearings/status";

describe("StatusBadge (DIAAT-550a, D3)", () => {
  it("has the seven words in the decided order", () => {
    expect(STATUS_ORDER.map((s) => STATUS_LABELS[s])).toEqual([
      "Draft",
      "Transcribing",
      "Needs review",
      "Drafting decision",
      "Ready to issue",
      "Issued",
      "Needs attention",
    ]);
  });

  it.each(
    STATUS_ORDER
  )("%s shows its word as text and a decorative dot", (status) => {
    const { container } = render(<StatusBadge status={status} />);
    const badge = container.firstElementChild as HTMLElement;
    expect(badge.textContent).toBe(STATUS_LABELS[status]);
    expect(screen.getByText(STATUS_LABELS[status])).toBeTruthy();
    const dot = badge.querySelector('[data-slot="badge-dot"]');
    expect(dot).not.toBeNull();
    expect(dot?.getAttribute("aria-hidden")).toBe("true");
    expect(badge.getAttribute("data-status")).toBe(status);
  });

  it("uses the prototype's colours (P:1719-1722)", () => {
    expect(STATUS_VARIANTS).toEqual({
      draft: "neutral",
      transcribing: "blue",
      review: "amber",
      drafting: "blue",
      ready: "green",
      issued: "outline",
      attention: "red",
    });
  });

  it("never pulses (AC-X12)", () => {
    for (const status of STATUS_ORDER) {
      const { container, unmount } = render(<StatusBadge status={status} />);
      expect(container.innerHTML).not.toMatch(/pulse|animate/);
      unmount();
    }
  });

  it("srPrefix adds screen-reader-only text before the word", () => {
    const { container } = render(
      <StatusBadge status="ready" srPrefix="Status: " />
    );
    const badge = container.firstElementChild as HTMLElement;
    expect(badge.textContent).toBe("Status: Ready to issue");
    expect(badge.querySelector(".sr-only")?.textContent).toBe("Status: ");
    const plain = render(<StatusBadge status="ready" />);
    expect(plain.container.querySelector(".sr-only")).toBeNull();
  });

  it("renders a span so it can sit inside a paragraph", () => {
    const { container } = render(<StatusBadge status="draft" />);
    expect(container.firstElementChild?.tagName).toBe("SPAN");
  });

  it("falls back to Draft for a value outside the seven", () => {
    const { container } = render(
      <StatusBadge status={"nonsense" as unknown as "draft"} />
    );
    expect(container.textContent).toBe("Draft");
  });

  it("agrees with the hearings vocabulary, so there is one set of words", () => {
    for (const s of STATUS_ORDER) {
      expect(STATUS_LABELS[s]).toBe(HEARING_STATUS_LABEL[s]);
      expect(STATUS_VARIANTS[s]).toBe(HEARING_STATUS_TONE[s]);
    }
  });
});
