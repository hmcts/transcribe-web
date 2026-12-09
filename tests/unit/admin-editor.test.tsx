import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AdminEditor } from "@/components/editor/admin-editor";

// ProseMirror scrolls the cursor into view after focusing, measuring text with Range
// layout that jsdom does not have.
beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});
afterAll(() => {
  Reflect.deleteProperty(Range.prototype, "getClientRects");
  Reflect.deleteProperty(Range.prototype, "getBoundingClientRect");
});

/** The editor as the admin page holds it: what it reports comes back as its value. */
function Field({
  initial,
  onChange,
}: {
  initial: string;
  onChange: (markdown: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <AdminEditor
      value={value}
      onChange={(markdown) => {
        onChange(markdown);
        setValue(markdown);
      }}
    />
  );
}

const FORMATS = [
  "Heading 1 (Bold)",
  "Heading 2 (Underline)",
  "Heading 3 (Italics)",
  "Ordered list (a, i)",
  "Citation (underline)",
  "Quotation (Block quote)",
];

const button = (name: string) =>
  screen.getByRole("button", { name }) as HTMLButtonElement;

const pressed = () =>
  FORMATS.filter(
    (name) => button(name).getAttribute("aria-pressed") === "true"
  );

const selectAll = (box: HTMLElement) =>
  fireEvent.keyDown(box, { key: "a", ctrlKey: true });

describe("The admin editor", () => {
  it("offers undo, redo and the formats in one toolbar, with nothing pressed and nothing to undo or redo", async () => {
    const onChange = vi.fn();
    render(<Field initial="Some text" onChange={onChange} />);

    const toolbar = await screen.findByRole("toolbar", {
      name: "Text formatting toolbar",
    });
    expect(
      within(toolbar)
        .getAllByRole("button")
        .map((b) => b.getAttribute("aria-label"))
    ).toEqual(["Undo", "Redo", ...FORMATS]);
    expect(screen.getByRole("textbox").textContent).toBe("Some text");
    expect(pressed()).toEqual([]);
    expect(button("Undo").disabled).toBe(true);
    expect(button("Redo").disabled).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each([
    ["Heading 1 (Bold)", "# Some text"],
    ["Heading 2 (Underline)", "## Some text"],
    ["Heading 3 (Italics)", "### Some text"],
    ["Ordered list (a, i)", "1. Some text"],
    ["Quotation (Block quote)", "> Some text"],
  ])("%s formats the paragraph as %j, shows itself pressed, and a second press undoes it", async (name, markdown) => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<Field initial="Some text" onChange={onChange} />);
    await screen.findByRole("textbox");

    await user.click(button(name));
    expect(onChange.mock.calls).toEqual([[markdown]]);
    expect(pressed()).toEqual([name]);

    await user.click(button(name));
    expect(onChange).toHaveBeenLastCalledWith("Some text");
    expect(pressed()).toEqual([]);
  });

  it("underlines the selected text as a citation, written as <u> in the markdown", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<Field initial="Some text" onChange={onChange} />);
    selectAll(await screen.findByRole("textbox"));

    await user.click(button("Citation (underline)"));
    expect(onChange.mock.calls).toEqual([["<u>Some text</u>"]]);
    expect(pressed()).toEqual(["Citation (underline)"]);

    await user.click(button("Citation (underline)"));
    expect(onChange).toHaveBeenLastCalledWith("Some text");
    expect(pressed()).toEqual([]);
  });

  it("presses only the button of the heading level the text has", async () => {
    const user = userEvent.setup();
    render(<Field initial="# Some text" onChange={vi.fn()} />);
    await screen.findByRole("textbox");
    expect(pressed()).toEqual(["Heading 1 (Bold)"]);

    await user.click(button("Heading 3 (Italics)"));
    expect(pressed()).toEqual(["Heading 3 (Italics)"]);
  });

  it("undoes and redoes a change, offering each only when there is one to undo or redo", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<Field initial="Some text" onChange={onChange} />);
    await screen.findByRole("textbox");

    await user.click(button("Heading 2 (Underline)"));
    expect(button("Undo").disabled).toBe(false);
    expect(button("Redo").disabled).toBe(true);

    await user.click(button("Undo"));
    expect(onChange).toHaveBeenLastCalledWith("Some text");
    expect(screen.getByRole("textbox").querySelector("h2")).toBeNull();
    expect(button("Undo").disabled).toBe(true);
    expect(button("Redo").disabled).toBe(false);

    await user.click(button("Redo"));
    expect(onChange).toHaveBeenLastCalledWith("## Some text");
    expect(button("Undo").disabled).toBe(false);
    expect(button("Redo").disabled).toBe(true);
  });

  it("shows a new value given from outside in place of its content", async () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <AdminEditor value="First text" onChange={onChange} />
    );
    const box = await screen.findByRole("textbox");

    rerender(<AdminEditor value="## Second text" onChange={onChange} />);

    await waitFor(() => expect(box.textContent).toBe("Second text"));
    expect(
      within(box).getByRole("heading", { level: 2, name: "Second text" })
    ).toBeTruthy();
  });

  it("reports each change once, leaving its content alone when that markdown comes back as its value", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<Field initial="Some text" onChange={onChange} />);
    await screen.findByRole("textbox");

    await user.click(button("Heading 1 (Bold)"));
    await user.click(button("Heading 2 (Underline)"));

    expect(onChange.mock.calls).toEqual([["# Some text"], ["## Some text"]]);
    expect(pressed()).toEqual(["Heading 2 (Underline)"]);
  });

  it("puts the cursor in the text when anywhere in its area is clicked", async () => {
    const user = userEvent.setup();
    render(<AdminEditor value="Some text" onChange={vi.fn()} />);
    const box = await screen.findByRole("textbox");
    expect(document.activeElement).not.toBe(box);

    await user.click(box.parentElement as HTMLElement);

    await waitFor(() => expect(document.activeElement).toBe(box));
  });

  it("copies the selection as markdown", async () => {
    render(
      <AdminEditor value={"## Title\n\nBody <u>cited</u>"} onChange={vi.fn()} />
    );
    const box = await screen.findByRole("textbox");
    selectAll(box);

    const copied: Record<string, string> = {};
    fireEvent.copy(box, {
      clipboardData: {
        setData: (type: string, text: string) => {
          copied[type] = text;
        },
        clearData: () => undefined,
      },
    });

    expect(copied["text/plain"]).toBe("## Title\n\nBody <u>cited</u>");
  });

  it("formats pasted markdown", async () => {
    const onChange = vi.fn();
    render(<Field initial="Some text" onChange={onChange} />);
    const box = await screen.findByRole("textbox");
    selectAll(box);

    fireEvent.paste(box, {
      clipboardData: {
        getData: (type: string) =>
          type === "text/plain" ? "### Pasted\n\n1. First point" : "",
      },
    });

    expect(onChange).toHaveBeenLastCalledWith("### Pasted\n\n1. First point");
    expect(
      within(box).getByRole("heading", { level: 3, name: "Pasted" })
    ).toBeTruthy();
    expect(within(box).getByRole("listitem").textContent).toBe("First point");
  });

  it("keeps headings to the three levels its toolbar offers", async () => {
    render(<AdminEditor value="#### Too deep" onChange={vi.fn()} />);
    const box = await screen.findByRole("textbox");

    expect(within(box).queryByRole("heading")).toBeNull();
    expect(box.textContent).toBe("Too deep");
  });

  it("does not submit a form it sits in when a toolbar button is pressed", async () => {
    const onChange = vi.fn();
    const submit = vi.fn((event: React.FormEvent) => event.preventDefault());
    const user = userEvent.setup();
    render(
      <form onSubmit={submit}>
        <Field initial="Some text" onChange={onChange} />
      </form>
    );
    await screen.findByRole("textbox");

    await user.click(button("Heading 1 (Bold)"));

    expect(onChange).toHaveBeenCalledWith("# Some text");
    expect(submit).not.toHaveBeenCalled();
  });
});
