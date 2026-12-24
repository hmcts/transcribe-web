import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MyNotes } from "@/components/workspace/dictation/my-notes";

// DIAAT-547, workspace-13: My notes is the live rich-text editor, under a heading, with the live
// toolbar and text box names (AC-X6: a button's name starts with its visible text).

vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({
    currentTranscription: null,
    transcriptionJobs: [],
  }),
}));

function renderNotes(onChange = vi.fn()) {
  return render(
    <MyNotes
      editorKey={0}
      content="<p>Points to cover</p>"
      onChange={onChange}
      onCitationClick={vi.fn()}
    />
  );
}

describe("MyNotes", () => {
  it("has a My notes heading", () => {
    renderNotes();
    expect(
      screen.getByRole("heading", { level: 2, name: "My notes" })
    ).toBeTruthy();
  });

  it("offers undo, redo, bold, italic, lists and heading in a named toolbar", async () => {
    renderNotes();
    const toolbar = await screen.findByRole("toolbar", {
      name: "Notes formatting toolbar",
    });
    for (const name of [
      "Undo",
      "Redo",
      "Bold",
      "Italic",
      "Bullet List",
      "Numbered List",
      "Heading",
    ]) {
      expect(
        toolbar.querySelector(`button[aria-label="${name}"]`),
        name
      ).not.toBeNull();
    }
  });

  it("has a multi-line text box with the notes in it", async () => {
    renderNotes();
    const box = await screen.findByRole("textbox", { name: "Notes editor" });
    expect(box.getAttribute("aria-multiline")).toBe("true");
    expect(box.textContent).toBe("Points to cover");
  });

  it("does not say the notes are private: they are printed after the last section", () => {
    renderNotes();
    expect(document.body.textContent).not.toMatch(/private/i);
  });
});
