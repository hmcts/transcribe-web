import { readFileSync } from "node:fs";
import { join } from "node:path";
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
import AdminPage from "@/app/admin/page";
import FieldsPage from "@/app/admin/templates/[templateId]/fields/page";
import TemplateLayout from "@/app/admin/templates/[templateId]/layout";
import TemplatesLayout from "@/app/admin/templates/layout";
import TemplatesIndexPage from "@/app/admin/templates/page";
import { TemplatesEditor } from "@/components/admin/templates-editor";
import { LiveRegions } from "@/components/shell/live-regions";
import { apiClient } from "@/lib/api-client";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import { clearedDetails, detailsFittingForm } from "@/lib/template-preview";
import type {
  AdminTemplate,
  AvailableTemplate,
  TemplateContentList,
  TemplateField,
} from "@/lib/templates-api";
import { ME } from "../access-helpers";
import { IAC } from "../jurisdiction-helpers";

// DIAAT-563 templates-29 (D18, AC-X1 to AC-X16, S-0.4): the parity pack. It proves the redesigned
// Fields step lost nothing the live editor does, and it holds the lists the parity checklist in
// decisions/templates-29-parity-pack.md is made from:
//
//  1. payload parity: for a template with a field of each of the 11 types, the live editor and the
//     new Fields step send the same request body on Save, unchanged and after one edit per type;
//  2. the flag matrix: both flags off, templates_redesign on, both on;
//  3. the test map: every `it` of tests/unit/templates-editor.test.tsx against its ported test (or a
//     written reason), and every checklist row against tests that exist;
//  4. the live preview rule for dates, which the old file tested and the new preview tests do not.

const state = vi.hoisted(() => ({
  redesign: true,
  versioning: false,
  persona: null as unknown,
  search: "",
  pathname: "/admin/templates/t1/fields",
}));
const replace = vi.hoisted(() => vi.fn());

vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(
    () => state.persona as typeof ME.jurisdictionAdministrator
  )
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => jurisdictionContextValue(IAC, [IAC]),
}));
vi.mock("@/hooks/use-templates-redesign", () => ({
  useTemplatesRedesign: () => ({ enabled: state.redesign, loaded: true }),
}));
// The combined value the screens read: off while templates_redesign is off (the provider's own
// rule is tested in tests/unit/runtime-flags.test.tsx).
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useTemplateVersioning: () => state.redesign && state.versioning,
}));
vi.mock("@/hooks/use-manage-flag", () => ({
  useManageFlag: () => ({ enabled: false, loaded: true }),
}));
vi.mock("@/components/admin/approvals-panel", () => ({
  ApprovalsPanel: () => <p>panel:approvals</p>,
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ push: vi.fn(), replace }),
  usePathname: () => state.pathname,
  useParams: () => ({ templateId: "t1" }),
  useSearchParams: () => new URLSearchParams(state.search),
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

// Each payload test renders the live editor and then the new step, 11 fields each, with the Radix
// selects of the live table: 3 to 5 s on a busy machine, past the 5 s default.
vi.setConfig({ testTimeout: 30_000 });

// Radix Select (the live editor uses it) needs DOM APIs jsdom does not have.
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

// Fixtures -----------------------------------------------------------------------------------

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

const LISTS: TemplateContentList[] = [
  {
    id: "hearings",
    name: "Hearings",
    parts: [
      { id: "wording", name: "Wording", tag: "Wording", kind: "long_text" },
      { id: "rooms", name: "Rooms", tag: "Rooms", kind: "lines" },
    ],
    items: [
      { id: "cvp", title: "Video (CVP)", retired: false },
      { id: "phone", title: "Telephone", retired: false },
    ],
  },
];

/** One field of each of the 11 types. The questions come first, then Copy (a Same as box repeating
 * a question is on the judge's form too), so a question put in a group keeps its place. */
const ELEVEN: TemplateField[] = [
  field("Reference"),
  field("Notes", { type: "long_text", required: false }),
  field("HearingDate", { type: "date" }),
  field("Witnesses", { type: "number", required: false }),
  field("Interpreter", { type: "yes_no" }),
  field("Outcome", {
    type: "dropdown",
    options: ["Allowed", "Dismissed"],
  }),
  field("Frameworks", {
    type: "multi_select",
    content_list: "hearings",
    part: "rooms",
    print_as: "lines",
    text_before: "Heard by:",
    empty_text: "No one",
  }),
  field("Copy", { type: "same_as", same_as: "Reference", required: false }),
  field("Narrative", {
    type: "written",
    required: false,
    rules: [
      { field: "", answer: "", text: "The hearing took place." },
      {
        field: "Interpreter",
        answer: "yes",
        text: "An interpreter attended.",
      },
    ],
  }),
  field("Rooms", {
    type: "from_list",
    required: false,
    question: "Frameworks",
    part: "rooms",
    print_as: "comma",
  }),
  field("Summary", { type: "dictated", required: false }),
];

/** The 11 types, each with the tag of the field that has it. */
const TYPE_TAGS: [string, string][] = [
  ["text", "Reference"],
  ["long_text", "Notes"],
  ["date", "HearingDate"],
  ["number", "Witnesses"],
  ["yes_no", "Interpreter"],
  ["dropdown", "Outcome"],
  ["multi_select", "Frameworks"],
  ["same_as", "Copy"],
  ["written", "Narrative"],
  ["from_list", "Rooms"],
  ["dictated", "Summary"],
];

const templateOf = (
  fields: TemplateField[],
  extra: Partial<AdminTemplate> = {}
): AdminTemplate => ({
  id: "t1",
  name: "Parity template",
  service: null,
  file_name: "Parity template.docx",
  stage: "draft",
  sign_off: null,
  boxes: fields.map((f) => box(f.tag)),
  fields,
  problems: [],
  version: "v1",
  shared_as_base: false,
  ...extra,
});

type ApiAnswer = Parameters<typeof request.mockResolvedValue>[0];

/** A small fake of the API's template routes. */
function serve(template: AdminTemplate) {
  let saved = template;
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit): Promise<ApiAnswer> => {
      const method = options?.method ?? "GET";
      if (endpoint === "/admin/jurisdictions/IAC/templates" && method === "GET")
        return { data: [saved] };
      if (endpoint === "/admin/jurisdictions/IAC/content-lists")
        return { data: LISTS };
      if (
        endpoint === `/admin/jurisdictions/IAC/templates/${template.id}` &&
        method === "PUT"
      ) {
        const body = JSON.parse(String(options?.body));
        saved = {
          ...saved,
          name: body.name,
          fields: body.fields,
          version: `v${Number(saved.version.slice(1)) + 1}`,
        };
        return { data: saved };
      }
      throw new Error(`Unexpected ${method} ${endpoint}`);
    }
  );
}

const putCalls = () =>
  request.mock.calls.filter(([, options]) => options?.method === "PUT");

beforeEach(() => {
  state.redesign = true;
  state.versioning = false;
  state.persona = ME.jurisdictionAdministrator;
  state.search = "";
  replace.mockReset();
  request.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// The two editors ------------------------------------------------------------------------------

interface Edit {
  /** In the live editor: every field is in one table, inside the region. */
  live?: (
    region: HTMLElement,
    user: ReturnType<typeof userEvent.setup>
  ) => unknown;
  /** In the new Fields step: choose the box, then change its settings. */
  next?: () => unknown;
}

interface Sent {
  body: Record<string, unknown> & { fields: Record<string, unknown>[] };
  headers: unknown;
}

function sentOnce(): Sent {
  const calls = putCalls();
  expect(calls).toHaveLength(1);
  const [, options] = calls[0];
  return {
    body: JSON.parse(String(options?.body)),
    headers: options?.headers,
  };
}

/** The live editor opened on the template, the edit made, Save pressed: what it sent. */
async function savedByLive(
  template: AdminTemplate,
  edit: Edit = {}
): Promise<Sent> {
  serve(template);
  const user = userEvent.setup();
  const view = render(<TemplatesEditor code="IAC" />);
  await user.click(await screen.findByRole("button", { name: template.name }));
  const region = await screen.findByRole("region", {
    name: `Fields of ${template.name}`,
  });
  await edit.live?.(region, user);
  await user.click(within(region).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(putCalls()).toHaveLength(1));
  const sent = sentOnce();
  view.unmount();
  cleanup();
  request.mockReset();
  return sent;
}

/** The new Fields step on the same template, the same edit, Save changes: what it sent. */
async function savedByNew(
  template: AdminTemplate,
  edit: Edit = {}
): Promise<Sent> {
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
  await screen.findByRole("heading", {
    level: 2,
    name: template.fields[0].label,
  });
  await edit.next?.();
  fireEvent.click(await screen.findByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(putCalls()).toHaveLength(1));
  const sent = sentOnce();
  cleanup();
  request.mockReset();
  return sent;
}

/** Both editors, the same template and edit: the two request bodies. */
async function bothSend(template: AdminTemplate, edit: Edit = {}) {
  const live = await savedByLive(template, edit);
  const next = await savedByNew(template, edit);
  return { live, next };
}

const OCTET = { "Content-Type": "application/octet-stream" };

// The new Fields step's controls.
const rowOf = (tag: string) =>
  within(
    screen.getByRole("heading", { name: "Boxes in the Word file" })
      .parentElement as HTMLElement
  ).getByRole("button", {
    name: (accessible) =>
      !accessible.startsWith("Move ") && accessible.startsWith(tag),
  });
const choose = (tag: string) => fireEvent.click(rowOf(tag));
const byId = (id: string) => document.getElementById(id) as HTMLElement;
// The live table row of a field: its settings are in the same row as its label box.
const liveRow = (region: HTMLElement, tag: string) =>
  within(
    within(region)
      .getByLabelText(`Label of box ${tag}`)
      .closest("tr") as HTMLElement
  );
const type = (target: HTMLElement, value: string) =>
  fireEvent.change(target, { target: { value } });

/** Choose the type in the live editor's Radix select. */
async function liveRetype(
  region: HTMLElement,
  user: ReturnType<typeof userEvent.setup>,
  label: string,
  option: string
) {
  await user.click(
    within(region).getByRole("combobox", { name: `Type of ${label}` })
  );
  await user.click(await screen.findByRole("option", { name: option }));
}

// 1. Payload parity ---------------------------------------------------------------------------

describe("payload parity: the live editor and the Fields step send the same body", () => {
  const TEMPLATE = templateOf(ELEVEN);

  it("has a field of each of the 11 types", () => {
    expect(TYPE_TAGS.map(([t]) => t).sort()).toEqual(
      [
        "text",
        "long_text",
        "date",
        "number",
        "yes_no",
        "dropdown",
        "multi_select",
        "written",
        "from_list",
        "dictated",
        "same_as",
      ].sort()
    );
    for (const [kind, tag] of TYPE_TAGS) {
      expect(TEMPLATE.fields.find((f) => f.tag === tag)?.type).toBe(kind);
    }
  });

  // The Fields step offers Save only once something is edited. "Change nothing" is therefore the
  // one edit that is never stored: a group that holds no question (SD-4).
  const noEdit: Edit = {
    next: async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Add a group of questions" })
      );
      const name = await screen.findByRole("textbox", { name: "Group name" });
      fireEvent.change(name, { target: { value: "Parties" } });
      fireEvent.click(screen.getByRole("button", { name: "Add group" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    },
  };

  it("sends the same body for all 11 types when nothing was changed, as octet-stream", async () => {
    const { live, next } = await bothSend(TEMPLATE, noEdit);
    expect(next.body).toEqual(live.body);
    expect(Object.keys(next.body)).toEqual(Object.keys(live.body));
    // P-3: the body goes as octet-stream, past the WAF, in both.
    expect(live.headers).toEqual(OCTET);
    expect(next.headers).toEqual(OCTET);
    // Every one of the 11 types is in the body, with only the settings of its type.
    expect(next.body.fields.map((f) => f.type)).toEqual(
      ELEVEN.map((f) => f.type)
    );
    expect(next.body).toMatchObject({
      name: "Parity template",
      service: null,
      stage: "draft",
      shared_as_base: false,
      version: "v1",
    });
    expect(JSON.stringify(next.body)).not.toContain("Parties");
    // The four types the judge is not asked are not required, `source` is null for all.
    for (const f of next.body.fields) expect(f.source).toBeNull();
    for (const tag of ["Narrative", "Rooms", "Summary", "Copy"]) {
      expect(next.body.fields.find((f) => f.tag === tag)?.required).toBe(false);
    }
  });

  it.each(
    TYPE_TAGS
  )("sends the same body after the label of the %s box is changed", async (_kind, tag) => {
    const { live, next } = await bothSend(TEMPLATE, {
      live: (region) =>
        fireEvent.change(within(region).getByLabelText(`Label of box ${tag}`), {
          target: { value: `${tag} (changed)` },
        }),
      next: () => {
        choose(tag);
        fireEvent.change(byId("te-label"), {
          target: { value: `${tag} (changed)` },
        });
      },
    });
    expect(next.body).toEqual(live.body);
    expect(Object.keys(next.body)).toEqual(Object.keys(live.body));
    expect(next.body.fields.find((f) => f.tag === tag)?.label).toBe(
      `${tag} (changed)`
    );
    expect(live.headers).toEqual(OCTET);
    expect(next.headers).toEqual(OCTET);
  });

  const SETTINGS: [
    string,
    Edit,
    (f: Record<string, unknown>) => void,
    string,
  ][] = [
    [
      "the options of Choose one (blank lines dropped)",
      {
        live: (region) =>
          fireEvent.change(
            within(region).getByLabelText("Options for Outcome"),
            {
              target: { value: "Allowed\n  \nDismissed\nWithdrawn" },
            }
          ),
        next: () => {
          choose("Outcome");
          fireEvent.change(screen.getByLabelText("Options"), {
            target: { value: "Allowed\n  \nDismissed\nWithdrawn" },
          });
        },
      },
      (f) => expect(f.options).toEqual(["Allowed", "Dismissed", "Withdrawn"]),
      "Outcome",
    ],
    [
      "a print setting of Choose several (text before it)",
      {
        live: (region) =>
          fireEvent.change(
            liveRow(region, "Frameworks").getByLabelText(/^Text before it/),
            { target: { value: "Heard by video:" } }
          ),
        next: () => {
          choose("Frameworks");
          fireEvent.change(screen.getByLabelText(/^Text before it/), {
            target: { value: "Heard by video:" },
          });
        },
      },
      (f) => expect(f.text_before).toBe("Heard by video:"),
      "Frameworks",
    ],
    [
      "a print setting of From a list (text when nothing is chosen)",
      {
        live: (region) =>
          fireEvent.change(
            liveRow(region, "Rooms").getByLabelText(/nothing is chosen/),
            { target: { value: "None" } }
          ),
        next: () => {
          choose("Rooms");
          fireEvent.change(screen.getByLabelText(/nothing is chosen/), {
            target: { value: "None" },
          });
        },
      },
      (f) => expect(f.empty_text).toBe("None"),
      "Rooms",
    ],
    [
      "a paragraph of Text written here",
      {
        live: (region) =>
          fireEvent.change(
            within(region).getByLabelText("Text of paragraph 1 of Narrative"),
            { target: { value: "The hearing was held by video." } }
          ),
        next: () => {
          choose("Narrative");
          fireEvent.change(byId("te-rule0"), {
            target: { value: "The hearing was held by video." },
          });
        },
      },
      (f) =>
        expect(f.rules).toEqual([
          {
            field: "",
            answer: "",
            text: "The hearing was held by video.",
          },
          {
            field: "Interpreter",
            answer: "yes",
            text: "An interpreter attended.",
          },
        ]),
      "Narrative",
    ],
    [
      "a question made optional",
      {
        live: async (region, user) => {
          await user.click(
            within(region).getByRole("combobox", {
              name: "Is Interpreter required",
            })
          );
          await user.click(
            await screen.findByRole("option", { name: "Optional" })
          );
        },
        next: () => {
          choose("Interpreter");
          fireEvent.click(
            screen.getByRole("checkbox", { name: /^Judges must answer this/ })
          );
        },
      },
      (f) => expect(f.required).toBe(false),
      "Interpreter",
    ],
    [
      "hiding the title of a Short text on Hearing Details",
      {
        live: (region) =>
          fireEvent.click(
            liveRow(region, "Reference").getByRole("checkbox", {
              name: /^Hide title on Hearing Details/,
            })
          ),
        next: () =>
          fireEvent.click(
            screen.getByRole("checkbox", {
              name: /^Hide title on Hearing Details/,
            })
          ),
      },
      (f) => expect(f.hide_label).toBe(true),
      "Reference",
    ],
  ];

  it.each(
    SETTINGS
  )("sends the same body after %s is changed", async (_name, edit, check, tag) => {
    const { live, next } = await bothSend(TEMPLATE, edit);
    expect(next.body).toEqual(live.body);
    expect(Object.keys(next.body)).toEqual(Object.keys(live.body));
    check(next.body.fields.find((f) => f.tag === tag) ?? {});
  });

  it("sends the same body after Long text is retyped Short text, and Dictated section Text written here", async () => {
    const { live, next } = await bothSend(TEMPLATE, {
      live: async (region, user) => {
        await liveRetype(region, user, "Notes", "Short text");
        await liveRetype(region, user, "Summary", "Text written here");
      },
      next: () => {
        choose("Notes");
        type(byId("te-type"), "text");
        choose("Summary");
        type(byId("te-type"), "written");
      },
    });
    expect(next.body).toEqual(live.body);
    expect(next.body.fields.find((f) => f.tag === "Notes")?.type).toBe("text");
    // Both start the new Text written here box with one empty paragraph to write.
    expect(next.body.fields.find((f) => f.tag === "Summary")).toMatchObject({
      type: "written",
      required: false,
      rules: [{ field: "", answer: "", text: "" }],
    });
  });

  it("differs only by `group` when a question is put in a group", async () => {
    const live = await savedByLive(TEMPLATE, noEdit);
    const next = await savedByNew(TEMPLATE, {
      next: async () => {
        choose("Copy");
        fireEvent.click(
          screen.getByRole("button", { name: "Add a group of questions" })
        );
        fireEvent.change(
          await screen.findByRole("textbox", { name: "Group name" }),
          { target: { value: "Parties" } }
        );
        fireEvent.click(screen.getByRole("button", { name: "Add group" }));
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        type(byId("te-group"), "Parties");
      },
    });
    const expected = structuredClone(live.body);
    const copy = expected.fields.find((f) => f.tag === "Copy");
    if (!copy) throw new Error("no Copy field");
    copy.group = "Parties";
    expect(next.body).toEqual(expected);
    // No other field carries a group, and the order is the live editor's.
    expect(
      next.body.fields.filter((f) => "group" in f).map((f) => f.tag)
    ).toEqual(["Copy"]);
    expect(next.body.fields.map((f) => f.tag)).toEqual(
      live.body.fields.map((f) => f.tag)
    );
  });

  it("sends a template with no group as the live editor did before groups existed (P-4: no `group` key)", async () => {
    const { next } = await bothSend(TEMPLATE, noEdit);
    for (const f of next.body.fields) expect(f).not.toHaveProperty("group");
  });

  it("sends the same body for a template saved before content lists (P-6: legacy legal_issues and benchnotes boxes)", async () => {
    const legacy = templateOf([
      field("Reference"),
      field("Issues", { type: "legal_issues", required: true }),
      field("Know", { type: "benchnotes", required: true }),
      field("Summary", { type: "dictated", required: false }),
    ]);
    const { live, next } = await bothSend(legacy, {
      live: (region) =>
        fireEvent.change(within(region).getByLabelText("Label of box Issues"), {
          target: { value: "Legal issues" },
        }),
      next: () => {
        choose("Issues");
        fireEvent.change(byId("te-label"), {
          target: { value: "Legal issues" },
        });
      },
    });
    expect(next.body).toEqual(live.body);
    // Today's behaviour, pinned: the web keeps the legacy types; the API reads them as the modern
    // ones (the API tests), so the first save stores the modern types.
    expect(next.body.fields[1]).toMatchObject({
      type: "legal_issues",
      required: true,
      options: [],
    });
    expect(next.body.fields[2]).toMatchObject({
      type: "benchnotes",
      required: false,
    });
  });
});

// 2. The flag matrix ------------------------------------------------------------------------------

describe("the flag matrix (P-1, D18)", () => {
  const WORKING = templateOf(ELEVEN.slice(0, 3), {
    stage: "live",
    sign_off: { service_lead: "A Lead", signed_off_at: "2026-11-12T10:00:00" },
    version: "v9",
    version_number: 6,
    live_version: 4,
    revision_stage: "draft",
  });

  const CASES: [string, boolean, boolean][] = [
    ["both flags off", false, false],
    [
      "template_versioning on with templates_redesign off (it has no effect)",
      false,
      true,
    ],
  ];

  it.each(
    CASES
  )("%s: /admin?tab=templates is the live editor, and /admin/templates is not a page", async (_name, redesign, versioning) => {
    state.redesign = redesign;
    state.versioning = versioning;
    state.search = "tab=templates";
    serve(templateOf(ELEVEN, { stage: "live", version_number: 6 }));
    render(<AdminPage />);
    expect(await screen.findByText("Templates of IAC")).toBeTruthy();
    expect(
      await screen.findByRole("button", { name: "Parity template" })
    ).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
    cleanup();

    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() =>
      render(
        <TemplatesLayout>
          <TemplatesIndexPage />
        </TemplatesLayout>
      )
    ).toThrow("NEXT_NOT_FOUND");
  });

  it("templates_redesign on, versioning off: the tab goes to the new list, and a Live template with a version in progress shows no version notice", async () => {
    state.redesign = true;
    state.versioning = false;
    state.search = "tab=templates";
    serve(WORKING);
    render(<AdminPage />);
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/admin/templates")
    );
    expect(screen.queryByText("Templates of IAC")).toBeNull();
    cleanup();

    render(
      <TemplatesLayout>
        <TemplateLayout>
          <FieldsPage />
        </TemplateLayout>
      </TemplatesLayout>
    );
    await screen.findByRole("heading", { level: 2, name: "Reference" });
    expect(document.querySelector('[data-slot="version-notice"]')).toBeNull();
    expect(document.querySelector('[data-slot="version-line"]')).toBeNull();
  });

  it("both on: the tab goes to the new list, and the version in progress is shown on the Fields step", async () => {
    state.redesign = true;
    state.versioning = true;
    state.search = "tab=templates";
    serve(WORKING);
    render(<AdminPage />);
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/admin/templates")
    );
    cleanup();

    render(
      <TemplatesLayout>
        <TemplateLayout>
          <FieldsPage />
        </TemplateLayout>
      </TemplatesLayout>
    );
    await screen.findByRole("heading", { level: 2, name: "Reference" });
    const notice = document.querySelector('[data-slot="version-notice"]');
    expect(notice?.textContent).toContain("You’re working on version 6");
    expect(notice?.textContent).toContain("Judges keep using version 4");
  });

  it("a person without templates.manage is shown neither editor", async () => {
    state.persona = ME.legalTextManager;
    state.redesign = true;
    render(
      <TemplatesLayout>
        <TemplatesIndexPage />
      </TemplatesLayout>
    );
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe(
      "This is not available in your role"
    );
    expect(request).not.toHaveBeenCalled();
  });
});

// 3. The preview rule for dates -----------------------------------------------------------------

describe("sample details (P-11, live test 'keeps a text answer as a date only when it is one')", () => {
  const form = (type: "text" | "date"): AvailableTemplate => ({
    id: "t1",
    name: "Parity template",
    service: null,
    fields: [
      {
        tag: "Reference",
        label: "Reference",
        type,
        required: true,
        options: [],
      },
    ],
  });
  const sample = () => {
    const today = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  };

  it("gives today's sample for a text answer that is not a calendar date once the box is a Date", () => {
    expect(
      detailsFittingForm(form("date"), { Reference: "2026-02-31" }).Reference
    ).toBe(sample());
  });

  it("keeps a text answer that is a date, without the spaces around it", () => {
    expect(
      detailsFittingForm(form("date"), { Reference: " 2026-02-03 " }).Reference
    ).toBe("2026-02-03");
  });

  it("keeps a cleared answer cleared", () => {
    expect(clearedDetails(form("date"))).toEqual({ Reference: undefined });
    expect(
      detailsFittingForm(form("date"), { Reference: undefined }).Reference
    ).toBe(undefined);
  });
});

// 4. The test map and the checklist --------------------------------------------------------------

const HERE = join(process.cwd(), "tests", "unit");
const source = (file: string) => readFileSync(join(HERE, file), "utf8");

/** The title of every `it(...)` and `it.each(...)(...)` of a test file, as written. */
function titlesOf(file: string): string[] {
  const titles: string[] = [];
  const pattern = /(?:\bit\(\s*|\)\(\s*)(["`])((?:\\.|(?!\1).)*)\1/g;
  const text = source(file);
  for (let m = pattern.exec(text); m; m = pattern.exec(text)) titles.push(m[2]);
  return titles;
}

interface Cited {
  file: string;
  title: string;
}
interface Ported {
  old: string;
  tests: Cited[];
  /** What differs, or why there is no one-to-one test. */
  reason?: string;
}
interface Row {
  id: string;
  source: string;
  item: string;
  where: string;
  tests: Cited[];
  /** Tests in the API repository, named but not run by this unit. */
  api?: string[];
  note?: string;
  browser: "checked" | "not checked";
  browserNote?: string;
}
const MAP = JSON.parse(source("templates-parity-map.json")) as {
  ported: Ported[];
  checklist: Row[];
};

describe("the test map: the live editor's tests against their ports", () => {
  it("lists every test of tests/unit/templates-editor.test.tsx, in order, none twice", () => {
    expect(MAP.ported.map((p) => p.old)).toEqual(
      titlesOf("templates-editor.test.tsx")
    );
  });

  it("gives each a port that exists, or a written reason, and a reason wherever the port is only partly the same", () => {
    for (const p of MAP.ported) {
      expect(
        p.tests.length > 0 || (p.reason ?? "").length > 20,
        `no port or reason for: ${p.old}`
      ).toBe(true);
      for (const t of p.tests) {
        expect(
          titlesOf(t.file),
          `${t.file} has no test "${t.title}" (ported from "${p.old}")`
        ).toContain(t.title);
      }
    }
  });

  it("does not map to a test of the live editor's own file", () => {
    for (const p of MAP.ported) {
      for (const t of p.tests) {
        expect(t.file).not.toBe("templates-editor.test.tsx");
      }
    }
  });
});

describe("the checklist rows", () => {
  it("has a row for each P-risk (P-1 to P-21) and each prototype matrix row (lines 4691 to 4711)", () => {
    const ids = MAP.checklist.map((r) => r.id);
    for (let n = 1; n <= 21; n += 1) expect(ids).toContain(`P-${n}`);
    for (let n = 1; n <= 21; n += 1) {
      expect(ids).toContain(`M-${n}`);
    }
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("names, for each row, where it is in the new UI, and tests that exist", () => {
    for (const row of MAP.checklist) {
      expect(row.where.length, `${row.id} has no place`).toBeGreaterThan(3);
      expect(row.item.length, `${row.id} has no item`).toBeGreaterThan(3);
      expect(
        row.tests.length > 0 || (row.api ?? []).length > 0 || row.note,
        `${row.id} has neither a test nor a note`
      ).toBeTruthy();
      for (const t of row.tests) {
        expect(
          titlesOf(t.file),
          `${row.id}: ${t.file} has no test "${t.title}"`
        ).toContain(t.title);
      }
    }
  });
});
