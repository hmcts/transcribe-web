import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  CONFLICT_TITLE,
  ConflictNotice,
} from "@/components/workspace/decision/conflict-notice";
import { EditableBlock } from "@/components/workspace/decision/editable-block";
import { readParagraphs } from "@/lib/decision/paragraphs";
import type { Block } from "@/lib/decision/types";
import { describeViolations, scanWithAxe } from "../../a11y/axe-jsdom";
import "../workspace/dom-matchers";

// DIAAT-539, S-5.4, AC-X15: the notice that says the decision was changed in another window, and what
// "Use the latest" does to the block it sits in.

function block(texts: string[]): Block {
  return {
    tag: "Reasons",
    label: "Reasons",
    kind: "dictated",
    source: { kind: "notes", text: "Reasons", section_index: 1 },
    state: "filled",
    paragraphs: texts.map((text) => ({ text })),
    editable: true,
    edited: false,
    source_changed: false,
  };
}

function inBlock(handlers: Partial<Parameters<typeof ConflictNotice>[0]> = {}) {
  const onKeepMine = vi.fn();
  const onUseLatest = vi.fn();
  const view = render(
    <EditableBlock
      block={block(["Mine."])}
      chip={
        <ConflictNotice
          label="Reasons"
          onKeepMine={onKeepMine}
          onUseLatest={onUseLatest}
          {...handlers}
        />
      }
    />
  );
  return { ...view, onKeepMine, onUseLatest };
}

describe("the conflict notice", () => {
  it("is an alert with the sentence and two buttons, after the textbox and never inside it", () => {
    inBlock();
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(CONFLICT_TITLE);
    expect(CONFLICT_TITLE).toBe("This decision was changed somewhere else.");
    expect(
      screen.getByRole("button", { name: /^Keep my version/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^Use the latest/ })
    ).toBeInTheDocument();
    const box = screen.getByRole("textbox");
    expect(box.contains(alert)).toBe(false);
    expect(box.parentElement?.contains(alert)).toBe(true);
  });

  it("names its block in the buttons, so that several notices are told apart", () => {
    inBlock();
    expect(
      screen.getByRole("button", { name: "Keep my version of “Reasons”" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Use the latest for “Reasons”" })
    ).toBeInTheDocument();
  });

  it("takes focus only when it is the first notice on the page", () => {
    render(
      <>
        <EditableBlock
          block={block(["One."])}
          chip={
            <ConflictNotice
              label="First"
              onKeepMine={vi.fn()}
              onUseLatest={vi.fn()}
            />
          }
        />
        <EditableBlock
          block={block(["Two."])}
          chip={
            <ConflictNotice
              label="Second"
              onKeepMine={vi.fn()}
              onUseLatest={vi.fn()}
            />
          }
        />
      </>
    );
    const [first, second] = screen.getAllByRole("alert");
    expect(first).toHaveFocus();
    expect(second).not.toHaveFocus();
    expect(
      screen.getByRole("button", { name: "Keep my version of “First”" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Keep my version of “Second”" })
    ).toBeInTheDocument();
  });

  it("takes focus when it appears and nothing else has it", () => {
    inBlock();
    expect(screen.getByRole("alert")).toHaveFocus();
  });

  it("does not take focus from the block's textbox, and typing after it appears still lands there", async () => {
    // The 409 on the debounced save can land mid-sentence (AC-X15, 2.4.3).
    const props = {
      block: block(["Mine."]),
    };
    const notice = (
      <ConflictNotice
        label="Reasons"
        onKeepMine={vi.fn()}
        onUseLatest={vi.fn()}
      />
    );
    const { rerender } = render(<EditableBlock {...props} />);
    const box = screen.getByRole("textbox");
    box.focus();
    expect(box).toHaveFocus();
    rerender(<EditableBlock {...props} chip={notice} />);
    const alert = screen.getByRole("alert");
    expect(alert).not.toHaveFocus();
    expect(box).toHaveFocus();
    await userEvent.keyboard("abc");
    expect(box).toHaveFocus();
    expect(box.textContent).toContain("abc");
    // The notice is the next Tab stop after the textbox: its first button.
    await userEvent.tab();
    expect(
      screen.getByRole("button", { name: /^Keep my version/ })
    ).toHaveFocus();
  });

  it("does not take focus from a control outside the block either", () => {
    const view = render(<button type="button">Elsewhere</button>);
    screen.getByRole("button", { name: "Elsewhere" }).focus();
    view.rerender(
      <>
        <button type="button">Elsewhere</button>
        <EditableBlock
          block={block(["Mine."])}
          chip={
            <ConflictNotice
              label="Reasons"
              onKeepMine={vi.fn()}
              onUseLatest={vi.fn()}
            />
          }
        />
      </>
    );
    expect(screen.getByRole("button", { name: "Elsewhere" })).toHaveFocus();
  });

  it("Keep my version calls its handler and gives focus back to the block's text", async () => {
    const { onKeepMine, onUseLatest } = inBlock();
    await userEvent.click(
      screen.getByRole("button", { name: /^Keep my version/ })
    );
    expect(onKeepMine).toHaveBeenCalledTimes(1);
    expect(onUseLatest).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox")).toHaveFocus();
  });

  it("Use the latest calls its handler and gives focus back to the block's text", async () => {
    const { onKeepMine, onUseLatest } = inBlock();
    await userEvent.click(
      screen.getByRole("button", { name: /^Use the latest/ })
    );
    expect(onUseLatest).toHaveBeenCalledTimes(1);
    expect(onKeepMine).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox")).toHaveFocus();
  });

  it("works from the keyboard", async () => {
    const { onKeepMine } = inBlock();
    await userEvent.tab();
    expect(
      screen.getByRole("button", { name: /^Keep my version/ })
    ).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(onKeepMine).toHaveBeenCalledTimes(1);
  });

  it("has no axe violations beside a textbox", async () => {
    const { container } = render(
      <main>
        <h1>Decision</h1>
        <EditableBlock
          block={block(["Mine."])}
          chip={
            <ConflictNotice
              label="Reasons"
              onKeepMine={vi.fn()}
              onUseLatest={vi.fn()}
            />
          }
        />
      </main>
    );
    const violations = await scanWithAxe(container);
    expect(violations, describeViolations(violations)).toEqual([]);
  });
});

describe("Use the latest in the block", () => {
  it("keeps the judge's words while the server's differ, then draws the server's when the key changes", () => {
    const onServerValueChange = vi.fn();
    const { rerender } = render(
      <EditableBlock
        block={block(["Original."])}
        onServerValueChange={onServerValueChange}
        redrawKey={undefined}
      />
    );
    const box = screen.getByRole("textbox");
    // The judge's words.
    (box.firstElementChild?.firstChild as Text).data = "Mine.";
    // The server's words changed elsewhere: the box is left as it is and the owner is told.
    rerender(
      <EditableBlock
        block={block(["Theirs."])}
        onServerValueChange={onServerValueChange}
        redrawKey={undefined}
      />
    );
    expect(onServerValueChange).toHaveBeenCalledWith(["Theirs."]);
    expect(readParagraphs(box)).toEqual(["Mine."]);

    // The owner chose the latest.
    rerender(
      <EditableBlock
        block={block(["Theirs."])}
        onServerValueChange={onServerValueChange}
        redrawKey={1}
      />
    );
    expect(readParagraphs(box)).toEqual(["Theirs."]);
  });

  it("draws nothing for the key it starts with", () => {
    render(<EditableBlock block={block(["Words."])} redrawKey={3} />);
    expect(readParagraphs(screen.getByRole("textbox"))).toEqual(["Words."]);
  });
});
