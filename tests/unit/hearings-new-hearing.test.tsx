import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  expectAccessibleNames,
  expectNoDuplicateIds,
  expectOneH1,
} from "../a11y/structure";

// DIAAT-560a, D30, D41: New hearing. The page around the hearing entity: what it offers, what it
// asks, that the hearing is made first, where it goes next, and who sees it.

// ─── mocks ────────────────────────────────────────────────────────────────────

let flags = new Set<string>([
  "redesign_hearings",
  "redesign_new_hearing",
  "hearing_records",
  "hearing_workspace",
]);
let flagsRead = true;
let dictationEnabled = true;
vi.mock("@/providers/runtime-flags", () => ({
  useRedesignFlag: (name: string) => flags.has(name),
  useFlagsRead: () => flagsRead,
  useDictationEnabled: () => dictationEnabled,
}));

let permissions = new Set<string>([
  "hearing.own",
  "dictation.use",
  "recording.own",
]);
vi.mock("@/providers/access", () => ({
  useAccess: () => ({ can: (p: string) => permissions.has(p) }),
}));

let hasHearingRecordings = true;
let columnTitle = "Title";
let example = "";
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => ({
    current: { code: "iac", name: "Immigration and Asylum Chamber" },
    hasHearingRecordings,
    wording: (key: string) =>
      key === "records.column_title" ? columnTitle : key,
    settings: { caseReferenceExample: example },
  }),
}));

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
    [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const api = vi.hoisted(() => ({ fetchAvailableTemplates: vi.fn() }));
vi.mock("@/lib/templates-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/templates-api")>()),
  fetchAvailableTemplates: api.fetchAvailableTemplates,
}));

import { NewHearingGate } from "@/components/hearings/new-hearing/new-hearing-gate";
import { NewHearingPage } from "@/components/hearings/new-hearing/new-hearing-page";
import type { HearingStarter } from "@/lib/hearings/hearing-start";
import { readLastTemplate } from "@/lib/hearings/last-template";
import { todayInLondon } from "@/lib/recording/hearing-date";
import {
  type AvailableTemplate,
  TemplateRefusedError,
} from "@/lib/templates-api";
import { toastStore } from "@/lib/toast";

// ─── fixtures ─────────────────────────────────────────────────────────────────

const field = (tag: string) =>
  ({ tag, label: tag, type: "text", required: false, options: [] }) as never;

const ASYLUM: AvailableTemplate = {
  id: "t-asylum",
  name: "Asylum decision",
  service: "Immigration",
  fields: [field("a"), field("b"), field("c")],
  sections: [
    { tag: "r", label: "Reasons" },
    { tag: "f", label: "Findings of Fact" },
  ],
  stage: "live",
};
const TRIAL: AvailableTemplate = {
  id: "t-trial",
  name: "Trial decision",
  service: null,
  fields: [field("a")],
  stage: "test",
};
const TEMPLATES = [ASYLUM, TRIAL];

let starter: ReturnType<typeof vi.fn> & HearingStarter;

beforeEach(() => {
  flags = new Set([
    "redesign_hearings",
    "redesign_new_hearing",
    "hearing_records",
    "hearing_workspace",
  ]);
  flagsRead = true;
  dictationEnabled = true;
  permissions = new Set(["hearing.own", "dictation.use", "recording.own"]);
  hasHearingRecordings = true;
  columnTitle = "Title";
  example = "";
  push.mockReset();
  api.fetchAvailableTemplates.mockReset();
  api.fetchAvailableTemplates.mockResolvedValue(TEMPLATES);
  starter = vi.fn().mockResolvedValue({ hearingId: "h-new" }) as never;
  toastStore.reset();
  window.localStorage.clear();
  document.title = "New hearing";
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  // user-event's arrow keys in a radio group read `CSS.escape`, which jsdom does not have.
  if (!window.CSS?.escape) {
    Object.defineProperty(window, "CSS", {
      configurable: true,
      value: { escape: (text: string) => text },
    });
  }
});
afterEach(() => vi.restoreAllMocks());

async function show(
  props: { initialMode?: "dictate" | "upload" | "later" } = {}
) {
  const view = render(<NewHearingPage starter={starter} {...props} />);
  await screen.findByRole("group", { name: "1. Which template?" });
  return view;
}

const radios = (group: string) =>
  within(screen.getByRole("group", { name: group })).queryAllByRole("radio");
const radioNames = (group: string) =>
  radios(group).map((r) =>
    (
      document.getElementById(r.getAttribute("aria-labelledby") ?? "")
        ?.textContent ?? ""
    ).trim()
  );
const submit = () =>
  screen.getByRole("button", { name: /start dictating|continue to/i });
const typeReference = async (text: string) => {
  await userEvent.type(
    screen.getByLabelText(/^(case reference|appeal number)/i),
    text
  );
};

// ─── the page ─────────────────────────────────────────────────────────────────

// The date is sent as null when cleared, so its label says it is optional (AC-X7).
const HEARING_DATE = "Hearing date (optional)";

describe("New hearing: what it shows", () => {
  it("has the breadcrumb, the heading, the intro and three fieldsets", async () => {
    const { container } = await show();
    expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Hearings" }).getAttribute("href")
    ).toBe("/hearings");
    expect(
      screen.getByRole("heading", { level: 1, name: "New hearing" })
    ).toBeTruthy();
    expect(
      screen.getByText(
        /Choose a template and give two details\. You can answer the rest of the template.s questions while you work\./
      )
    ).toBeTruthy();
    for (const legend of [
      "1. Which template?",
      "2. How do you want to start?",
      "3. Case details",
    ]) {
      expect(screen.getByRole("group", { name: legend })).toBeTruthy();
    }
    expect(
      screen.getByText(
        "Your administrator manages these in Manage → Templates."
      )
    ).toBeTruthy();
    expectOneH1(container);
    expectNoDuplicateIds(container);
    expectAccessibleNames(container);
  });

  it("offers the templates the API sends, with their description, and no others", async () => {
    await show();
    expect(radioNames("1. Which template?")).toEqual([
      "Asylum decision",
      "Trial decision Test",
    ]);
    const asylum = screen.getByRole("radio", { name: /Asylum decision/ });
    expect(asylum.getAttribute("aria-describedby")).toBeTruthy();
    expect(
      document.getElementById(asylum.getAttribute("aria-describedby") ?? "")
        ?.textContent
    ).toBe("Immigration. 3 questions · dictate reasons, findings of fact.");
    // No service, no sections, one question.
    const trial = screen.getByRole("radio", { name: /Trial decision/ });
    expect(
      document.getElementById(trial.getAttribute("aria-describedby") ?? "")
        ?.textContent
    ).toBe("1 question.");
  });

  it("labels a template Test only when the API says it is in test", async () => {
    await show();
    expect(screen.getAllByText("Test")).toHaveLength(1);
    expect(
      within(
        document.getElementById(
          screen
            .getByRole("radio", { name: /Trial decision/ })
            .getAttribute("aria-labelledby") ?? ""
        ) as HTMLElement
      ).getByText("Test")
    ).toBeTruthy();
  });

  it("selects the first template when none was used before, and shows no Last used badge", async () => {
    await show();
    expect(
      (
        screen.getByRole("radio", {
          name: /Asylum decision/,
        }) as HTMLInputElement
      ).checked
    ).toBe(true);
    expect(screen.queryByText("Last used")).toBeNull();
  });

  it("preselects the last used template for this jurisdiction and badges it", async () => {
    window.localStorage.setItem("bn:last-template:iac", "t-trial");
    await show();
    expect(
      (
        screen.getByRole("radio", {
          name: /Trial decision/,
        }) as HTMLInputElement
      ).checked
    ).toBe(true);
    expect(screen.getByText("Last used")).toBeTruthy();
  });

  it("ignores a remembered template that is no longer offered", async () => {
    window.localStorage.setItem("bn:last-template:iac", "t-gone");
    await show();
    expect(
      (
        screen.getByRole("radio", {
          name: /Asylum decision/,
        }) as HTMLInputElement
      ).checked
    ).toBe(true);
    expect(screen.queryByText("Last used")).toBeNull();
  });

  it("keeps a template the judge picks over the remembered one", async () => {
    window.localStorage.setItem("bn:last-template:iac", "t-trial");
    await show();
    await userEvent.click(
      screen.getByRole("radio", { name: /Asylum decision/ })
    );
    expect(
      (
        screen.getByRole("radio", {
          name: /Asylum decision/,
        }) as HTMLInputElement
      ).checked
    ).toBe(true);
  });

  it("marks the hearing date optional", async () => {
    await show();
    expect(screen.getByLabelText(HEARING_DATE)).toBeTruthy();
  });

  it("defaults the hearing date to today in London", async () => {
    await show();
    expect(
      (screen.getByLabelText(HEARING_DATE) as HTMLInputElement).value
    ).toBe(todayInLondon());
  });

  it("reads the reference label from the jurisdiction, with its example", async () => {
    columnTitle = "Appeal number";
    example = "PA/12345/2026";
    await show();
    expect(screen.getByLabelText(/^Appeal number/)).toBeTruthy();
    expect(screen.getByText("For example PA/12345/2026")).toBeTruthy();
  });

  it("says as it appears on the case when the jurisdiction gives no example", async () => {
    await show();
    expect(screen.getByText("As it appears on the case")).toBeTruthy();
    const input = screen.getByLabelText(/^Case reference/) as HTMLInputElement;
    expect(input.getAttribute("autocomplete")).toBe("off");
    expect(input.getAttribute("aria-required")).toBe("true");
  });

  it("waits for the templates, and offers a retry when they cannot be loaded", async () => {
    api.fetchAvailableTemplates.mockRejectedValueOnce(new Error("down"));
    render(<NewHearingPage starter={starter} />);
    expect(
      await screen.findByText(/couldn.t load the templates/i)
    ).toBeTruthy();
    expect(
      screen.queryByRole("group", { name: "1. Which template?" })
    ).toBeNull();
    // Not "no templates": No template is not offered on a failure.
    expect(screen.queryByText("No template")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("group", { name: "1. Which template?" })
    ).toBeTruthy();
    expect(api.fetchAvailableTemplates).toHaveBeenCalledTimes(2);
  });
});

describe("New hearing: No template", () => {
  it("is not offered while the jurisdiction has templates (until the workspace says it can open one)", async () => {
    await show();
    expect(screen.queryByRole("radio", { name: /No template/ })).toBeNull();
  });

  it("is offered, and selected, in a jurisdiction with no templates", async () => {
    api.fetchAvailableTemplates.mockResolvedValue([]);
    await show();
    const none = screen.getByRole("radio", { name: /No template/ });
    expect((none as HTMLInputElement).checked).toBe(true);
    expect(
      screen.getByText("Dictate, then copy the text into your own document.")
    ).toBeTruthy();
  });

  it("is offered when the API has no templates at all (404)", async () => {
    api.fetchAvailableTemplates.mockRejectedValue(
      new TemplateRefusedError("Not Found", [], 404)
    );
    await show();
    expect(screen.getByRole("radio", { name: /No template/ })).toBeTruthy();
  });

  it("creates the hearing with no template and forgets the remembered one", async () => {
    window.localStorage.setItem("bn:last-template:iac", "t-asylum");
    api.fetchAvailableTemplates.mockResolvedValue([]);
    await show();
    await typeReference("AB/1");
    await userEvent.click(submit());
    await waitFor(() => expect(starter).toHaveBeenCalled());
    expect(starter.mock.calls[0][0].templateId).toBeNull();
    expect(readLastTemplate("iac")).toBeNull();
  });
});

describe("New hearing: how to start", () => {
  it("offers all three ways, dictate first and selected, with their words", async () => {
    await show();
    expect(radioNames("2. How do you want to start?")).toEqual([
      "Dictate now",
      "Upload the recording",
      "Answer the questions first",
    ]);
    expect(
      (screen.getByRole("radio", { name: "Dictate now" }) as HTMLInputElement)
        .checked
    ).toBe(true);
    expect(
      screen.getByText("Speak your notes. You can add the recording later.")
    ).toBeTruthy();
    expect(
      screen.getByText("Get a transcript first, then dictate.")
    ).toBeTruthy();
    expect(
      screen.getByText("Open the template's questions in Details.")
    ).toBeTruthy();
  });

  it("hides Dictate now and Answer the questions first with dictation switched off", async () => {
    dictationEnabled = false;
    await show();
    expect(radioNames("2. How do you want to start?")).toEqual([
      "Upload the recording",
    ]);
    // The only mode left is the one that is selected.
    expect(
      (
        screen.getByRole("radio", {
          name: "Upload the recording",
        }) as HTMLInputElement
      ).checked
    ).toBe(true);
    expect(submit().textContent).toContain("Continue to upload");
  });

  it("hides the dictation ways from a role without dictation.use", async () => {
    permissions = new Set(["hearing.own", "recording.own"]);
    await show();
    expect(radioNames("2. How do you want to start?")).toEqual([
      "Upload the recording",
    ]);
  });

  it("hides Upload the recording where recordings are not used", async () => {
    hasHearingRecordings = false;
    await show();
    expect(radioNames("2. How do you want to start?")).toEqual([
      "Dictate now",
      "Answer the questions first",
    ]);
  });

  it("says why instead of showing an empty form when no way to start applies", async () => {
    dictationEnabled = false;
    hasHearingRecordings = false;
    render(<NewHearingPage starter={starter} />);
    expect(
      await screen.findByText("You can't start a hearing here.")
    ).toBeTruthy();
    expect(
      screen.getByText(
        /Dictation is switched off at the moment\. Recordings aren't used in Immigration and Asylum Chamber\./
      )
    ).toBeTruthy();
    expect(
      screen.queryByRole("group", { name: "1. Which template?" })
    ).toBeNull();
    expect(
      screen
        .getByRole("link", { name: "Back to Hearings" })
        .getAttribute("href")
    ).toBe("/hearings");
  });

  it("preselects the way the address names", async () => {
    await show({ initialMode: "later" });
    expect(
      (
        screen.getByRole("radio", {
          name: "Answer the questions first",
        }) as HTMLInputElement
      ).checked
    ).toBe(true);
    expect(submit().textContent).toContain("Continue to questions");
  });

  it("falls back to the first way that applies when the named one does not", async () => {
    dictationEnabled = false;
    await show({ initialMode: "later" });
    expect(
      (
        screen.getByRole("radio", {
          name: "Upload the recording",
        }) as HTMLInputElement
      ).checked
    ).toBe(true);
  });

  it("changes the primary button's words with the way to start", async () => {
    await show();
    expect(submit().textContent).toContain("Start dictating");
    await userEvent.click(
      screen.getByRole("radio", { name: "Upload the recording" })
    );
    expect(
      screen.getByRole("button", { name: "Continue to upload" })
    ).toBeTruthy();
    await userEvent.click(
      screen.getByRole("radio", { name: "Answer the questions first" })
    );
    expect(
      screen.getByRole("button", { name: "Continue to questions" })
    ).toBeTruthy();
  });

  it("has a Cancel link back to the list", async () => {
    await show();
    expect(
      screen.getByRole("link", { name: "Cancel" }).getAttribute("href")
    ).toBe("/hearings");
  });
});

describe("New hearing: a refused submit", () => {
  it("shows the summary and the inline error, focuses the summary and marks the title", async () => {
    await show();
    await userEvent.click(submit());

    const summary = await screen.findByRole("alert");
    expect(within(summary).getByText("There's a problem")).toBeTruthy();
    const link = within(summary).getByRole("link", {
      name: "Enter the case reference",
    });
    expect(link.getAttribute("href")).toBe("#new-hearing-reference");
    expect(document.activeElement).toBe(summary);
    expect(document.title).toBe("Error: New hearing");

    const input = screen.getByLabelText(/^Case reference/);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(
      document.getElementById(
        input.getAttribute("aria-describedby")?.split(" ")[0] ?? ""
      )?.textContent
    ).toContain("Enter the case reference");
    expect(starter).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();

    // The link takes the judge to the field.
    await userEvent.click(link);
    expect(document.activeElement).toBe(input);
  });

  it("names the field as the jurisdiction does", async () => {
    columnTitle = "Appeal number";
    await show();
    await userEvent.click(submit());
    expect(
      within(await screen.findByRole("alert")).getByRole("link", {
        name: "Enter the appeal number",
      })
    ).toBeTruthy();
  });

  it("treats spaces only as empty", async () => {
    await show();
    await typeReference("   ");
    await userEvent.click(submit());
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(starter).not.toHaveBeenCalled();
  });

  it("clears the error, and the title, when the reference is edited", async () => {
    await show();
    await userEvent.click(submit());
    await screen.findByRole("alert");
    await typeReference("A");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.title).toBe("New hearing");
  });

  it("refuses a reference with hidden characters in the check's own words", async () => {
    await show();
    fireEvent.change(screen.getByLabelText(/^Case reference/), {
      target: { value: "AB​1" },
    });
    await userEvent.click(submit());
    const summary = await screen.findByRole("alert");
    expect(summary.textContent).toContain("without tabs or hidden characters");
    expect(starter).not.toHaveBeenCalled();
  });
});

describe("New hearing: creating", () => {
  it("makes the hearing before it navigates, with what was chosen", async () => {
    await show();
    await userEvent.click(
      screen.getByRole("radio", { name: /Trial decision/ })
    );
    await typeReference("  ab/1  ");
    fireEvent.change(screen.getByLabelText(HEARING_DATE), {
      target: { value: "2026-12-09" },
    });
    await userEvent.click(submit());

    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(starter).toHaveBeenCalledTimes(1);
    const input = starter.mock.calls[0][0];
    // As typed, less the spaces at the ends: not upper-cased (BD-hearings-14-2).
    expect(input).toMatchObject({
      templateId: "t-trial",
      caseReference: "ab/1",
      hearingDate: "2026-12-09",
    });
    expect(typeof input.idempotencyKey).toBe("string");
    expect(starter.mock.invocationCallOrder[0]).toBeLessThan(
      push.mock.invocationCallOrder[0]
    );
  });

  it("remembers the template for the jurisdiction once the hearing exists", async () => {
    await show();
    await userEvent.click(
      screen.getByRole("radio", { name: /Trial decision/ })
    );
    await typeReference("AB/1");
    await userEvent.click(submit());
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(readLastTemplate("iac")).toBe("t-trial");
  });

  it("dictate: goes to the hearing's Notes tab with the toast", async () => {
    await show();
    await typeReference("AB/1");
    await userEvent.click(submit());
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/hearing/h-new/notes")
    );
    expect(toastStore.getSnapshot().map((t) => t.message)).toEqual([
      "AB/1 created. Press Record when you're ready.",
    ]);
  });

  it("upload: goes to Add a recording for the new hearing, with no toast", async () => {
    await show();
    await userEvent.click(
      screen.getByRole("radio", { name: "Upload the recording" })
    );
    await typeReference("AB/1");
    await userEvent.click(
      screen.getByRole("button", { name: "Continue to upload" })
    );
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/hearings/add-recording?hearing=h-new")
    );
    expect(toastStore.getSnapshot()).toHaveLength(0);
  });

  it("questions: goes to the hearing's Details tab with the toast", async () => {
    await show({ initialMode: "later" });
    await typeReference("AB/1");
    await userEvent.click(
      screen.getByRole("button", { name: "Continue to questions" })
    );
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/hearing/h-new/details")
    );
    expect(toastStore.getSnapshot().map((t) => t.message)).toEqual([
      "AB/1 created",
    ]);
  });

  it("sends no date when it was cleared", async () => {
    await show();
    await typeReference("AB/1");
    fireEvent.change(screen.getByLabelText(HEARING_DATE), {
      target: { value: "" },
    });
    await userEvent.click(submit());
    await waitFor(() => expect(starter).toHaveBeenCalled());
    expect(starter.mock.calls[0][0].hearingDate).toBeNull();
  });

  it("submits with Enter in the reference field", async () => {
    await show();
    await userEvent.type(
      screen.getByLabelText(/^Case reference/),
      "AB/1{Enter}"
    );
    await waitFor(() => expect(starter).toHaveBeenCalled());
  });

  it("does not make a second hearing while the first is being made", async () => {
    let resolve: (value: { hearingId: string }) => void = () => undefined;
    starter.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      })
    );
    await show();
    await typeReference("AB/1");
    await userEvent.click(submit());
    await userEvent.click(screen.getByRole("button", { name: "Creating…" }));
    expect(starter).toHaveBeenCalledTimes(1);
    await act(async () => resolve({ hearingId: "h-new" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(starter).toHaveBeenCalledTimes(1);
  });
});

describe("New hearing: when the hearing cannot be made", () => {
  async function failOnce() {
    starter.mockRejectedValueOnce(new Error("boom"));
    await show();
    await userEvent.click(
      screen.getByRole("radio", { name: /Trial decision/ })
    );
    await typeReference("AB/1");
    fireEvent.change(screen.getByLabelText(HEARING_DATE), {
      target: { value: "2026-12-09" },
    });
    await userEvent.click(submit());
    return screen.findByRole("alert");
  }

  it("says nothing was saved, keeps the values, goes nowhere and remembers nothing", async () => {
    const summary = await failOnce();
    expect(summary.textContent).toContain(
      "We couldn't create the hearing. Nothing has been saved. Try again."
    );
    expect(document.activeElement).toBe(summary);
    expect(document.title).toBe("Error: New hearing");
    expect(push).not.toHaveBeenCalled();
    expect(toastStore.getSnapshot()).toHaveLength(0);
    expect(readLastTemplate("iac")).toBeNull();
    expect(
      (screen.getByLabelText(/^Case reference/) as HTMLInputElement).value
    ).toBe("AB/1");
    expect(
      (screen.getByLabelText(HEARING_DATE) as HTMLInputElement).value
    ).toBe("2026-12-09");
    expect(
      (
        screen.getByRole("radio", {
          name: /Trial decision/,
        }) as HTMLInputElement
      ).checked
    ).toBe(true);
  });

  it("links the summary to the button that tries again, and the retry then works", async () => {
    const summary = await failOnce();
    const link = within(summary).getByRole("link");
    expect(link.getAttribute("href")).toBe("#new-hearing-submit");
    await userEvent.click(submit());
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/hearing/h-new/notes")
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("repeats the idempotency key for the same details, and uses a new one for changed details", async () => {
    starter.mockRejectedValueOnce(new Error("lost answer"));
    starter.mockRejectedValueOnce(new Error("lost answer"));
    await show();
    await typeReference("AB/1");
    await userEvent.click(submit());
    await screen.findByRole("alert");
    await userEvent.click(submit());
    await waitFor(() => expect(starter).toHaveBeenCalledTimes(2));
    const [first, second] = starter.mock.calls.map((c) => c[0].idempotencyKey);
    expect(second).toBe(first);

    await screen.findByRole("alert");
    await typeReference("2");
    await userEvent.click(submit());
    await waitFor(() => expect(starter).toHaveBeenCalledTimes(3));
    expect(starter.mock.calls[2][0].idempotencyKey).not.toBe(first);
  });
});

describe("New hearing: keyboard", () => {
  it("moves within a radio group with the arrow keys and between groups with Tab", async () => {
    const user = userEvent.setup();
    await show();

    // Tab goes past the breadcrumb to the selected template; the arrow keys then walk the group
    // (and select).
    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("link", { name: "Hearings" })
    );
    await user.tab();
    const asylum = screen.getByRole("radio", { name: /Asylum decision/ });
    expect(document.activeElement).toBe(asylum);
    await user.keyboard("{ArrowDown}");
    const trial = screen.getByRole("radio", { name: /Trial decision/ });
    expect(document.activeElement).toBe(trial);
    expect((trial as HTMLInputElement).checked).toBe(true);
    await user.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(asylum);

    // One Tab stop per group: the next is the selected way to start.
    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("radio", { name: "Dictate now" })
    );
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(
      screen.getByRole("radio", { name: "Upload the recording" })
    );
    expect(
      screen.getByRole("button", { name: "Continue to upload" })
    ).toBeTruthy();

    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByLabelText(/^Case reference/)
    );
    await user.tab();
    expect(document.activeElement).toBe(screen.getByLabelText(HEARING_DATE));
  });

  it("selects a card with the space bar", async () => {
    const user = userEvent.setup();
    await show();
    screen.getByRole("radio", { name: "Upload the recording" }).focus();
    await user.keyboard(" ");
    expect(
      (
        screen.getByRole("radio", {
          name: "Upload the recording",
        }) as HTMLInputElement
      ).checked
    ).toBe(true);
  });
});

describe("NewHearingGate", () => {
  it("is not a page with redesign_new_hearing off", () => {
    flags = new Set(["redesign_hearings"]);
    expect(() =>
      render(
        <NewHearingGate>
          <p>the page</p>
        </NewHearingGate>
      )
    ).toThrow("NEXT_NOT_FOUND");
  });

  it.each([
    "redesign_new_hearing",
    "hearing_records",
    "hearing_workspace",
  ])("is not a page with only %s missing", (missing) => {
    flags = new Set([
      "redesign_hearings",
      "redesign_new_hearing",
      "hearing_records",
      "hearing_workspace",
    ]);
    flags.delete(missing);
    expect(() =>
      render(
        <NewHearingGate>
          <p>the page</p>
        </NewHearingGate>
      )
    ).toThrow("NEXT_NOT_FOUND");
  });

  it("waits, and does not flash not-found, until the flags have been read", () => {
    flags = new Set();
    flagsRead = false;
    render(
      <NewHearingGate>
        <p>the page</p>
      </NewHearingGate>
    );
    expect(screen.getByText("Loading")).toBeTruthy();
    expect(screen.queryByText("the page")).toBeNull();
  });

  it("shows the page to a role that owns hearings", () => {
    render(
      <NewHearingGate>
        <p>the page</p>
      </NewHearingGate>
    );
    expect(screen.getByText("the page")).toBeTruthy();
  });

  it("says it is not available to a role without hearing.own", () => {
    permissions = new Set(["dictation.use", "recording.own"]);
    render(
      <NewHearingGate>
        <p>the page</p>
      </NewHearingGate>
    );
    expect(screen.queryByText("the page")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
  });
});
