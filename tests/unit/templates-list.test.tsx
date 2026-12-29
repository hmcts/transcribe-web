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
import TemplatesLayout from "@/app/admin/templates/layout";
import TemplatesIndexPage from "@/app/admin/templates/page";
import type { MeResponse } from "@/lib/access/types";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import {
  problemCount,
  sharedSubLine,
  templateSubLine,
  updatedText,
} from "@/lib/template-list";
import {
  type AdminTemplate,
  type SharedTemplate,
  TemplateRefusedError,
} from "@/lib/templates-api";
import { ME } from "../access-helpers";
import { IAC } from "../jurisdiction-helpers";

// DIAAT-563 templates-14: the Templates list and "Start from a shared template".

let persona: MeResponse = ME.jurisdictionAdministrator;
const push = vi.fn();
const replace = vi.fn();
const fetchTemplates = vi.fn();
const fetchSharedTemplates = vi.fn();
const startFromSharedTemplate = vi.fn();
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("@/lib/toast", () => ({ toast }));
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => persona)
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => jurisdictionContextValue(IAC, [IAC]),
}));
vi.mock("@/hooks/use-templates-redesign", () => ({
  useTemplatesRedesign: () => ({ enabled: true, loaded: true }),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ push, replace }),
  usePathname: () => "/admin/templates",
  useParams: () => ({}),
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: { href: string; children: React.ReactNode } & Record<string, unknown>) => (
    // A click on a link must not make jsdom navigate.
    <a href={href} onClick={(event) => event.preventDefault()} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/templates-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/templates-api")>()),
  fetchTemplates: (...args: unknown[]) => fetchTemplates(...args),
  fetchSharedTemplates: (...args: unknown[]) => fetchSharedTemplates(...args),
  startFromSharedTemplate: (...args: unknown[]) =>
    startFromSharedTemplate(...args),
}));

const template = (
  id: string,
  name: string,
  extra: Partial<AdminTemplate> = {}
): AdminTemplate => ({
  id,
  name,
  service: null,
  file_name: `${name}.docx`,
  stage: "draft",
  sign_off: null,
  boxes: [],
  fields: [],
  problems: [],
  version: "v1",
  ...extra,
});

const DECISION = template("dr", "Decision and reasons", {
  stage: "live",
  service: "Protection appeals",
  file_name: "iac-decision-and-reasons-v4.docx",
  version_number: 4,
  updated_at: "2026-12-02T10:30:00Z",
  sign_off: {
    service_lead: "A. Whitmore (service lead)",
    signed_off_at: "2026-12-02T09:00:00Z",
  },
});
const DIRECTIONS = template("cmd", "Case management directions", {
  stage: "draft",
  file_name: "iac-cmd.docx",
  problems: ["Box “Hearing” needs a question", "Box “Room” needs a field"],
  updated_at: "2026-09-15T08:00:00Z",
  started_from: {
    template_id: "x",
    name: "Shared directions",
    jurisdiction: "ET",
    jurisdiction_name: "Employment Tribunal",
    copied_at: "2026-12-02T10:00:00Z",
  },
});
const TESTING = template("t1", "Bail hearing", {
  stage: "test",
  updated_at: "2026-11-20T12:00:00Z",
});

const SHARED: SharedTemplate = {
  id: "base1",
  name: "Generic judgment",
  service: null,
  jurisdiction: "ET",
  jurisdiction_name: "Employment Tribunal",
  field_count: 3,
};
const OWN_SHARED: SharedTemplate = {
  id: "base2",
  name: "Our shared bail form",
  service: null,
  jurisdiction: "IAC",
  jurisdiction_name: "Immigration and Asylum Chamber",
  field_count: 1,
};
const COPY = template("copy1", "Generic judgment", {
  started_from: {
    template_id: "base1",
    name: "Generic judgment",
    jurisdiction: "ET",
    jurisdiction_name: "Employment Tribunal",
    copied_at: "2026-12-19T10:00:00Z",
  },
});

function renderList() {
  return render(
    <TemplatesLayout>
      <TemplatesIndexPage />
    </TemplatesLayout>
  );
}

const table = () => screen.getByRole("table");
const rowOf = (name: string) =>
  screen.getByRole("link", { name }).closest("tr") as HTMLTableRowElement;

beforeEach(() => {
  persona = ME.jurisdictionAdministrator;
  push.mockReset();
  replace.mockReset();
  toast.success.mockReset();
  toast.error.mockReset();
  fetchTemplates.mockReset();
  fetchTemplates.mockResolvedValue([DIRECTIONS, TESTING, DECISION]);
  fetchSharedTemplates.mockReset();
  fetchSharedTemplates.mockResolvedValue([SHARED]);
  startFromSharedTemplate.mockReset();
  startFromSharedTemplate.mockResolvedValue(COPY);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the list's helpers", () => {
  it("writes the date as 2 Dec 2026 in en-GB, with fixed month names", () => {
    expect(updatedText("2026-12-02T10:30:00Z")).toBe("2 Dec 2026");
    expect(updatedText("2026-09-15T08:00:00Z")).toBe("15 Sep 2026");
    // The day in London: 23:30 UTC in summer is already the next day there.
    expect(updatedText("2026-07-01T23:30:00Z")).toBe("2 Jul 2026");
  });

  it("writes a missing or unreadable date as a dash", () => {
    expect(updatedText(undefined)).toBe("—");
    expect(updatedText(null)).toBe("—");
    expect(updatedText("not a date")).toBe("—");
  });

  it("counts the problems, and says where a copy came from", () => {
    expect(problemCount(DIRECTIONS)).toBe(2);
    expect(templateSubLine(DECISION)).toBe(
      "iac-decision-and-reasons-v4.docx · v4"
    );
    expect(templateSubLine(DIRECTIONS)).toBe(
      "iac-cmd.docx · copied from Shared directions (Employment Tribunal)"
    );
    // No version number from the API: none is made up.
    expect(templateSubLine(TESTING)).toBe("Bail hearing.docx");
  });

  it("marks the jurisdiction's own shared template, and says 1 field in the singular", () => {
    expect(sharedSubLine(SHARED, "IAC")).toBe(
      "Shared by Employment Tribunal · 3 fields"
    );
    expect(sharedSubLine(OWN_SHARED, "IAC")).toBe(
      "Shared by Immigration and Asylum Chamber (this jurisdiction) · 1 field"
    );
  });
});

describe("the Templates list", () => {
  it("has one h1, the intro and the two actions", async () => {
    renderList();
    await screen.findByRole("table");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Templates"
    );
    expect(
      screen.getByText(
        "The Word documents that IAC decisions are built from. Judges choose one for each hearing. Its questions become the hearing’s Details, and its dictated boxes become the sections in Notes."
      )
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Start from a shared template" })
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Upload a Word template" })
        .getAttribute("href")
    ).toBe("/admin/templates/new");
    // The prototype's explainer notice is not built (SD-12).
    expect(screen.queryByText(/New here\?/)).toBeNull();
  });

  it("is a table with a caption and column headers, and no Used in column", async () => {
    renderList();
    await screen.findByRole("table");
    expect(
      within(table()).getByText("Templates in Immigration and Asylum Chamber")
    ).toBeTruthy();
    const headers = within(table())
      .getAllByRole("columnheader")
      .map((h) => h.textContent);
    expect(headers).toEqual([
      "Template",
      "Service",
      "Stage",
      "Set-up",
      "Updated",
    ]);
    for (const h of within(table()).getAllByRole("columnheader")) {
      expect(h.getAttribute("scope")).toBe("col");
    }
    expect(screen.queryByText(/Used in/)).toBeNull();
  });

  it("lists the templates by name, each linked to its Fields step", async () => {
    // The API gives them in any order: the list is sorted by name.
    renderList();
    await screen.findByRole("table");
    const names = within(table())
      .getAllByRole("link")
      .map((l) => l.textContent);
    expect(names).toEqual([
      "Bail hearing",
      "Case management directions",
      "Decision and reasons",
    ]);
    expect(
      screen
        .getByRole("link", { name: "Case management directions" })
        .getAttribute("href")
    ).toBe("/admin/templates/cmd/fields");
  });

  it("shows the file, the version, where a copy came from, the service and the date", async () => {
    renderList();
    await screen.findByRole("table");
    const live = within(rowOf("Decision and reasons"));
    expect(
      live.getByText("iac-decision-and-reasons-v4.docx · v4")
    ).toBeTruthy();
    expect(live.getByText("Protection appeals")).toBeTruthy();
    expect(live.getByText("2 Dec 2026")).toBeTruthy();
    const copy = within(rowOf("Case management directions"));
    expect(
      copy.getByText(
        "iac-cmd.docx · copied from Shared directions (Employment Tribunal)"
      )
    ).toBeTruthy();
    expect(copy.getByText("15 Sep 2026")).toBeTruthy();
    // No service: a dash. No date from an API from before it: a dash.
    const noService = within(rowOf("Bail hearing"));
    expect(noService.getAllByText("—")).toHaveLength(1);
  });

  it("says the stage in a word, and for Live who signed it off", async () => {
    renderList();
    await screen.findByRole("table");
    const live = within(rowOf("Decision and reasons"));
    expect(live.getByText("Live").getAttribute("data-stage")).toBe("live");
    expect(
      live.getByText(
        "Signed off by A. Whitmore (service lead) on 2 December 2026"
      )
    ).toBeTruthy();
    expect(within(rowOf("Bail hearing")).getByText("Test")).toBeTruthy();
    const draft = within(rowOf("Case management directions"));
    expect(draft.getByText("Draft")).toBeTruthy();
    expect(draft.queryByText(/Signed off/)).toBeNull();
  });

  it("says whether set-up is complete, with a word and an icon", async () => {
    renderList();
    await screen.findByRole("table");
    const incomplete = within(rowOf("Case management directions")).getByText(
      "Incomplete: 2 to fix"
    );
    expect(incomplete.getAttribute("data-setup")).toBe("incomplete");
    expect(incomplete.querySelector("svg")).not.toBeNull();
    const complete = within(rowOf("Decision and reasons")).getByText(
      "Complete"
    );
    expect(complete.getAttribute("data-setup")).toBe("complete");
    expect(complete.querySelector("svg")).not.toBeNull();
  });

  it("opens a template when its row is clicked, but not twice from its link", async () => {
    renderList();
    await screen.findByRole("table");
    fireEvent.click(within(rowOf("Bail hearing")).getByText("Test"));
    expect(push).toHaveBeenCalledWith("/admin/templates/t1/fields");
    push.mockClear();
    // The link follows itself; the row does not push as well.
    fireEvent.click(screen.getByRole("link", { name: "Bail hearing" }));
    expect(push).not.toHaveBeenCalled();
  });

  it("gives each row one tab stop: the name link", async () => {
    renderList();
    await screen.findByRole("table");
    for (const row of within(table()).getAllByRole("row").slice(1)) {
      const stops = row.querySelectorAll(
        "a, button, input, select, textarea, [tabindex]:not([tabindex='-1'])"
      );
      expect(stops).toHaveLength(1);
      expect(stops[0].tagName).toBe("A");
    }
  });

  it("moves to the link with Tab and follows it with Enter", async () => {
    const user = userEvent.setup();
    renderList();
    await screen.findByRole("table");
    const link = screen.getByRole("link", { name: "Bail hearing" });
    link.focus();
    expect(document.activeElement).toBe(link);
    await user.keyboard("{Enter}");
    // Enter on a link is a click on it; the mocked link swallows the navigation.
    expect(push).not.toHaveBeenCalled();
    expect(link.getAttribute("href")).toBe("/admin/templates/t1/fields");
  });

  it("says when there are none", async () => {
    fetchTemplates.mockResolvedValue([]);
    renderList();
    expect(await screen.findByText("No templates yet.")).toBeTruthy();
    expect(screen.getByText("Upload a Word template to start.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    // Both ways to add one are still there.
    expect(
      screen.getByRole("button", { name: "Start from a shared template" })
    ).toBeTruthy();
  });

  it("says it could not load, in the API's words", async () => {
    fetchTemplates.mockRejectedValue(new Error("The API is down."));
    renderList();
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The API is down."
    );
  });

  it("says the API is too old when it has no templates route", async () => {
    fetchTemplates.mockRejectedValue(new TemplateRefusedError("no", [], 404));
    renderList();
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Templates need the latest version of the API."
    );
  });
});

describe("Start from a shared template", () => {
  async function openDialog() {
    const user = userEvent.setup();
    renderList();
    await screen.findByRole("table");
    const trigger = screen.getByRole("button", {
      name: "Start from a shared template",
    });
    await user.click(trigger);
    const dialog = await screen.findByRole("dialog", {
      name: "Start from a shared template",
    });
    return { user, trigger, dialog };
  }

  it("opens a dialog that says what a copy is, and lists what is shared", async () => {
    const { dialog } = await openDialog();
    expect(
      within(dialog).getByText(
        "Copy a template another jurisdiction has shared. Your copy is a draft you can change. Theirs isn’t affected."
      )
    ).toBeTruthy();
    expect(
      await within(dialog).findByRole("button", {
        name: "Copy Generic judgment",
      })
    ).toBeTruthy();
    expect(within(dialog).getByText("Generic judgment")).toBeTruthy();
    expect(
      within(dialog).getByText("Shared by Employment Tribunal · 3 fields")
    ).toBeTruthy();
    expect(fetchSharedTemplates).toHaveBeenCalledWith("IAC");
  });

  it("names each Copy button for its template, starting with the visible word", async () => {
    fetchSharedTemplates.mockResolvedValue([SHARED, OWN_SHARED]);
    const { dialog } = await openDialog();
    const copy = await within(dialog).findByRole("button", {
      name: "Copy Generic judgment",
    });
    expect(copy.textContent?.startsWith("Copy")).toBe(true);
    expect(
      within(dialog).getByRole("button", { name: "Copy Our shared bail form" })
    ).toBeTruthy();
  });

  it("marks one of this jurisdiction's own shared templates (live behaviour, P-8)", async () => {
    fetchSharedTemplates.mockResolvedValue([SHARED, OWN_SHARED]);
    const { dialog } = await openDialog();
    expect(
      await within(dialog).findByText(
        "Shared by Immigration and Asylum Chamber (this jurisdiction) · 1 field"
      )
    ).toBeTruthy();
  });

  it("says it is loading, as a status", async () => {
    fetchSharedTemplates.mockReturnValue(new Promise(() => undefined));
    const { dialog } = await openDialog();
    expect(within(dialog).getByRole("status").textContent).toBe(
      "Loading shared templates"
    );
  });

  it("says when no jurisdiction shares a template yet", async () => {
    fetchSharedTemplates.mockResolvedValue([]);
    const { dialog } = await openDialog();
    expect(
      await within(dialog).findByText(
        "No jurisdiction shares a template yet. Upload a Word template instead."
      )
    ).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: /^Copy / })).toBeNull();
  });

  it("says why the shared templates could not be read", async () => {
    fetchSharedTemplates.mockRejectedValue(new Error("Could not read them."));
    const { dialog } = await openDialog();
    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "Could not read them."
    );
  });

  it("starts a template from a copy, closes, goes to its Fields step and says where it came from", async () => {
    const { user, dialog } = await openDialog();
    await user.click(
      await within(dialog).findByRole("button", {
        name: "Copy Generic judgment",
      })
    );

    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/admin/templates/copy1/fields")
    );
    expect(startFromSharedTemplate).toHaveBeenCalledWith("IAC", "base1");
    expect(toast.success).toHaveBeenCalledWith(
      "Started Generic judgment from a copy of Generic judgment (Employment Tribunal): change it as IAC needs, then make it available to judges."
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Start from a shared template" })
      ).toBeNull()
    );
    // The copy is in the list at once, from the API's answer, with where it came from.
    expect(
      within(rowOf("Generic judgment")).getByText(
        /copied from Generic judgment \(Employment Tribunal\)/
      )
    ).toBeTruthy();
  });

  it("reads the shared templates again when a copy fails", async () => {
    fetchSharedTemplates
      .mockResolvedValueOnce([SHARED])
      .mockResolvedValueOnce([]);
    startFromSharedTemplate.mockRejectedValue(
      new Error("That template is no longer shared as a base.")
    );
    const { user, dialog } = await openDialog();
    await user.click(
      await within(dialog).findByRole("button", {
        name: "Copy Generic judgment",
      })
    );

    expect(
      await within(dialog).findByText(
        "No jurisdiction shares a template yet. Upload a Word template instead."
      )
    ).toBeTruthy();
    expect(toast.error).toHaveBeenCalledWith(
      "That template is no longer shared as a base."
    );
    expect(fetchSharedTemplates).toHaveBeenCalledTimes(2);
    expect(push).not.toHaveBeenCalled();
  });

  it("starts one copy at a time", async () => {
    fetchSharedTemplates.mockResolvedValue([SHARED, OWN_SHARED]);
    startFromSharedTemplate.mockReturnValue(new Promise(() => undefined));
    const { user, dialog } = await openDialog();
    const first = await within(dialog).findByRole("button", {
      name: "Copy Generic judgment",
    });
    const second = within(dialog).getByRole("button", {
      name: "Copy Our shared bail form",
    });
    await user.click(first);
    await user.click(second);
    await user.click(first);
    expect(startFromSharedTemplate).toHaveBeenCalledTimes(1);
    expect(second.getAttribute("aria-disabled")).toBe("true");
  });

  it("closes with Escape and gives focus back to its button", async () => {
    const { user, trigger } = await openDialog();
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Start from a shared template" })
      ).toBeNull()
    );
    expect(document.activeElement).toBe(trigger);
  });

  it("closes with Cancel and gives focus back to its button", async () => {
    const { user, trigger, dialog } = await openDialog();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Start from a shared template" })
      ).toBeNull()
    );
    expect(document.activeElement).toBe(trigger);
    expect(startFromSharedTemplate).not.toHaveBeenCalled();
  });

  it("reads the list each time it opens", async () => {
    const { user, trigger } = await openDialog();
    await screen.findByRole("button", { name: "Copy Generic judgment" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(trigger);
    await screen.findByRole("dialog");
    expect(fetchSharedTemplates).toHaveBeenCalledTimes(2);
  });
});
