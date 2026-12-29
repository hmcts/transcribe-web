import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  SaveFailureAlert,
  SaveStatus,
} from "@/components/workspace/decision/save-status";
import type { DecisionDocument } from "@/lib/decision/types";
import { describeViolations, scanWithAxe } from "../../a11y/axe-jsdom";
import { completeDocument } from "../../fixtures/decision-document";
import "../workspace/dom-matchers";

// DIAAT-539 AC 1.2.2, D24, AC-X8: the saved line and the persistent alert.

function saved(at: string | null): DecisionDocument {
  return {
    ...completeDocument(),
    state: "draft",
    version: 2,
    saved_at: at,
  };
}

const failure = {
  tag: "Reasons",
  label: "Reasons",
  kind: "failed" as const,
};

describe("the saved line", () => {
  it("is the one polite status, saying draft, saved and the time", () => {
    render(<SaveStatus document={saved("2026-12-15T10:42:00Z")} />);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent(/^draft, saved \d\d:\d\d$/);
    // `role="status"` is a polite live region.
    expect(screen.getAllByRole("status")).toHaveLength(1);
  });

  it("says not saved yet for a decision with nothing stored", () => {
    render(<SaveStatus document={completeDocument()} />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "draft, not saved yet"
    );
  });

  it("is a new element for each save, so each one is read out", () => {
    const { rerender } = render(
      <SaveStatus document={saved("2026-12-15T10:42:10Z")} />
    );
    const first = screen.getByRole("status").firstElementChild;
    rerender(<SaveStatus document={saved("2026-12-15T10:42:40Z")} />);
    expect(screen.getByRole("status").firstElementChild).not.toBe(first);
  });

  it("is the same element when the save has not changed (a re-render is not an announcement)", () => {
    const { rerender } = render(
      <SaveStatus document={saved("2026-12-15T10:42:10Z")} />
    );
    const first = screen.getByRole("status").firstElementChild;
    rerender(<SaveStatus document={saved("2026-12-15T10:42:10Z")} />);
    expect(screen.getByRole("status").firstElementChild).toBe(first);
  });

  it("says Not saved with a Try again button outside the live region after a failure", async () => {
    const retry = vi.fn().mockResolvedValue(undefined);
    render(
      <SaveStatus
        document={saved("2026-12-15T10:42:00Z")}
        save={{ failure, retry }}
      />
    );
    expect(screen.getByRole("status")).toHaveTextContent(/^Not saved$/);
    const button = screen.getByRole("button", { name: "Try again" });
    expect(screen.getByRole("status").contains(button)).toBe(false);
    await userEvent.click(button);
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("has no Try again button while nothing has failed", () => {
    render(
      <SaveStatus
        document={saved("2026-12-15T10:42:00Z")}
        save={{ failure: null, retry: vi.fn() }}
      />
    );
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("the failure alert", () => {
  it("is nothing while nothing has failed", () => {
    render(<SaveFailureAlert save={{ failure: null, retry: vi.fn() }} />);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("names the block and says the text is still there", () => {
    render(<SaveFailureAlert save={{ failure, retry: vi.fn() }} />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Your changes to “Reasons” haven't been saved. Your text is still here."
    );
  });

  it("says a signed-out judge's changes were not saved", () => {
    render(
      <SaveFailureAlert
        save={{ failure: { ...failure, kind: "signed_out" }, retry: vi.fn() }}
      />
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "You've been signed out. Your changes to “Reasons” haven't been saved."
    );
  });

  it("never goes by itself", async () => {
    vi.useFakeTimers();
    try {
      render(<SaveFailureAlert save={{ failure, retry: vi.fn() }} />);
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(screen.getByRole("alert")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("has no axe violations beside the status", async () => {
    const { container } = render(
      <main>
        <h1>Decision</h1>
        <p>
          <SaveStatus
            document={saved("2026-12-15T10:42:00Z")}
            save={{ failure, retry: vi.fn() }}
          />
        </p>
        <SaveFailureAlert save={{ failure, retry: vi.fn() }} />
      </main>
    );
    const violations = await scanWithAxe(container);
    expect(violations, describeViolations(violations)).toEqual([]);
  });
});
