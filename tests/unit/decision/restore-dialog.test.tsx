import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  isStaleRefusal,
  RestoreDialog,
  restoreFailureOf,
  restoreText,
  restoreTitle,
  staleRefusalText,
} from "@/components/workspace/decision/restore-dialog";
import { DecisionError } from "@/lib/decision/errors";
import { describeViolations, scanWithAxe } from "../../a11y/axe-jsdom";
import "../workspace/dom-matchers";

/** The accessible name and description of an element, from the ids ARIA points at (no jest-dom here). */
function textOfIds(element: Element, attribute: string): string {
  return (element.getAttribute(attribute) ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}
const nameOf = (element: Element) => textOfIds(element, "aria-labelledby");
const descriptionOf = (element: Element) =>
  textOfIds(element, "aria-describedby");

// DIAAT-543 (Restore, P:2915-2918 with the copy corrected for DA-12): the dialog on its own. Its flow
// with the drawer is in versions-drawer.test.tsx.

function open(props: Partial<Parameters<typeof RestoreDialog>[0]> = {}) {
  const onBack = vi.fn();
  const onRestore = vi.fn();
  const view = render(
    <RestoreDialog
      number={3}
      busy={false}
      failure={null}
      onBack={onBack}
      onRestore={onRestore}
      {...props}
    />
  );
  return { onBack, onRestore, ...view };
}

describe("the copy", () => {
  it("is a titled dialog with the corrected text (DA-12)", () => {
    open();
    const dialog = screen.getByRole("dialog", { name: "Restore version 3?" });
    expect(nameOf(dialog)).toBe("Restore version 3?");
    expect(descriptionOf(dialog)).toBe(
      "This makes a new version with version 3's edits and quotes. The current version is kept in the list. Your answers in Details and your notes aren't changed."
    );
    expect(restoreTitle(3)).toBe("Restore version 3?");
  });

  it("never says the answers or the notes are put back", () => {
    const text = restoreText(7);
    // "answers" appears once, in the sentence that says they are not changed.
    expect(text.match(/answers/g)).toHaveLength(1);
    expect(text).toMatch(
      /Your answers in Details and your notes aren't changed/
    );
    expect(text).not.toMatch(/version 7's text and answers/);
    expect(text).toMatch(/edits and quotes/);
  });

  it("has the two buttons of the prototype, and Close", () => {
    open();
    expect(
      screen.getByRole("button", { name: "Back to versions" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Restore version 3" })
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("is not on the page with no version", () => {
    open({ number: null });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("the buttons", () => {
  it("restores on the primary button", async () => {
    const { onRestore, onBack } = open();
    await userEvent.click(
      screen.getByRole("button", { name: "Restore version 3" })
    );
    expect(onRestore).toHaveBeenCalledTimes(1);
    expect(onBack).not.toHaveBeenCalled();
  });

  it("goes back on Back to versions, Close and Escape", async () => {
    const { onBack } = open();
    await userEvent.click(
      screen.getByRole("button", { name: "Back to versions" })
    );
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await userEvent.keyboard("{Escape}");
    expect(onBack).toHaveBeenCalledTimes(3);
  });

  it("does nothing, and says why, while a restore is running", async () => {
    const { onRestore, onBack } = open({ busy: true });
    expect(screen.getByRole("status")).toHaveTextContent(
      "Restoring version 3…"
    );
    const restore = screen.getByRole("button", { name: "Restore version 3" });
    expect(restore).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(restore);
    await userEvent.click(
      screen.getByRole("button", { name: "Back to versions" })
    );
    await userEvent.keyboard("{Escape}");
    expect(onRestore).not.toHaveBeenCalled();
    expect(onBack).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});

describe("a failure", () => {
  it("is plain words with Try again and the reference", async () => {
    const { onRestore } = open({
      failure: { message: "It went wrong.", requestId: "req-12" },
    });
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("It went wrong.");
    expect(alert).toHaveTextContent("Reference req-12");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRestore).toHaveBeenCalledTimes(1);
  });

  it("says nothing was changed, for each kind of failure", () => {
    const network = restoreFailureOf(
      new DecisionError({ status: 0, code: "network", message: "x" }),
      3
    );
    expect(network.message).toMatch(/Check your connection/);
    expect(network.message).toMatch(/Nothing was changed/);

    const gone = restoreFailureOf(
      new DecisionError({
        status: 404,
        code: "template_not_available",
        message: "x",
        requestId: "r-1",
      }),
      3
    );
    expect(gone.message).toMatch(/template isn't available/);
    expect(gone.requestId).toBe("r-1");

    const other = restoreFailureOf(new Error("boom"), 3);
    expect(other.message).toBe(
      "Version 3 couldn't be restored. Nothing was changed. Try again."
    );
    // The error's own text (which could be anything) is never shown.
    expect(other.message).not.toMatch(/boom/);
  });

  it("tells a refusal that leaves the list out of date from the rest", () => {
    const changed = new DecisionError({
      status: 409,
      code: "decision_changed",
      message: "x",
    });
    const issued = new DecisionError({
      status: 409,
      code: "decision_issued",
      message: "x",
    });
    const missing = new DecisionError({
      status: 404,
      code: "version_not_found",
      message: "x",
    });
    expect(isStaleRefusal(changed)).toBe(true);
    expect(isStaleRefusal(issued)).toBe(true);
    expect(isStaleRefusal(missing)).toBe(true);
    expect(
      isStaleRefusal(
        new DecisionError({ status: 500, code: "unknown", message: "x" })
      )
    ).toBe(false);
    expect(isStaleRefusal(new Error("x"))).toBe(false);
    expect(staleRefusalText(changed, 3)).toMatch(/changed while you were/);
    expect(staleRefusalText(issued, 3)).toMatch(/has been issued/);
    expect(staleRefusalText(missing, 3)).toMatch(/Version 3 can't be found/);
  });
});

describe("accessibility", () => {
  it("has no axe violations, open and failed", async () => {
    open({ failure: { message: "It went wrong." } });
    const violations = await scanWithAxe(document.body);
    expect(violations, describeViolations(violations)).toEqual([]);
  });
});
