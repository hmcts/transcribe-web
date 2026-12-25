import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FieldsPage from "@/app/admin/templates/[templateId]/fields/page";
import TemplateLayout from "@/app/admin/templates/[templateId]/layout";
import TemplatesLayout from "@/app/admin/templates/layout";
import {
  ENTER_A_GROUP_NAME,
  GROUP_NAME_TAKEN,
} from "@/components/admin/templates/add-group-dialog";
import { sectionsOf } from "@/components/admin/templates/box-list";
import {
  groupsOfForm,
  TemplateForm,
} from "@/components/audio/dictation/template-form";
import { LiveRegions } from "@/components/shell/live-regions";
import { apiClient } from "@/lib/api-client";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import {
  fieldToSave,
  groupsOf,
  moveField,
  moveToGroup,
  peersOf,
} from "@/lib/template-editing";
import type {
  AdminTemplate,
  AvailableTemplate,
  TemplateField,
} from "@/lib/templates-api";
import { toast } from "@/lib/toast";
import { ME } from "../access-helpers";
import { IAC } from "../jurisdiction-helpers";

// DIAAT-563 templates-19: Move up / Move down with announcements, and groups of questions
// (Add a group of questions, the group select, what is saved, the judge's form headings).

vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(
    () => ME.jurisdictionAdministrator
  )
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
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/admin/templates/t1/fields",
  useParams: () => ({ templateId: "t1" }),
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

const request = vi.mocked(apiClient.request);

// Radix (Dialog, Select, Checkbox) needs DOM APIs jsdom does not have.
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

const field = (
  tag: string,
  change: Partial<TemplateField> = {}
): TemplateField => ({
  tag,
  label: tag,
  type: "text",
  required: true,
  options: [],
  source: null,
  ...change,
});

const box = (key: string) => ({
  key,
  label: key,
  kind: "text" as const,
  options: [],
  count: 1,
});

/**
 * Questions: Reference, Hearing and RefCopy (a Same as box repeating Reference, so it is on
 * the judge's form) in the default group, then Party1 to Party3 in "Parties". Wording is written
 * text and Echo repeats it: BenchNotes fills them in, the judge is not asked. Three dictated.
 */
const FIELDS: TemplateField[] = [
  field("Reference", { label: "Case reference" }),
  field("Hearing", { label: "Hearing type" }),
  field("Wording", {
    label: "Wording",
    type: "written",
    required: false,
    rules: [{ field: "", answer: "", text: "Heard." }],
  }),
  field("Party1", { label: "First party", group: "Parties" }),
  field("Party2", { label: "Second party", group: "Parties" }),
  field("Party3", { label: "Third party", group: "Parties" }),
  field("RefCopy", {
    label: "Reference again",
    type: "same_as",
    required: false,
    same_as: "Reference",
  }),
  field("Echo", {
    label: "Wording again",
    type: "same_as",
    required: false,
    same_as: "Wording",
  }),
  field("Summary", { label: "Summary", type: "dictated", required: false }),
  field("Reasons", { label: "Reasons", type: "dictated", required: false }),
  field("Decision", { label: "Decision", type: "dictated", required: false }),
];

const TEMPLATE: AdminTemplate = {
  id: "t1",
  name: "Case directions",
  service: null,
  file_name: "Case directions.docx",
  stage: "draft",
  sign_off: null,
  boxes: FIELDS.map((f) => box(f.tag)),
  fields: FIELDS,
  problems: [],
  version: "v1",
  shared_as_base: false,
};

type ApiAnswer = Parameters<typeof request.mockResolvedValue>[0];

function serve(template: AdminTemplate = TEMPLATE) {
  let saved = template;
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit): Promise<ApiAnswer> => {
      const method = options?.method ?? "GET";
      if (endpoint === "/admin/jurisdictions/IAC/templates" && method === "GET")
        return { data: [saved] };
      if (endpoint === "/admin/jurisdictions/IAC/content-lists")
        return { data: [] };
      if (
        endpoint === `/admin/jurisdictions/IAC/templates/${template.id}` &&
        method === "PUT"
      ) {
        const body = JSON.parse(String(options?.body));
        saved = {
          ...saved,
          fields: body.fields,
          version: `v${Number(saved.version.slice(1)) + 1}`,
        };
        return { data: saved };
      }
      throw new Error(`Unexpected ${method} ${endpoint}`);
    }
  );
}

const puts = () =>
  request.mock.calls
    .filter(([, o]) => o?.method === "PUT")
    .map(([, o]) => JSON.parse(String(o?.body)));

async function open(template: AdminTemplate = TEMPLATE) {
  serve(template);
  render(
    <>
      <LiveRegions />
      <TemplatesLayout>
        <TemplateLayout>
          <FieldsPage />
        </TemplateLayout>
      </TemplatesLayout>
    </>
  );
  return screen.findByRole("heading", { level: 2, name: "Case reference" });
}

const list = () =>
  screen.getByRole("heading", { name: "Boxes in the Word file" })
    .parentElement as HTMLElement;
const select = (name: string) =>
  within(list())
    .getAllByRole("button")
    .find(
      (b) => b.dataset.tag === name && b.dataset.move === undefined
    ) as HTMLElement;
const arrow = (tag: string, direction: "up" | "down") =>
  list().querySelector(
    `button[data-tag="${tag}"][data-move="${direction}"]`
  ) as HTMLButtonElement;
const arrowsOf = (tag: string) =>
  Array.from(
    list().querySelectorAll<HTMLButtonElement>(
      `button[data-tag="${tag}"][data-move]`
    )
  );
/** The tags in each section of the list, by heading text. */
function sections(): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const h of within(list()).getAllByRole("heading", { level: 3 })) {
    const name = (h.firstElementChild?.textContent ?? "").trim();
    const next = h.nextElementSibling;
    out[name] =
      next?.tagName === "UL"
        ? Array.from(next.querySelectorAll<HTMLElement>("button[data-tag]"))
            .filter((b) => b.dataset.move === undefined)
            .map((b) => b.dataset.tag ?? "")
        : [];
  }
  return out;
}
const status = () => document.getElementById("sr-status")?.textContent ?? "";
const saveButton = () => screen.getByRole("button", { name: "Save changes" });
const groupSelect = () =>
  document.getElementById("te-group") as HTMLSelectElement | null;

beforeEach(() => {
  request.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  vi.mocked(toast.info).mockClear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the order and groups of fields (lib)", () => {
  it("lists the groups in the order of first appearance, the default group always", () => {
    expect(groupsOf(FIELDS)).toEqual(["", "Parties"]);
    // Parties first in the fields: first appearance decides.
    const partiesFirst = [FIELDS[3], FIELDS[0], FIELDS[4]];
    expect(groupsOf(partiesFirst)).toEqual(["Parties", ""]);
    // A template with no group: the default only. Added groups come last.
    expect(groupsOf([FIELDS[0], FIELDS[1]])).toEqual([""]);
    expect(groupsOf([FIELDS[0]], ["Decision", "Parties"])).toEqual([
      "",
      "Decision",
      "Parties",
    ]);
    // With no question in the default group, it still comes first.
    expect(groupsOf([FIELDS[3]])).toEqual(["", "Parties"]);
  });

  it("finds the peers: a group's questions and Same as copies of one, or the dictated boxes", () => {
    const tags = (f: TemplateField) => peersOf(f, FIELDS).map((p) => p.tag);
    expect(tags(FIELDS[0])).toEqual(["Reference", "Hearing", "RefCopy"]);
    expect(tags(FIELDS[3])).toEqual(["Party1", "Party2", "Party3"]);
    expect(tags(FIELDS[8])).toEqual(["Summary", "Reasons", "Decision"]);
    // BenchNotes fills these in: not movable.
    expect(tags(FIELDS[2])).toEqual([]);
    expect(tags(FIELDS[7])).toEqual([]);
  });

  it("moves a box one place within its peers, leaving the boxes between them where they are", () => {
    const moved = moveField(FIELDS, "Hearing", -1);
    expect(moved?.position).toBe(1);
    expect(moved?.count).toBe(3);
    expect(moved?.fields.map((f) => f.tag).slice(0, 3)).toEqual([
      "Hearing",
      "Reference",
      "Wording",
    ]);
    // The copy swaps with its neighbour on the judge's form (Hearing), not with Wording.
    const copy = moveField(FIELDS, "RefCopy", -1);
    expect(copy?.fields.map((f) => f.tag)).toEqual([
      "Reference",
      "RefCopy",
      "Wording",
      "Party1",
      "Party2",
      "Party3",
      "Hearing",
      "Echo",
      "Summary",
      "Reasons",
      "Decision",
    ]);
    expect(copy?.position).toBe(2);
    // The ends do not move, and a BenchNotes box never does.
    expect(moveField(FIELDS, "Reference", -1)).toBeNull();
    expect(moveField(FIELDS, "Decision", 1)).toBeNull();
    expect(moveField(FIELDS, "Wording", 1)).toBeNull();
    expect(moveField(FIELDS, "Nope", 1)).toBeNull();
  });

  it("puts a question at the end of its new group's block, and a new group last", () => {
    const toParties = moveToGroup(FIELDS, "Reference", "Parties");
    expect(toParties?.map((f) => f.tag)).toEqual([
      "Hearing",
      "Wording",
      "Party1",
      "Party2",
      "Party3",
      "Reference",
      "RefCopy",
      "Echo",
      "Summary",
      "Reasons",
      "Decision",
    ]);
    expect(toParties?.find((f) => f.tag === "Reference")?.group).toBe(
      "Parties"
    );
    // To a group no question is in: after the last box of the judge's form.
    const toNew = moveToGroup(FIELDS, "Hearing", "Decision");
    expect(toNew?.map((f) => f.tag)).toEqual([
      "Reference",
      "Wording",
      "Party1",
      "Party2",
      "Party3",
      "RefCopy",
      "Hearing",
      "Echo",
      "Summary",
      "Reasons",
      "Decision",
    ]);
    expect(groupsOf(toNew ?? [])).toEqual(["", "Parties", "Decision"]);
    // Back to the default group: the key goes.
    const back = moveToGroup(FIELDS, "Party1", "");
    expect(back?.find((f) => f.tag === "Party1")?.group).toBeUndefined();
    // Not on the judge's form, or already there: nothing.
    expect(moveToGroup(FIELDS, "Wording", "Parties")).toBeNull();
    expect(moveToGroup(FIELDS, "Party1", "Parties")).toBeNull();
  });

  it("keeps `group` only for a question or a Same as box that repeats one", () => {
    const group = "Parties";
    const save = (f: TemplateField) =>
      JSON.parse(JSON.stringify(fieldToSave(f, {}, FIELDS)));
    expect(save(field("Q", { group })).group).toBe("Parties");
    expect(save(field("Q", { group: "  Parties  " })).group).toBe("Parties");
    // The default group, and blank, are not stored.
    expect(save(field("Q", { group: "" }))).not.toHaveProperty("group");
    expect(save(field("Q", { group: "  " }))).not.toHaveProperty("group");
    expect(save(field("Q"))).not.toHaveProperty("group");
    // A Same as box that repeats a question keeps it; one that repeats a BenchNotes box, a
    // missing box or itself does not; nor do the other boxes BenchNotes fills in.
    const copy = (same_as: string) =>
      field("C", { type: "same_as", same_as, group });
    expect(save(copy("Reference")).group).toBe("Parties");
    expect(save(copy("Wording"))).not.toHaveProperty("group");
    expect(save(copy("Gone"))).not.toHaveProperty("group");
    expect(save(copy("C"))).not.toHaveProperty("group");
    for (const type of ["written", "dictated", "benchnotes"] as const) {
      expect(
        save(field("B", { type, group, required: false }))
      ).not.toHaveProperty("group");
    }
  });

  it("lists each group as a section, with its questions and copies in fields order", () => {
    const { questions, filled, dictated } = sectionsOf(FIELDS, ["Decision"]);
    expect(questions.map((s) => s.title)).toEqual([
      "Questions",
      "Questions · Parties",
      "Questions · Decision",
    ]);
    expect(questions.map((s) => s.fields.map((f) => f.tag))).toEqual([
      ["Reference", "Hearing", "RefCopy"],
      ["Party1", "Party2", "Party3"],
      [],
    ]);
    expect(filled.fields.map((f) => f.tag)).toEqual(["Wording", "Echo"]);
    expect(dictated.fields).toHaveLength(3);
  });
});

describe("Move up and Move down", () => {
  it("gives each movable row two icon buttons named for the box, and BenchNotes boxes none", async () => {
    await open();
    const up = screen.getByRole("button", { name: "Move Case reference up" });
    const down = screen.getByRole("button", {
      name: "Move Case reference down",
    });
    // No visible text: an icon that is hidden from the names; so no label to disagree with.
    expect(up.textContent).toBe("");
    expect(up.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(up.className).toContain("size-7");
    // The one that cannot move is disabled.
    expect((up as HTMLButtonElement).disabled).toBe(true);
    expect((down as HTMLButtonElement).disabled).toBe(false);
    expect(
      (
        screen.getByRole("button", {
          name: "Move Reference again down",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    // A Same as box that repeats a question has them (SD-23); BenchNotes boxes have none.
    expect(arrowsOf("RefCopy")).toHaveLength(2);
    expect(arrowsOf("Wording")).toHaveLength(0);
    expect(arrowsOf("Echo")).toHaveLength(0);
    expect(arrowsOf("Summary")).toHaveLength(2);
    // Reachable in order: row, then its arrows, then the next row.
    const order = within(list())
      .getAllByRole("button")
      .slice(0, 4)
      .map((b) => b.getAttribute("aria-label") ?? b.dataset.tag);
    expect(order).toEqual([
      "Reference",
      "Move Case reference up",
      "Move Case reference down",
      "Hearing",
    ]);
  });

  it("moves a question within its group, announces the position, and keeps focus on the same arrow", async () => {
    await open();
    const down = arrow("Reference", "down");
    down.focus();
    fireEvent.click(down);
    expect(sections().Questions).toEqual(["Hearing", "Reference", "RefCopy"]);
    await waitFor(() =>
      expect(status()).toBe("Case reference moved down, now 2 of 3")
    );
    expect(document.activeElement).toBe(arrow("Reference", "down"));
    expect(
      document.getElementById("sr-status")?.getAttribute("aria-live")
    ).toBe("polite");
    // Up again.
    fireEvent.click(arrow("Reference", "up"));
    expect(sections().Questions).toEqual(["Reference", "Hearing", "RefCopy"]);
    await waitFor(() =>
      expect(status()).toBe("Case reference moved up, now 1 of 3")
    );
    // At the top, the pressed arrow is disabled: focus goes to the other one.
    expect(arrow("Reference", "up").disabled).toBe(true);
    expect(document.activeElement).toBe(arrow("Reference", "down"));
  });

  it("moves focus to the other arrow when the pressed one becomes disabled", async () => {
    await open();
    const down = arrow("Hearing", "down");
    down.focus();
    fireEvent.click(down);
    await waitFor(() =>
      expect(status()).toBe("Hearing type moved down, now 3 of 3")
    );
    expect(sections().Questions).toEqual(["Reference", "RefCopy", "Hearing"]);
    expect(arrow("Hearing", "down").disabled).toBe(true);
    expect(document.activeElement).toBe(arrow("Hearing", "up"));
  });

  it("stays among the group's questions: Parties do not swap with the default group", async () => {
    await open();
    fireEvent.click(arrow("Party2", "up"));
    expect(sections()["Questions · Parties"]).toEqual([
      "Party2",
      "Party1",
      "Party3",
    ]);
    expect(sections().Questions).toEqual(["Reference", "Hearing", "RefCopy"]);
    await waitFor(() =>
      expect(status()).toBe("Second party moved up, now 1 of 3")
    );
    expect(arrow("Party1", "up").disabled).toBe(false);
  });

  it("swaps a Same as copy with its neighbour on the judge's form", async () => {
    await open();
    fireEvent.click(arrow("RefCopy", "up"));
    expect(sections().Questions).toEqual(["Reference", "RefCopy", "Hearing"]);
    await waitFor(() =>
      expect(status()).toBe("Reference again moved up, now 2 of 3")
    );
    fireEvent.click(saveButton());
    await waitFor(() => expect(puts()).toHaveLength(1));
    // Wording, which BenchNotes fills in, stayed where it was among the fields.
    expect(puts()[0].fields.map((f: TemplateField) => f.tag)).toEqual([
      "Reference",
      "RefCopy",
      "Wording",
      "Party1",
      "Party2",
      "Party3",
      "Hearing",
      "Echo",
      "Summary",
      "Reasons",
      "Decision",
    ]);
  });

  it("moves the dictated sections among themselves", async () => {
    await open();
    const down = arrow("Summary", "down");
    down.focus();
    fireEvent.click(down);
    expect(sections()["Dictated sections (Notes)"]).toEqual([
      "Reasons",
      "Summary",
      "Decision",
    ]);
    await waitFor(() =>
      expect(status()).toBe("Summary moved down, now 2 of 3")
    );
    expect(document.activeElement).toBe(arrow("Summary", "down"));
    expect(sections().Questions).toEqual(["Reference", "Hearing", "RefCopy"]);
  });

  it("is an edit: the Save bar appears, Discard puts the order back", async () => {
    await open();
    expect(document.querySelector('[data-slot="save-bar"]')).toBeNull();
    fireEvent.click(arrow("Reference", "down"));
    expect(document.querySelector('[data-slot="save-bar"]')).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(sections().Questions).toEqual(["Reference", "Hearing", "RefCopy"]);
  });

  it("allows no move while a save is under way", async () => {
    await open();
    fireEvent.click(arrow("Reference", "down"));
    let release: (v: ApiAnswer) => void = () => undefined;
    request.mockImplementation(
      async (endpoint: string, options?: RequestInit): Promise<ApiAnswer> => {
        if (options?.method === "PUT")
          return new Promise<ApiAnswer>((resolve) => {
            release = resolve;
          });
        throw new Error(`Unexpected ${endpoint}`);
      }
    );
    fireEvent.click(saveButton());
    await waitFor(() => expect(arrow("Hearing", "up").disabled).toBe(true));
    release({ data: TEMPLATE });
  });
});

describe("Add a group of questions", () => {
  const openDialog = () =>
    fireEvent.click(
      screen.getByRole("button", { name: "Add a group of questions" })
    );
  const nameInput = () =>
    screen.getByRole("textbox", { name: "Group name" }) as HTMLInputElement;
  const submit = () =>
    fireEvent.click(screen.getByRole("button", { name: "Add group" }));

  it("opens a dialog with its title, its sub, the name field in focus, Cancel and Add group", async () => {
    await open();
    openDialog();
    const dialog = await screen.findByRole("dialog", {
      name: "Add a group of questions",
    });
    expect(
      within(dialog).getByText(
        "Groups are the headed sections of the hearing’s Details form, for example “Parties”."
      )
    ).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(nameInput()));
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeTruthy();
    expect(
      within(dialog).getByRole("button", { name: "Add group" })
    ).toBeTruthy();
  });

  it("asks for a name, in an error summary and under the field", async () => {
    await open();
    openDialog();
    await screen.findByRole("dialog");
    nameInput().focus();
    fireEvent.change(nameInput(), { target: { value: "   " } });
    submit();
    const summary = await screen.findByRole("alert");
    expect(within(summary).getByRole("link").textContent).toBe(
      ENTER_A_GROUP_NAME
    );
    expect(ENTER_A_GROUP_NAME).toBe("Enter a name for the group");
    // The message is also under the field, which is marked invalid and described by it.
    expect(nameInput().getAttribute("aria-invalid")).toBe("true");
    const described = document.getElementById(
      nameInput().getAttribute("aria-describedby") ?? ""
    );
    expect(described?.textContent).toContain(ENTER_A_GROUP_NAME);
    // Focus is on the summary.
    await waitFor(() => expect(document.activeElement).toBe(summary));
    // The summary's link goes to the field.
    fireEvent.click(within(summary).getByRole("link"));
    expect(document.activeElement).toBe(nameInput());
  });

  it("refuses a name the template has, whatever the case, the default group's included", async () => {
    await open();
    openDialog();
    await screen.findByRole("dialog");
    for (const taken of ["parties", "PARTIES ", "questions"]) {
      fireEvent.change(nameInput(), { target: { value: taken } });
      submit();
      const summary = await screen.findByRole("alert");
      expect(within(summary).getByRole("link").textContent).toBe(
        GROUP_NAME_TAKEN
      );
      expect(nameInput().getAttribute("aria-invalid")).toBe("true");
    }
    expect(GROUP_NAME_TAKEN).toBe(
      "This template already has a group with that name"
    );
    // Typing clears the message.
    fireEvent.change(nameInput(), { target: { value: "Decision" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("adds the group last with 'No questions in this group', returns focus to the button and announces it", async () => {
    await open();
    openDialog();
    await screen.findByRole("dialog");
    fireEvent.change(nameInput(), { target: { value: "  Decision " } });
    submit();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(Object.keys(sections())).toEqual([
      "Questions",
      "Questions · Parties",
      "Questions · Decision",
      "Filled in by BenchNotes",
      "Dictated sections (Notes)",
    ]);
    expect(sections()["Questions · Decision"]).toEqual([]);
    expect(screen.getByText("No questions in this group")).toBeTruthy();
    expect(
      screen.getByText("A group with no questions is not saved.")
    ).toBeTruthy();
    await waitFor(() => expect(status()).toBe("Group Decision added"));
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Add a group of questions" })
    );
    // An edit, until Save: the bar is there.
    expect(document.querySelector('[data-slot="save-bar"]')).not.toBeNull();
  });

  it("closes on Cancel and on Escape without adding anything, focus back on the button", async () => {
    await open();
    openDialog();
    await screen.findByRole("dialog");
    fireEvent.change(nameInput(), { target: { value: "Decision" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Add a group of questions" })
    );
    expect(screen.queryByText("Questions · Decision")).toBeNull();
    // Reopened, the name is empty again.
    openDialog();
    await screen.findByRole("dialog");
    expect(nameInput().value).toBe("");
    fireEvent.keyDown(nameInput(), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.querySelector('[data-slot="save-bar"]')).toBeNull();
  });

  it("is not stored while it holds no question: a save sends no trace of it and the group goes", async () => {
    await open();
    openDialog();
    await screen.findByRole("dialog");
    fireEvent.change(nameInput(), { target: { value: "Outcome" } });
    submit();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(saveButton());
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(JSON.stringify(puts()[0])).not.toContain("Outcome");
    await waitFor(() =>
      expect(screen.queryByText("Questions · Outcome")).toBeNull()
    );
    expect(document.querySelector('[data-slot="save-bar"]')).toBeNull();
  });
});

describe("Group on the judge's form", () => {
  it("lists the groups, the default one as Questions, and puts the question at the end of the chosen group", async () => {
    await open();
    const select = groupSelect() as HTMLSelectElement;
    expect(select).not.toBeNull();
    expect(
      screen.getByText("Group on the judge’s form").tagName.toLowerCase()
    ).toBe("label");
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual([
      "Questions",
      "Parties",
    ]);
    expect(select.value).toBe("");
    select.focus();
    fireEvent.change(select, { target: { value: "Parties" } });
    expect(sections()["Questions · Parties"]).toEqual([
      "Party1",
      "Party2",
      "Party3",
      "Reference",
    ]);
    expect(sections().Questions).toEqual(["Hearing", "RefCopy"]);
    await waitFor(() =>
      expect(status()).toBe("Case reference moved to Parties")
    );
    expect(document.activeElement).toBe(groupSelect());
    expect(groupSelect()?.value).toBe("Parties");
    // Saved: in its new place with its group; the others carry none.
    fireEvent.click(saveButton());
    await waitFor(() => expect(puts()).toHaveLength(1));
    const fields = puts()[0].fields as TemplateField[];
    expect(fields.map((f) => f.tag)).toEqual([
      "Hearing",
      "Wording",
      "Party1",
      "Party2",
      "Party3",
      "Reference",
      "RefCopy",
      "Echo",
      "Summary",
      "Reasons",
      "Decision",
    ]);
    expect(
      fields.filter((f) => "group" in f).map((f) => [f.tag, f.group])
    ).toEqual([
      ["Party1", "Parties"],
      ["Party2", "Parties"],
      ["Party3", "Parties"],
      ["Reference", "Parties"],
    ]);
  });

  it("offers a group that was just added, and moves the question into it, last", async () => {
    await open();
    fireEvent.click(
      screen.getByRole("button", { name: "Add a group of questions" })
    );
    await screen.findByRole("dialog");
    fireEvent.change(screen.getByRole("textbox", { name: "Group name" }), {
      target: { value: "Decision" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add group" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(
      Array.from((groupSelect() as HTMLSelectElement).options).map(
        (o) => o.textContent
      )
    ).toEqual(["Questions", "Parties", "Decision"]);
    fireEvent.change(groupSelect() as HTMLSelectElement, {
      target: { value: "Decision" },
    });
    expect(sections()["Questions · Decision"]).toEqual(["Reference"]);
    expect(
      screen.queryByText("A group with no questions is not saved.")
    ).toBeNull();
    await waitFor(() =>
      expect(status()).toBe("Case reference moved to Decision")
    );
  });

  it("moves a question back to the default group, which drops its group at save", async () => {
    await open();
    fireEvent.click(select("Party1"));
    await screen.findByRole("heading", { level: 2, name: "First party" });
    fireEvent.change(groupSelect() as HTMLSelectElement, {
      target: { value: "" },
    });
    await waitFor(() =>
      expect(status()).toBe("First party moved to Questions")
    );
    expect(sections().Questions).toEqual([
      "Reference",
      "Hearing",
      "RefCopy",
      "Party1",
    ]);
    fireEvent.click(saveButton());
    await waitFor(() => expect(puts()).toHaveLength(1));
    const party1 = puts()[0].fields.find(
      (f: TemplateField) => f.tag === "Party1"
    );
    expect(party1).not.toHaveProperty("group");
  });

  it("keeps a group its last question left, empty, until Save, and says it is not saved", async () => {
    const one: AdminTemplate = {
      ...TEMPLATE,
      fields: FIELDS.filter((f) => f.tag !== "Party2" && f.tag !== "Party3"),
    };
    await open(one);
    fireEvent.click(select("Party1"));
    await screen.findByRole("heading", { level: 2, name: "First party" });
    fireEvent.change(groupSelect() as HTMLSelectElement, {
      target: { value: "" },
    });
    expect(sections()["Questions · Parties"]).toEqual([]);
    expect(
      screen.getByText("A group with no questions is not saved.")
    ).toBeTruthy();
    fireEvent.click(saveButton());
    await waitFor(() => expect(puts()).toHaveLength(1));
    await waitFor(() =>
      expect(screen.queryByText("Questions · Parties")).toBeNull()
    );
  });

  it("is on a Same as box that repeats a question, and not on one BenchNotes fills in", async () => {
    await open();
    fireEvent.click(select("RefCopy"));
    await screen.findByRole("heading", { level: 2, name: "Reference again" });
    expect(groupSelect()).not.toBeNull();
    fireEvent.change(groupSelect() as HTMLSelectElement, {
      target: { value: "Parties" },
    });
    expect(sections()["Questions · Parties"]).toContain("RefCopy");
    fireEvent.click(select("Echo"));
    await screen.findByRole("heading", { level: 2, name: "Wording again" });
    expect(groupSelect()).toBeNull();
    fireEvent.click(select("Wording"));
    await screen.findByRole("heading", { level: 2, name: "Wording" });
    expect(groupSelect()).toBeNull();
    fireEvent.click(select("Summary"));
    await screen.findByRole("heading", { level: 2, name: "Summary" });
    expect(groupSelect()).toBeNull();
  });
});

describe("what is saved", () => {
  it("carries `group` only where it is set: a template with no groups sends none", async () => {
    const plain: AdminTemplate = {
      ...TEMPLATE,
      fields: FIELDS.map(({ group: _group, ...rest }) => rest),
    };
    await open(plain);
    fireEvent.click(arrow("Reference", "down"));
    fireEvent.click(saveButton());
    await waitFor(() => expect(puts()).toHaveLength(1));
    const body = puts()[0];
    for (const f of body.fields) expect(f).not.toHaveProperty("group");
    expect(JSON.stringify(body)).not.toContain("group");
  });
});

describe("the judge's form", () => {
  const formField = (
    tag: string,
    group?: string | null
  ): AvailableTemplate["fields"][number] => ({
    tag,
    label: tag,
    type: "text",
    required: false,
    options: [],
    ...(group !== undefined && { group }),
  });
  const show = (
    fields: AvailableTemplate["fields"],
    headingLevel?: 2 | 3 | 5
  ) => {
    const template: AvailableTemplate = {
      id: "t1",
      name: "Judgment",
      service: null,
      fields,
    };
    return render(
      <TemplateForm
        templates={[template]}
        templateId="t1"
        onTemplateChange={vi.fn()}
        values={{}}
        onValuesChange={vi.fn()}
        errors={{}}
        onClear={vi.fn()}
        headingLevel={headingLevel}
      />
    );
  };

  it("draws a fieldset with a legend heading for each group, in the order of first appearance", () => {
    show([
      formField("Ref"),
      formField("A", "Parties"),
      formField("Date"),
      formField("B", "Parties"),
      formField("C", "Decision"),
    ]);
    const groups = screen.getAllByRole("group");
    expect(groups.map((g) => g.querySelector("legend")?.textContent)).toEqual([
      "Questions",
      "Parties",
      "Decision",
    ]);
    // One level below the form's own "Hearing details".
    expect(
      screen.getByRole("heading", { level: 2, name: "Hearing details" })
    ).toBeTruthy();
    expect(
      screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)
    ).toEqual(["Questions", "Parties", "Decision"]);
    // The questions are in their group's fieldset, in `fields` order within it.
    expect(
      within(groups[1])
        .getAllByRole("textbox")
        .map((t) => t.id.length > 0)
    ).toEqual([true, true]);
    expect(within(groups[1]).getByText("A")).toBeTruthy();
    expect(within(groups[1]).getByText("B")).toBeTruthy();
    expect(within(groups[0]).getByText("Date")).toBeTruthy();
  });

  it("follows the form's heading level", () => {
    show([formField("A", "Parties")], 3);
    expect(
      screen.getByRole("heading", { level: 4, name: "Parties" })
    ).toBeTruthy();
    cleanup();
    show([formField("A", "Parties")], 5);
    expect(
      screen.getByRole("heading", { level: 6, name: "Parties" })
    ).toBeTruthy();
  });

  it("draws no group and no heading for a template with none, or with a blank or null group", () => {
    show([formField("A"), formField("B", null), formField("C", "  ")]);
    expect(screen.queryAllByRole("group")).toHaveLength(0);
    expect(screen.queryAllByRole("heading", { level: 3 })).toHaveLength(0);
    expect(screen.getAllByRole("textbox")).toHaveLength(3);
    expect(groupsOfForm([formField("A"), formField("B", null)])).toBeNull();
  });

  it("keeps every question's place for the page's ids when grouped", () => {
    const grouped = groupsOfForm([
      formField("A", "X"),
      formField("B"),
      formField("C", "X"),
    ]);
    expect(grouped).toEqual([
      { name: "X", indexes: [0, 2] },
      { name: "Questions", indexes: [1] },
    ]);
  });
});
