import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, useRef, useState } from "react";
import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

const h = vi.hoisted(() => ({
  push: vi.fn(),
  announce: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: h.push }) }));
vi.mock("@/components/workspace/workspace-context", () => ({
  useWorkspace: () => ({ hearingId: "hearing-1" }),
}));
vi.mock("@/lib/announce", () => ({ announce: h.announce }));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: { href: string; children: ReactNode } & Record<string, unknown>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import {
  AddAnswerHost,
  answerProblem,
  leftMessage,
  saveFailureText,
} from "@/components/workspace/decision/add-answer-dialog";
import { ChecklistCard } from "@/components/workspace/decision/checklist-card";
import { DocumentView } from "@/components/workspace/decision/document-view";
import {
  AnswerNotStoredError,
  type DecisionAnswers,
  DictationContextProvider,
  type DictationContextValue,
} from "@/components/workspace/dictation/dictation-context";
import { useAddAnswer } from "@/lib/decision/add-answer-context";
import type { DecisionDocument } from "@/lib/decision/types";
import { LiveDraftError } from "@/lib/live-draft-errors";
import type {
  AvailableTemplate,
  TemplateFormField,
  TemplateValue,
} from "@/lib/templates-api";
import { toastStore } from "@/lib/toast";
import { describeViolations, scanWithAxe } from "../../a11y/axe-jsdom";
import { incompleteDocument } from "../../fixtures/decision-document";
import { waitForToastsToGo } from "../../toast-helpers";
import "../workspace/dom-matchers";

// DIAAT-541 (AC 3.2.3), decision-13b: the Add dialog. Each type of question through the control Details
// uses, what is checked, that Save saves once through the answers store and reads the document again,
// that a failed save keeps the value, where focus goes, and what is said. AC-X6, AC-X7, AC-X15, D24.

waitForToastsToGo();

Element.prototype.scrollIntoView ??= vi.fn();
Element.prototype.hasPointerCapture ??= vi.fn(() => false);
Element.prototype.releasePointerCapture ??= vi.fn();
Element.prototype.setPointerCapture ??= vi.fn();
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {
      // No-op for jsdom.
    }
    unobserve() {
      // No-op for jsdom.
    }
    disconnect() {
      // No-op for jsdom.
    }
  }
);

const OPTIONS = [
  { value: "a", label: "Alpha" },
  { value: "b", label: "Beta" },
];
const field = (
  tag: string,
  label: string,
  type: TemplateFormField["type"],
  more: Partial<TemplateFormField> = {}
): TemplateFormField => ({
  tag,
  label,
  type,
  required: true,
  options: type === "text" || type === "date" ? [] : OPTIONS,
  ...more,
});

const TEMPLATE: AvailableTemplate = {
  id: "t1",
  name: "Decision and reasons",
  service: null,
  fields: [
    field("Appellant", "Appellant name", "text"),
    field("HearingDate", "Date of hearing", "date"),
    field("Amount", "Amount", "number"),
    field("Party", "First party is the", "dropdown"),
    field("Costs", "Costs", "long_text", { required: false }),
    field("Agreed", "Agreed", "yes_no", { required: false }),
    field("Pick", "Pick some", "multi_select"),
    field("Issues", "Legal issues", "legal_issues", { required: false }),
    field("Judge", "Judge", "text", {
      required: false,
      prefill: "judge_name",
    }),
  ],
};

interface Setup {
  setAnswer: Mock<DecisionAnswers["setAnswer"]>;
  refresh: Mock<() => void>;
  /** What the read after a save reports: true when it answered. */
  refreshed: boolean;
}

let setup: Setup;

function answersFor(
  setAnswer: Setup["setAnswer"],
  values: Record<string, TemplateValue | undefined> = {}
): DecisionAnswers {
  return {
    template: TEMPLATE,
    values,
    yourDetailsHref: "/your-details",
    setAnswer,
  };
}

/** A copy of the document with `tag` answered: the box prints, the gap is gone. */
function answered(doc: DecisionDocument, ...tags: string[]): DecisionDocument {
  const next: DecisionDocument = structuredClone(doc);
  for (const tag of tags) {
    next.blocks[tag] = {
      ...next.blocks[tag],
      state: "filled",
      paragraphs: [{ text: "An answer" }],
    };
    next.gaps = next.gaps.filter((gap) => gap.tag !== tag);
  }
  next.progress = {
    ...next.progress,
    done: next.progress.done + tags.length,
  };
  return next;
}

/** A button for every tag, for the types the fixture document has no gap for. */
function OpenButton({ tag }: { tag: string }) {
  const { open } = useAddAnswer();
  return (
    <button
      type="button"
      data-add-answer="row"
      data-tag={tag}
      onClick={() => open(tag)}
    >
      {`Open ${tag}`}
    </button>
  );
}

function Harness({
  initial,
  after,
  answers,
  withProvider = true,
  extra,
}: {
  initial: DecisionDocument;
  /** What the document is after the save (what a refresh reads). */
  after: DecisionDocument;
  answers: DecisionAnswers | undefined;
  withProvider?: boolean;
  extra?: ReactNode;
}) {
  const [doc, setDoc] = useState(initial);
  const held = useRef(initial);
  const refresh = async () => {
    setup.refresh();
    if (!setup.refreshed) return false;
    held.current = after;
    setDoc(after);
    return true;
  };
  const body = (
    <AddAnswerHost latest={() => held.current} refresh={refresh}>
      <DocumentView document={doc} />
      <ChecklistCard document={doc} hearingId="hearing-1" />
      {extra}
    </AddAnswerHost>
  );
  return withProvider ? (
    <DictationContextProvider
      value={{ answers } as unknown as DictationContextValue}
    >
      {body}
    </DictationContextProvider>
  ) : (
    body
  );
}

const dialog = () => screen.findByRole("dialog");

function mount(
  options: {
    after?: DecisionDocument;
    answers?: DecisionAnswers | undefined;
    withProvider?: boolean;
    extra?: ReactNode;
  } = {}
) {
  const initial = incompleteDocument();
  const answers =
    "answers" in options ? options.answers : answersFor(setup.setAnswer);
  return render(
    <Harness
      initial={initial}
      after={options.after ?? answered(initial, "Appellant")}
      answers={answers}
      withProvider={options.withProvider}
      extra={options.extra}
    />
  );
}

const chip = (label: string) =>
  screen.getByRole("button", { name: new RegExp(`^\\[${label}\\]`) });

beforeEach(() => {
  h.push.mockReset();
  h.announce.mockReset();
  setup = {
    setAnswer: vi
      .fn<DecisionAnswers["setAnswer"]>()
      .mockResolvedValue(undefined),
    refresh: vi.fn<() => void>(),
    refreshed: true,
  };
});

describe("opening", () => {
  it("opens a dialog titled with the question, saying where the answer goes", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(chip("Appellant name"));
    const dlg = await dialog();
    expect(
      within(dlg).getByRole("heading", { name: "Appellant name" })
    ).toBeInTheDocument();
    expect(
      within(dlg).getByText(
        "This goes into the decision and the hearing details."
      )
    ).toBeInTheDocument();
    expect(h.push).not.toHaveBeenCalled();
    // The question has its own label: the same control as Details, in one column.
    expect(
      within(dlg).getByRole("textbox", { name: /Appellant name/ })
    ).toBeInTheDocument();
    expect(
      within(dlg).getByRole("button", { name: "Cancel" })
    ).toBeInTheDocument();
    expect(
      within(dlg).getByRole("button", { name: "Save" })
    ).toBeInTheDocument();
  });

  it("opens from a checklist row as well as from a chip", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(
      screen.getByRole("button", { name: "Add Appellant name" })
    );
    expect(await dialog()).toBeInTheDocument();
  });

  it("starts with the answer Details shows (Change on an answer that does not fit)", async () => {
    const user = userEvent.setup();
    mount({
      answers: answersFor(setup.setAnswer, { HearingDate: "not a date" }),
    });
    await user.click(
      screen.getByRole("button", { name: "Change Date of hearing" })
    );
    const input = await within(await dialog()).findByRole("textbox", {
      name: /Date of hearing/,
    });
    expect((input as HTMLInputElement).value).toBe("not a date");
  });

  it("sends a question the form does not ask to Details, as before", async () => {
    const user = userEvent.setup();
    mount({ extra: <OpenButton tag="NotAQuestion" /> });
    await user.click(screen.getByRole("button", { name: "Open NotAQuestion" }));
    expect(h.push).toHaveBeenCalledWith(
      "/hearing/hearing-1/details#f-NotAQuestion"
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("goes to Details when there is no dictation workspace around the tab", async () => {
    const user = userEvent.setup();
    mount({ withProvider: false });
    await user.click(chip("Appellant name"));
    expect(h.push).toHaveBeenCalledWith(
      "/hearing/hearing-1/details#f-Appellant"
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("goes to Details when no template is chosen", async () => {
    const user = userEvent.setup();
    mount({ answers: { ...answersFor(setup.setAnswer), template: null } });
    await user.click(chip("Appellant name"));
    expect(h.push).toHaveBeenCalledTimes(1);
  });
});

describe("each type of question, through the control Details uses", () => {
  const open = async (tag: string) => {
    const user = userEvent.setup();
    mount({ extra: <OpenButton tag={tag} /> });
    await user.click(screen.getByRole("button", { name: `Open ${tag}` }));
    return { user, dlg: await dialog() };
  };

  it("short text", async () => {
    const { user, dlg } = await open("Appellant");
    await user.type(
      within(dlg).getByRole("textbox", { name: /Appellant name/ }),
      "A. Example"
    );
    await user.click(within(dlg).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(setup.setAnswer).toHaveBeenCalledWith("Appellant", "A. Example")
    );
  });

  it("a number", async () => {
    const { user, dlg } = await open("Amount");
    await user.type(
      within(dlg).getByRole("textbox", { name: /Amount/ }),
      "12.50"
    );
    await user.click(within(dlg).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(setup.setAnswer).toHaveBeenCalledWith("Amount", "12.50")
    );
  });

  it("a date, typed as day, month and year, is saved as a date", async () => {
    const { user, dlg } = await open("HearingDate");
    await user.type(
      within(dlg).getByRole("textbox", { name: /Date of hearing/ }),
      "27/03/2026"
    );
    await user.click(within(dlg).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(setup.setAnswer).toHaveBeenCalledWith("HearingDate", "2026-03-27")
    );
  });

  it("a dropdown", async () => {
    const { user, dlg } = await open("Party");
    await user.click(
      within(dlg).getByRole("combobox", { name: /First party is the/ })
    );
    await user.click(await screen.findByRole("option", { name: "Beta" }));
    await user.click(within(dlg).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(setup.setAnswer).toHaveBeenCalledWith("Party", "b")
    );
  });

  it("long text keeps its lines, and an optional question marks itself so", async () => {
    const { user, dlg } = await open("Costs");
    expect(within(dlg).getByText("(optional)")).toBeInTheDocument();
    await user.type(
      within(dlg).getByRole("textbox", { name: /Costs/ }),
      "One{Enter}Two"
    );
    await user.click(within(dlg).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(setup.setAnswer).toHaveBeenCalledWith("Costs", "One\nTwo")
    );
  });

  it("yes or no", async () => {
    const { user, dlg } = await open("Agreed");
    await user.click(within(dlg).getByRole("radio", { name: "No" }));
    await user.click(within(dlg).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(setup.setAnswer).toHaveBeenCalledWith("Agreed", false)
    );
  });

  it("choose several", async () => {
    const { user, dlg } = await open("Pick");
    await user.click(within(dlg).getByRole("checkbox", { name: "Alpha" }));
    await user.click(within(dlg).getByRole("checkbox", { name: "Beta" }));
    await user.click(within(dlg).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(setup.setAnswer).toHaveBeenCalledWith("Pick", ["a", "b"])
    );
  });

  it("legal issues", async () => {
    const { user, dlg } = await open("Issues");
    await user.click(within(dlg).getByRole("checkbox", { name: "Beta" }));
    await user.click(within(dlg).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(setup.setAnswer).toHaveBeenCalledWith("Issues", ["b"])
    );
  });

  it("a question that starts with the judge's name says so and links to Your details", async () => {
    const { dlg } = await open("Judge");
    expect(
      within(dlg).getByText(/Filled in with your name/)
    ).toBeInTheDocument();
    expect(
      within(dlg).getByRole("link", { name: /Change how your name appears/ })
    ).toHaveAttribute("href", "/your-details");
  });
});

describe("what is checked (AC-X7)", () => {
  it("a required question left empty: a summary and a message, nothing saved, Save not disabled", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(chip("Appellant name"));
    const dlg = await dialog();
    const save = within(dlg).getByRole("button", { name: "Save" });
    await user.click(save);
    expect(await within(dlg).findByRole("alert")).toHaveTextContent(
      "Enter appellant name"
    );
    expect(
      within(dlg).getByRole("heading", { name: "There's a problem" })
    ).toBeInTheDocument();
    // The same words in the summary and beside the field.
    expect(within(dlg).getAllByText("Enter appellant name")).toHaveLength(2);
    expect(
      within(dlg).getByRole("textbox", { name: /Appellant name/ })
    ).toHaveAttribute("aria-invalid", "true");
    expect(setup.setAnswer).not.toHaveBeenCalled();
    expect(setup.refresh).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect((save as HTMLButtonElement).disabled).toBe(false);
    expect(save).not.toHaveAttribute("aria-disabled");
  });

  it("the summary takes focus, and its link goes to the field", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(chip("Appellant name"));
    const dlg = await dialog();
    await user.click(within(dlg).getByRole("button", { name: "Save" }));
    const summary = (
      await within(dlg).findByRole("heading", { name: "There's a problem" })
    ).parentElement as HTMLElement;
    await waitFor(() => expect(summary).toHaveFocus());
    await user.click(
      within(summary).getByRole("link", { name: "Enter appellant name" })
    );
    expect(
      within(dlg).getByRole("textbox", { name: /Appellant name/ })
    ).toHaveFocus();
  });

  it("a date that is not a date is told its format, and nothing is saved", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(
      screen.getByRole("button", { name: "Change Date of hearing" })
    );
    const dlg = await dialog();
    const input = within(dlg).getByRole("textbox", {
      name: /Date of hearing/,
    });
    await user.type(input, "next Tuesday");
    await user.click(within(dlg).getByRole("button", { name: "Save" }));
    expect(
      await within(dlg).findByRole("heading", { name: "There's a problem" })
    ).toBeInTheDocument();
    expect(
      within(dlg).getAllByText(/^Enter Date of hearing as DD\/MM\/YYYY/).length
    ).toBeGreaterThanOrEqual(2);
    expect(setup.setAnswer).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("an optional question left empty is allowed", async () => {
    const user = userEvent.setup();
    mount({ extra: <OpenButton tag="Costs" /> });
    await user.click(screen.getByRole("button", { name: "Open Costs" }));
    await user.click(
      within(await dialog()).getByRole("button", { name: "Save" })
    );
    await waitFor(() =>
      expect(setup.setAnswer).toHaveBeenCalledWith("Costs", undefined)
    );
  });

  it("the problem goes when the value is corrected", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(chip("Appellant name"));
    const dlg = await dialog();
    await user.click(within(dlg).getByRole("button", { name: "Save" }));
    await within(dlg).findByRole("heading", { name: "There's a problem" });
    await user.type(
      within(dlg).getByRole("textbox", { name: /Appellant name/ }),
      "A"
    );
    expect(
      within(dlg).queryByRole("heading", { name: "There's a problem" })
    ).toBeNull();
  });
});

describe("Save", () => {
  it("saves once through the answers store, reads the document again, closes and says what is left", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(chip("Appellant name"));
    const dlg = await dialog();
    await user.type(
      within(dlg).getByRole("textbox", { name: /Appellant name/ }),
      "A. Example"
    );
    await user.click(within(dlg).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(setup.setAnswer).toHaveBeenCalledTimes(1);
    expect(setup.setAnswer).toHaveBeenCalledWith("Appellant", "A. Example");
    expect(setup.refresh).toHaveBeenCalledTimes(1);
    // The chip and the row for it have gone; the others are still there (D24: it is on the page).
    expect(
      screen.queryByRole("button", { name: /^\[Appellant name\]/ })
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Add Appellant name" })
    ).toBeNull();
    expect(
      screen.getByRole("heading", { name: "2 things to finish" })
    ).toBeInTheDocument();
    // Polite announcement of the count, and the toast.
    expect(h.announce).toHaveBeenCalledWith("2 things left");
    expect(toastStore.getSnapshot().map((t) => String(t.message))).toContain(
      "Added to the decision and the hearing details"
    );
  });

  it("says that nothing is left when that was the last thing", async () => {
    const user = userEvent.setup();
    const initial = incompleteDocument();
    initial.gaps = initial.gaps.filter((gap) => gap.tag === "Appellant");
    const after = answered(initial, "Appellant");
    render(
      <Harness
        initial={initial}
        after={after}
        answers={answersFor(setup.setAnswer)}
      />
    );
    await user.click(chip("Appellant name"));
    await user.type(
      within(await dialog()).getByRole("textbox", { name: /Appellant name/ }),
      "A"
    );
    await user.click(
      within(await dialog()).getByRole("button", { name: "Save" })
    );
    await waitFor(() =>
      expect(h.announce).toHaveBeenCalledWith("Nothing left to finish")
    );
  });

  it("says '1 thing left' in the singular", () => {
    expect(leftMessage(1)).toBe("1 thing left");
    expect(leftMessage(3)).toBe("3 things left");
    expect(leftMessage(0)).toBe("Nothing left to finish");
  });

  it("is sent once when pressed twice while the write is out", async () => {
    const user = userEvent.setup();
    let finish: () => void = () => undefined;
    setup.setAnswer.mockImplementation(
      () => new Promise<void>((resolve) => (finish = resolve))
    );
    mount();
    await user.click(chip("Appellant name"));
    const dlg = await dialog();
    await user.type(
      within(dlg).getByRole("textbox", { name: /Appellant name/ }),
      "A"
    );
    const save = within(dlg).getByRole("button", { name: "Save" });
    await user.click(save);
    await user.click(save);
    expect(setup.setAnswer).toHaveBeenCalledTimes(1);
    expect(save).toHaveAttribute("aria-disabled", "true");
    // Said on the button and in a polite status region, so Cancel and Escape doing nothing is explained.
    expect(save).toHaveTextContent("Saving...");
    expect(within(dlg).getByRole("status")).toHaveTextContent("Saving...");
    // Escape does not hide a write that is still out.
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await act(async () => finish());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("says Save again, and nothing in the status region, when the write fails", async () => {
    const user = userEvent.setup();
    setup.setAnswer.mockRejectedValueOnce(
      new LiveDraftError("server", "x", 500)
    );
    mount();
    await user.click(chip("Appellant name"));
    const dlg = await dialog();
    await user.type(
      within(dlg).getByRole("textbox", { name: /Appellant name/ }),
      "A"
    );
    await user.click(within(dlg).getByRole("button", { name: "Save" }));
    await within(dlg).findByRole("alert");
    expect(
      within(dlg).getByRole("button", { name: "Save" })
    ).toBeInTheDocument();
    expect(within(dlg).getByRole("status")).toHaveTextContent("");
  });

  it("keeps Cancel and Save outside the body that scrolls, so a tall question never hides them", async () => {
    const user = userEvent.setup();
    mount({ extra: <OpenButton tag="Issues" /> });
    await user.click(screen.getByRole("button", { name: "Open Issues" }));
    const dlg = await dialog();
    const body = dlg.querySelector("[data-dlg-part=body]") as HTMLElement;
    const footer = dlg.querySelector("[data-dlg-part=footer]") as HTMLElement;
    expect(body).not.toBeNull();
    expect(footer).not.toBeNull();
    expect(body.contains(footer)).toBe(false);
    expect(
      body.contains(within(dlg).getByRole("checkbox", { name: "Beta" }))
    ).toBe(true);
    expect(
      footer.contains(within(dlg).getByRole("button", { name: "Save" }))
    ).toBe(true);
    expect(
      footer.contains(within(dlg).getByRole("button", { name: "Cancel" }))
    ).toBe(true);
    // Still one form: Save in the footer submits what is in the body.
    await user.click(within(dlg).getByRole("checkbox", { name: "Beta" }));
    await user.click(within(dlg).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(setup.setAnswer).toHaveBeenCalledWith("Issues", ["b"])
    );
  });

  it("says the count only when the read after the save answered; otherwise that the checklist could not be updated", async () => {
    const user = userEvent.setup();
    setup.refreshed = false;
    mount();
    await user.click(chip("Appellant name"));
    const dlg = await dialog();
    await user.type(
      within(dlg).getByRole("textbox", { name: /Appellant name/ }),
      "A"
    );
    await user.click(within(dlg).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(h.announce).toHaveBeenCalledTimes(1);
    expect(h.announce).toHaveBeenCalledWith(
      "Answer saved. The checklist could not be updated."
    );
    expect(h.announce).not.toHaveBeenCalledWith(expect.stringMatching(/left/));
  });
});

describe("a save that fails (AC-X15, D24)", () => {
  it("keeps the dialog open with the value in it and a message that stays", async () => {
    const user = userEvent.setup();
    setup.setAnswer.mockRejectedValueOnce(
      new LiveDraftError("network", "Failed to fetch")
    );
    mount();
    await user.click(chip("Appellant name"));
    const dlg = await dialog();
    await user.type(
      within(dlg).getByRole("textbox", { name: /Appellant name/ }),
      "A. Example"
    );
    await user.click(within(dlg).getByRole("button", { name: "Save" }));
    const failed = await within(dlg).findByRole("alert");
    expect(failed).toHaveTextContent(/connection was lost/);
    expect(failed).toHaveTextContent(/still here/);
    expect(
      (
        within(dlg).getByRole("textbox", {
          name: /Appellant name/,
        }) as HTMLInputElement
      ).value
    ).toBe("A. Example");
    expect(setup.refresh).not.toHaveBeenCalled();
    expect(toastStore.getSnapshot()).toHaveLength(0);
    expect(h.announce).not.toHaveBeenCalled();
    // And Save tries again, with the same value, and then it works.
    await user.click(within(dlg).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(setup.setAnswer).toHaveBeenCalledTimes(2);
    expect(setup.setAnswer).toHaveBeenLastCalledWith("Appellant", "A. Example");
  });

  it("an answer that was not written (an earlier draft waits): the dialog stays, no toast, no count, nothing read", async () => {
    const user = userEvent.setup();
    setup.setAnswer.mockRejectedValueOnce(
      new AnswerNotStoredError("restore_pending")
    );
    mount();
    await user.click(chip("Appellant name"));
    const dlg = await dialog();
    await user.type(
      within(dlg).getByRole("textbox", { name: /Appellant name/ }),
      "A. Example"
    );
    await user.click(within(dlg).getByRole("button", { name: "Save" }));
    expect(await within(dlg).findByRole("alert")).toHaveTextContent(
      /Restore or discard your earlier draft first, then choose Save/
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(setup.refresh).not.toHaveBeenCalled();
    expect(toastStore.getSnapshot()).toHaveLength(0);
    expect(h.announce).not.toHaveBeenCalled();
  });

  it("words each kind of failure for what the judge can do", () => {
    expect(
      saveFailureText(new AnswerNotStoredError("restore_pending"))
    ).toMatch(/Restore or discard your earlier draft first, then choose Save/);
    expect(saveFailureText(new AnswerNotStoredError("checking"))).toMatch(
      /still being looked for/
    );
    expect(saveFailureText(new AnswerNotStoredError("stopped"))).toMatch(
      /submitted/
    );
    expect(saveFailureText(new LiveDraftError("auth", "x", 401))).toMatch(
      /signed out/
    );
    expect(saveFailureText(new LiveDraftError("server", "x", 500))).toMatch(
      /could not be saved/
    );
    expect(saveFailureText(new LiveDraftError("server", "x", 413))).toMatch(
      /too long/
    );
    expect(saveFailureText(new TypeError("Failed to fetch"))).toMatch(
      /connection/
    );
  });

  it("clears the message when Save is pressed again", async () => {
    const user = userEvent.setup();
    let release: () => void = () => undefined;
    setup.setAnswer
      .mockRejectedValueOnce(new LiveDraftError("server", "x", 500))
      .mockImplementationOnce(
        () => new Promise<void>((resolve) => (release = resolve))
      );
    mount();
    await user.click(chip("Appellant name"));
    const dlg = await dialog();
    await user.type(
      within(dlg).getByRole("textbox", { name: /Appellant name/ }),
      "A"
    );
    await user.click(within(dlg).getByRole("button", { name: "Save" }));
    await within(dlg).findByRole("alert");
    await user.click(within(dlg).getByRole("button", { name: "Save" }));
    expect(within(dlg).queryByRole("alert")).toBeNull();
    await act(async () => release());
  });
});

describe("focus (area-4: it returns to what opened the dialog)", () => {
  it("Cancel returns it to the chip that opened the dialog", async () => {
    const user = userEvent.setup();
    mount();
    const opener = chip("Appellant name");
    await user.click(opener);
    await user.click(
      within(await dialog()).getByRole("button", { name: "Cancel" })
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(opener).toHaveFocus());
    expect(setup.setAnswer).not.toHaveBeenCalled();
  });

  it("Escape returns it to the checklist button that opened the dialog", async () => {
    const user = userEvent.setup();
    mount();
    const opener = screen.getByRole("button", { name: "Add Appellant name" });
    await user.click(opener);
    await dialog();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it("a saved chip is gone: focus goes to the next chip", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(chip("Appellant name"));
    const dlg = await dialog();
    await user.type(
      within(dlg).getByRole("textbox", { name: /Appellant name/ }),
      "A"
    );
    await user.click(within(dlg).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(chip("Date of hearing")).toHaveFocus());
  });

  it("a saved checklist row is gone: focus goes to the next row", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(
      screen.getByRole("button", { name: "Add Appellant name" })
    );
    const dlg = await dialog();
    await user.type(
      within(dlg).getByRole("textbox", { name: /Appellant name/ }),
      "A"
    );
    await user.click(within(dlg).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Change Date of hearing" })
      ).toHaveFocus()
    );
  });

  it("with no Add button left after it, focus goes to the checklist heading", async () => {
    const user = userEvent.setup();
    const initial = incompleteDocument();
    mount({ after: answered(initial, "HearingDate") });
    await user.click(
      screen.getByRole("button", { name: "Change Date of hearing" })
    );
    const dlg = await dialog();
    await user.type(
      within(dlg).getByRole("textbox", { name: /Date of hearing/ }),
      "27/03/2026"
    );
    await user.click(within(dlg).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: "2 things to finish" })
      ).toHaveFocus()
    );
  });

  it("is operable from the keyboard alone", async () => {
    const user = userEvent.setup();
    mount();
    chip("Appellant name").focus();
    await user.keyboard("{Enter}");
    const dlg = await dialog();
    const input = within(dlg).getByRole("textbox", { name: /Appellant name/ });
    await waitFor(() =>
      expect(dlg.contains(document.activeElement)).toBe(true)
    );
    input.focus();
    await user.keyboard("A{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(setup.setAnswer).toHaveBeenCalledWith("Appellant", "A");
  });
});

describe("answerProblem", () => {
  it("uses the words of Details for each problem", () => {
    expect(answerProblem(field("A", "Case number", "text"), "")).toBe(
      "Enter case number"
    );
    expect(answerProblem(field("A", "Party", "dropdown"), undefined)).toBe(
      "Select party"
    );
    expect(answerProblem(field("A", "Pick", "multi_select"), [])).toBe(
      "Select pick"
    );
    expect(answerProblem(field("A", "Seen on", "date"), "tomorrow")).toMatch(
      /^Enter Seen on as DD\/MM\/YYYY/
    );
    expect(
      answerProblem(field("A", "Seen on", "date"), "2026-03-27")
    ).toBeNull();
    expect(
      answerProblem(field("A", "Note", "text", { required: false }), "")
    ).toBeNull();
    expect(answerProblem(field("A", "Agreed", "yes_no"), false)).toBeNull();
  });
});

describe("accessibility", () => {
  it("the open dialog has no axe violations, with and without a problem", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(chip("Appellant name"));
    const dlg = await dialog();
    {
      const violations = await scanWithAxe(dlg as HTMLElement);
      expect(describeViolations(violations)).toBe("no violations");
    }
    await user.click(within(dlg).getByRole("button", { name: "Save" }));
    await within(dlg).findByRole("heading", { name: "There's a problem" });
    {
      const violations = await scanWithAxe(dlg as HTMLElement);
      expect(describeViolations(violations)).toBe("no violations");
    }
  });
});
