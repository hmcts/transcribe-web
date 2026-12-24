import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TemplateLayout from "@/app/admin/templates/[templateId]/layout";
import TemplatesLayout from "@/app/admin/templates/layout";
import {
  goBackEffect,
  versionWhen,
} from "@/components/admin/templates/history-drawer";
import { useTemplates } from "@/components/admin/templates/template-provider";
import type { HistoryVersion } from "@/lib/history-api";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import { type AdminTemplate, TemplateRefusedError } from "@/lib/templates-api";
import { toast } from "@/lib/toast";
import { ME } from "../access-helpers";
import { IAC } from "../jurisdiction-helpers";

// DIAAT-563 templates-24, DIAAT-348 parity, S-6.11: the History drawer of a template, who
// changed what, and Go back. The drawer is the live `SettingHistory` rules in a right-hand drawer.

const pathname = "/admin/templates/dr/fields";
const jurisdiction = jurisdictionContextValue(IAC, [IAC]);
let versioning = false;
const fetchTemplates = vi.fn();
const fetchTemplateHistory = vi.fn();
const restoreTemplate = vi.fn();

vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(
    () => ME.jurisdictionAdministrator
  )
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => jurisdiction,
}));
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  // The combined value the Templates screens read (off while templates_redesign is off).
  useTemplateVersioning: () => versioning,
}));
vi.mock("@/hooks/use-templates-redesign", () => ({
  useTemplatesRedesign: () => ({ enabled: true, loaded: true }),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => pathname,
  useParams: () => ({ templateId: "dr" }),
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: { href: string; children: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} onClick={(event) => event.preventDefault()} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/templates-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/templates-api")>()),
  fetchTemplates: (...args: unknown[]) => fetchTemplates(...args),
}));
vi.mock("@/lib/history-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/history-api")>()),
  fetchTemplateHistory: (...args: unknown[]) => fetchTemplateHistory(...args),
  restoreTemplate: (...args: unknown[]) => restoreTemplate(...args),
}));

const template = (extra: Partial<AdminTemplate> = {}): AdminTemplate => ({
  id: "dr",
  name: "Decision and reasons",
  service: null,
  file_name: "decision.docx",
  stage: "live",
  sign_off: null,
  boxes: [],
  fields: [],
  problems: [],
  version: "v4",
  ...extra,
});

// No zone in the time: it is read as the local time, so the test does not depend on the machine's.
const version = (
  number: number,
  extra: Partial<HistoryVersion> = {}
): HistoryVersion => ({
  number,
  saved_at: "2026-11-12T14:05:00",
  saved_by: { id: "u1", email: "lead@example.test", name: "A Lead" },
  restored_from: null,
  first: false,
  content_as_now: false,
  changes: [],
  ...extra,
});

const HISTORY: HistoryVersion[] = [
  version(4, {
    content_as_now: true,
    changes: [
      {
        setting: "fields.Reference.label",
        before: "Reference",
        after: "Broken",
      },
    ],
  }),
  version(3, {
    saved_by: null,
    restored_from: 1,
    changes: [{ setting: "stage", before: "draft", after: "live" }],
  }),
  version(2, {
    saved_by: { id: "u2", email: "second@example.test", name: null },
    content_as_now: true,
    changes: [
      { setting: "name", before: "Decisions", after: "Decision and reasons" },
    ],
  }),
  version(1, { first: true }),
];

/** Makes an edit to the working copy, so the editor has unsaved changes. */
function Probe() {
  const t = useTemplates();
  return (
    <div>
      <p data-testid="unsaved">{String(t.unsaved)}</p>
      <p data-testid="busy">{String(t.busy)}</p>
      <p data-testid="working-name">{t.working?.name ?? "none"}</p>
      <button
        type="button"
        onClick={() => t.setWorking((d) => ({ ...d, name: "Edited name" }))}
      >
        Make an edit
      </button>
      <button
        type="button"
        onClick={() =>
          t.current && t.applySaved({ ...t.current, version: "v5" })
        }
      >
        Apply a save
      </button>
    </div>
  );
}

function renderTemplate() {
  return render(
    <TemplatesLayout>
      <TemplateLayout>
        <Probe />
      </TemplateLayout>
    </TemplatesLayout>
  );
}

async function openDrawer(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole("heading", { level: 1 });
  await user.click(screen.getByRole("button", { name: "History" }));
  return screen.findByRole("dialog", {
    name: "History · Decision and reasons",
  });
}

beforeEach(() => {
  versioning = false;
  fetchTemplates.mockReset();
  fetchTemplates.mockResolvedValue([template()]);
  fetchTemplateHistory.mockReset();
  fetchTemplateHistory.mockResolvedValue(HISTORY);
  restoreTemplate.mockReset();
  restoreTemplate.mockResolvedValue(
    template({ version: "v5", name: "Decision and reasons" })
  );
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

afterEach(() => {
  cleanup();
});

describe("the History button and drawer", () => {
  it("has a History button in the header that opens a right-hand drawer with the title and sub line, and reads nothing until asked", async () => {
    const user = userEvent.setup();
    renderTemplate();
    await screen.findByRole("heading", { level: 1 });
    expect(fetchTemplateHistory).not.toHaveBeenCalled();

    const drawer = await openDrawer(user);
    expect(
      within(drawer).getByText(
        "Every saved version, who changed it and what changed. Going back makes a new version. Nothing is lost."
      )
    ).toBeTruthy();
    expect(fetchTemplateHistory).toHaveBeenCalledWith("IAC", "dr");
  });

  it("lists every version newest first with who and when, what changed in words, and what it was before", async () => {
    const user = userEvent.setup();
    renderTemplate();
    const drawer = await openDrawer(user);
    const list = await within(drawer).findByRole("list", { name: "Versions" });
    const items = Array.from(list.children) as HTMLElement[];
    expect(items).toHaveLength(4);

    expect(items[0].textContent).toContain("Version 4 (current)");
    expect(items[0].textContent).toContain("12 November 2026, 14:05");
    expect(items[0].textContent).toContain("A Lead");
    expect(items[0].textContent).toContain(
      "Field Reference: question: was Reference, now Broken"
    );
    // No name: the email. No user: said in words.
    expect(items[2].textContent).toContain("second@example.test");
    expect(items[1].textContent).toContain(
      "not recorded (changed outside the admin area)"
    );
    expect(items[1].textContent).toContain("Who sees it: was draft, now live");
    expect(items[1].textContent).toContain("Put back version 1");
    expect(items[0].textContent).not.toContain("(current)Version");
    expect(items[1].textContent).not.toContain("(current)");
    // The first version says it is the first kept.
    expect(items[3].textContent).toContain(
      "The history starts here, with the template as it was then."
    );
  });

  it("offers Go back only for an earlier version whose content differs from now", async () => {
    const user = userEvent.setup();
    renderTemplate();
    const drawer = await openDrawer(user);
    const list = await within(drawer).findByRole("list", { name: "Versions" });
    const [current, earlier, same, first] = Array.from(
      list.children
    ) as HTMLElement[];

    expect(within(current).queryByRole("button")).toBeNull();
    expect(
      within(earlier).getByRole("button", { name: "Go back to version 3" })
    ).toBeTruthy();
    // Version 2 is the same as now: it says so and has no button.
    expect(within(same).queryByRole("button")).toBeNull();
    expect(same.textContent).toContain("Going back to it would change nothing");
    expect(
      within(first).getByRole("button", { name: "Go back to version 1" })
    ).toBeTruthy();
  });

  it("says when nothing has been saved, and shows a status while it loads", async () => {
    fetchTemplateHistory.mockReturnValue(new Promise(() => undefined));
    const user = userEvent.setup();
    renderTemplate();
    const drawer = await openDrawer(user);
    expect(within(drawer).getByRole("status").textContent).toBe(
      "Loading the history"
    );
    cleanup();

    fetchTemplateHistory.mockResolvedValue([]);
    renderTemplate();
    const empty = await openDrawer(userEvent.setup());
    expect(
      await within(empty).findByText(
        "Nothing has been saved here since the history began."
      )
    ).toBeTruthy();
  });

  it("says what an API from before the history route answers, and what a failure was, and tries again", async () => {
    fetchTemplateHistory.mockRejectedValue(
      new TemplateRefusedError("Not found", [], 404)
    );
    const user = userEvent.setup();
    renderTemplate();
    const drawer = await openDrawer(user);
    expect(
      await within(drawer).findByText(
        "The history needs the latest version of the API."
      )
    ).toBeTruthy();
    cleanup();

    fetchTemplateHistory.mockReset();
    fetchTemplateHistory.mockRejectedValueOnce(
      new TemplateRefusedError("The history is unavailable", ["Try later"], 500)
    );
    fetchTemplateHistory.mockResolvedValue(HISTORY);
    renderTemplate();
    const failed = await openDrawer(userEvent.setup());
    expect(
      await within(failed).findByText("The history is unavailable")
    ).toBeTruthy();
    expect(within(failed).getByText("Try later")).toBeTruthy();
    await userEvent
      .setup()
      .click(within(failed).getByRole("button", { name: "Try again" }));
    expect(
      await within(failed).findByRole("list", { name: "Versions" })
    ).toBeTruthy();
  });
});

describe("keyboard and focus", () => {
  it("closes on Esc and returns focus to the History button", async () => {
    const user = userEvent.setup();
    renderTemplate();
    const button = (
      await screen.findAllByRole("button", {
        name: "History",
      })
    )[0];
    await openDrawer(user);
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: /History/ })).toBeNull()
    );
    await waitFor(() => expect(document.activeElement).toBe(button));
  });

  it("keeps focus inside the drawer while it is open", async () => {
    const user = userEvent.setup();
    renderTemplate();
    const drawer = await openDrawer(user);
    await within(drawer).findByRole("list", { name: "Versions" });
    for (let i = 0; i < 8; i += 1) {
      await user.tab();
      expect(drawer.contains(document.activeElement)).toBe(true);
    }
  });
});

describe("Go back", () => {
  async function goBackTo(
    user: ReturnType<typeof userEvent.setup>,
    drawer: HTMLElement,
    n: number
  ) {
    await user.click(
      await within(drawer).findByRole("button", {
        name: `Go back to version ${n}`,
      })
    );
    return screen.findByRole("alertdialog", {
      name: `Go back to version ${n}?`,
    });
  }

  it("asks first, says judges get it at once, then restores naming the version edited and reopens from the API's copy", async () => {
    const user = userEvent.setup();
    renderTemplate();
    const drawer = await openDrawer(user);
    const confirm = await goBackTo(user, drawer, 1);
    expect(
      within(confirm).getByText(
        "This makes a new version with version 1’s settings. Judges get it at once."
      )
    ).toBeTruthy();
    expect(restoreTemplate).not.toHaveBeenCalled();
    expect(
      within(confirm).getByRole("button", { name: "Cancel" })
    ).toBeTruthy();

    restoreTemplate.mockResolvedValue(
      template({ version: "v5", name: "Decision and reasons (restored)" })
    );
    await user.click(
      within(confirm).getByRole("button", {
        name: "Confirm: go back to version 1",
      })
    );

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        "Decision and reasons (restored) is back to version 1."
      )
    );
    expect(restoreTemplate).toHaveBeenCalledWith("IAC", "dr", 1, "v4");
    // The editor reopened from the API's copy.
    await waitFor(() =>
      expect(screen.getByTestId("working-name").textContent).toBe(
        "Decision and reasons (restored)"
      )
    );
    // The drawer read the history again for the new version.
    await waitFor(() => expect(fetchTemplateHistory).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    // Focus is on the new current version.
    await waitFor(() =>
      expect(document.activeElement?.textContent).toContain(
        "Version 4 (current)"
      )
    );
  });

  it("Cancel goes back to nothing", async () => {
    const user = userEvent.setup();
    renderTemplate();
    const drawer = await openDrawer(user);
    const confirm = await goBackTo(user, drawer, 3);
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    expect(restoreTemplate).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("says who still sees a template that is not live, instead of claiming judges get it", async () => {
    fetchTemplates.mockResolvedValue([template({ stage: "draft" })]);
    const user = userEvent.setup();
    renderTemplate();
    const drawer = await openDrawer(user);
    const confirm = await goBackTo(user, drawer, 1);
    expect(confirm.textContent).toContain(
      "This makes a new version with version 1’s settings. Who can see this template stays as it is now."
    );
    expect(confirm.textContent).not.toContain("at once");
  });

  it("does not say judges get it at once when versions are on (unit 25 owns that copy)", async () => {
    versioning = true;
    const user = userEvent.setup();
    renderTemplate();
    const drawer = await openDrawer(user);
    const confirm = await goBackTo(user, drawer, 1);
    expect(confirm.textContent).toContain(
      "This makes a new version with version 1’s settings."
    );
    expect(confirm.textContent).not.toContain("at once");
  });

  it("keeps the confirm open with the API's reason and what is missing when going back is refused", async () => {
    restoreTemplate.mockRejectedValue(
      new TemplateRefusedError(
        "This version cannot be put back",
        ["Box “Hearing” needs a question"],
        400
      )
    );
    const user = userEvent.setup();
    renderTemplate();
    const drawer = await openDrawer(user);
    const confirm = await goBackTo(user, drawer, 1);
    await user.click(
      within(confirm).getByRole("button", {
        name: "Confirm: go back to version 1",
      })
    );
    expect(
      await within(confirm).findByText("This version cannot be put back")
    ).toBeTruthy();
    expect(
      within(confirm).getByText("Box “Hearing” needs a question")
    ).toBeTruthy();
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(toast.success).not.toHaveBeenCalled();
    // Nothing is locked after a refusal.
    expect(screen.getByTestId("busy").textContent).toBe("false");
  });

  it("says a change made meanwhile was refused, and does not overwrite it", async () => {
    restoreTemplate.mockRejectedValue(
      new TemplateRefusedError(
        "Decision and reasons was changed meanwhile",
        [],
        409
      )
    );
    const user = userEvent.setup();
    renderTemplate();
    const drawer = await openDrawer(user);
    const confirm = await goBackTo(user, drawer, 1);
    await user.click(
      within(confirm).getByRole("button", {
        name: "Confirm: go back to version 1",
      })
    );
    expect(
      await within(confirm).findByText(
        "Decision and reasons was changed meanwhile"
      )
    ).toBeTruthy();
  });

  it("locks the editor while going back is under way, and unlocks it when it is done", async () => {
    let answer: (saved: AdminTemplate) => void = () => undefined;
    restoreTemplate.mockReturnValue(
      new Promise<AdminTemplate>((resolve) => {
        answer = resolve;
      })
    );
    const user = userEvent.setup();
    renderTemplate();
    const drawer = await openDrawer(user);
    const confirm = await goBackTo(user, drawer, 1);
    await user.click(
      within(confirm).getByRole("button", {
        name: "Confirm: go back to version 1",
      })
    );
    await waitFor(() =>
      expect(screen.getByTestId("busy").textContent).toBe("true")
    );
    expect(
      within(confirm)
        .getByRole("button", { name: "Confirm: go back to version 1" })
        .matches(":disabled")
    ).toBe(true);

    answer(template({ version: "v5" }));
    await waitFor(() =>
      expect(screen.getByTestId("busy").textContent).toBe("false")
    );
  });

  it("is not offered while there are unsaved edits, and says why in the drawer", async () => {
    const user = userEvent.setup();
    renderTemplate();
    await screen.findByRole("heading", { level: 1 });
    await user.click(screen.getByRole("button", { name: "Make an edit" }));
    expect(screen.getByTestId("unsaved").textContent).toBe("true");

    const drawer = await openDrawer(user);
    expect(
      await within(drawer).findByText(
        /Save or discard your changes before going back to an earlier version/
      )
    ).toBeTruthy();
    expect(
      within(drawer)
        .getByRole("button", { name: "Go back to version 1" })
        .matches(":disabled")
    ).toBe(true);
  });

  it("reads the history again when the template's version changes", async () => {
    const user = userEvent.setup();
    renderTemplate();
    const drawer = await openDrawer(user);
    await within(drawer).findByRole("list", { name: "Versions" });
    expect(fetchTemplateHistory).toHaveBeenCalledTimes(1);

    // A save applies the API's answer: the version changes.
    // The page is behind the open drawer: click it directly.
    fireEvent.click(screen.getByText("Apply a save"));
    await waitFor(() => expect(fetchTemplateHistory).toHaveBeenCalledTimes(2));
  });
});

describe("the helpers", () => {
  it("formats the date and time as d MMMM yyyy, HH:mm, and leaves a text that is not a date", () => {
    expect(versionWhen("2026-01-05T09:03:00")).toBe("5 January 2026, 09:03");
    expect(versionWhen("last Tuesday")).toBe("last Tuesday");
  });

  it("says who gets a go-back at once only for a live template with versions off", () => {
    expect(goBackEffect(template({ stage: "live" }), false)).toBe(
      " Judges get it at once."
    );
    expect(goBackEffect(template({ stage: "test" }), false)).toContain(
      "stays as it is now"
    );
    expect(goBackEffect(template({ stage: "live" }), true)).toBe("");
  });
});
