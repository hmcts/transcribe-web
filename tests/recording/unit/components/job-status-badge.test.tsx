import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { JobStatusBadge } from "@/components/recording/job-status/job-status-badge";

describe("JobStatusBadge", () => {
  it("renders COMPLETED with success label", () => {
    render(<JobStatusBadge status="COMPLETED" />);
    expect(screen.getByText("Completed")).toBeDefined();
  });

  it("renders PROCESSING with label", () => {
    render(<JobStatusBadge status="PROCESSING" />);
    expect(screen.getByText("Processing…")).toBeDefined();
  });

  it("renders FAILED with label", () => {
    render(<JobStatusBadge status="FAILED" />);
    expect(screen.getByText("Failed")).toBeDefined();
  });

  it("renders PENDING with label", () => {
    render(<JobStatusBadge status="PENDING" />);
    expect(screen.getByText("Pending")).toBeDefined();
  });

  it("renders a given label in the neutral style", () => {
    render(<JobStatusBadge status="COMPLETED" label="2 of 3 days complete" />);
    const badge = screen.getByText("2 of 3 days complete");
    expect(badge.className).toContain("bg-secondary");
    expect(badge.className).not.toContain("bg-green-100");
  });

  // AC-X11: the two status colours are the kit's tokens, not raw Tailwind palette colours.
  it("uses the kit's green tag for COMPLETED and amber for PROCESSING", () => {
    render(
      <>
        <JobStatusBadge status="COMPLETED" />
        <JobStatusBadge status="PROCESSING" />
      </>
    );
    const done = screen.getByText("Completed");
    const busy = screen.getByText("Processing…");
    expect(done.className).toContain("--bn-success-soft");
    expect(busy.className).toContain("--bn-warning-soft");
    for (const badge of [done, busy]) {
      expect(badge.className).not.toMatch(/bg-(green|yellow)-100/);
      expect(badge.dataset.slot).toBe("badge");
    }
  });

  // The --bn-* tokens exist only under .bn. Rendered outside it (redesign_shell off), the two
  // status colours must still be green and yellow, and not the muted block Pending has.
  it("keeps green and yellow fallbacks when rendered outside .bn", () => {
    render(
      <>
        <JobStatusBadge status="COMPLETED" />
        <JobStatusBadge status="PROCESSING" />
        <JobStatusBadge status="PENDING" />
      </>
    );
    const done = screen.getByText("Completed");
    const busy = screen.getByText("Processing…");
    const pending = screen.getByText("Pending");
    expect(done.closest(".bn")).toBeNull();
    expect(done.className).toContain("var(--bn-success-soft,#dcfce7)");
    expect(done.className).toContain("var(--bn-success,#166534)");
    expect(busy.className).toContain("var(--bn-warning-soft,#fef9c3)");
    expect(busy.className).toContain("var(--bn-warning,#854d0e)");
    for (const badge of [done, busy]) {
      expect(badge.className).not.toContain("hsl(var(--muted))");
      expect(badge.className).not.toContain("bg-secondary");
    }
    expect(pending.className).toContain("bg-secondary");
  });

  it("keeps the words and the destructive and neutral styles", () => {
    render(
      <>
        <JobStatusBadge status="FAILED" />
        <JobStatusBadge status="PENDING" />
      </>
    );
    expect(screen.getByText("Failed").className).toContain("bg-destructive");
    expect(screen.getByText("Pending").className).toContain("bg-secondary");
  });
});
