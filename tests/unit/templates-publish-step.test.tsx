import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TemplateLayout from "@/app/admin/templates/[templateId]/layout";
import PublishPage from "@/app/admin/templates/[templateId]/publish/page";
import TemplatesLayout from "@/app/admin/templates/layout";
import { useTemplates } from "@/components/admin/templates/template-provider";
import type { MeResponse } from "@/lib/access/types";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import {
  isMoveBack,
  moveBackText,
  moveBackTitle,
  needsSignOff,
  problemMessages,
  savedToast,
  stageChoices,
} from "@/lib/template-publish";
import {
  type AdminTemplate,
  TemplateRefusedError,
  type TemplateSave,
} from "@/lib/templates-api";
import { toast } from "@/lib/toast";
import { ME } from "../access-helpers";
import { IAC } from "../jurisdiction-helpers";

Element.prototype.scrollIntoView ??= vi.fn();
// user-event walks a radio group by name with CSS.escape, which jsdom lacks.
if (!globalThis.CSS?.escape) {
  vi.stubGlobal("CSS", { escape: (value: string) => value });
}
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

// DIAAT-563 templates-21: the Publish step: Draft, Test and Live, the service lead's sign-off,
// sharing, the name and service, the problems that block Test and Live, and the move-back question.

let persona: MeResponse = ME.jurisdictionAdministrator;
let params: Record<string, string> = { templateId: "dr" };
const push = vi.fn();
const replace = vi.fn();
const fetchTemplates = vi.fn();
const saveTemplate = vi.fn();

vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => persona)
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => jurisdictionContextValue(IAC, [IAC]),
}));
vi.mock("@/hooks/use-templates-redesign", () => ({
  useTemplatesRedesign: () => ({ enabled: true, loaded: true }),
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ push, replace }),
  usePathname: () => "/admin/templates/dr/publish",
  useParams: () => params,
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
vi.mock("@/lib/templates-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/templates-api")>()),
  fetchTemplates: (...args: unknown[]) => fetchTemplates(...args),
  saveTemplate: (...args: unknown[]) => saveTemplate(...args),
}));

const FIELDS = [
  {
    tag: "Reference",
    label: "Reference",
    type: "text",
    required: true,
    options: [],
  },
] as AdminTemplate["fields"];

const template = (extra: Record<string, unknown> = {}): AdminTemplate =>
  ({
    id: "dr",
    name: "Decision and reasons",
    service: "Protection appeals",
    file_name: "dr.docx",
    stage: "draft",
    sign_off: null,
    boxes: [],
    fields: FIELDS,
    problems: [],
    version: "v1",
    version_number: 4,
    shared_as_base: false,
    ...extra,
  }) as AdminTemplate;

const SIGNED = {
  service_lead: "A Lead",
  signed_off_at: "2026-11-12T10:00:00",
};

/** A step body that edits the working copy as the Fields step would. */
function FieldsEdit() {
  const t = useTemplates();
  return (
    <button
      type="button"
      onClick={() =>
        t.setWorking((d) => ({
          ...d,
          fields: d.fields.map((f) => ({ ...f, label: "Case number" })),
        }))
      }
    >
      Relabel a field on Fields
    </button>
  );
}

function renderStep() {
  return render(
    <TemplatesLayout>
      <TemplateLayout>
        <PublishPage />
        <FieldsEdit />
      </TemplateLayout>
    </TemplatesLayout>
  );
}

/** Open the step with one template served. The save answers with the body as the API's copy. */
async function open(t: AdminTemplate) {
  fetchTemplates.mockResolvedValue([t]);
  saveTemplate.mockImplementation(
    async (_code: string, _id: string, body: TemplateSave) => ({
      ...t,
      name: body.name,
      service: body.service,
      stage: body.stage,
      fields: body.fields,
      sign_off: body.sign_off
        ? {
            service_lead: body.sign_off.service_lead,
            signed_off_at: "2026-11-12T10:00:00",
          }
        : t.sign_off,
      shared_as_base: body.shared_as_base ?? t.shared_as_base,
      version: "v2",
    })
  );
  const user = userEvent.setup();
  renderStep();
  const save = await screen.findByRole("button", { name: "Save" });
  return { user, save };
}

const radio = (name: string) => screen.getByRole("radio", { name });
const sent = (): TemplateSave => saveTemplate.mock.calls[0][2];
const alert = () => screen.getByRole("alert");

beforeEach(() => {
  persona = ME.jurisdictionAdministrator;
  params = { templateId: "dr" };
  push.mockReset();
  replace.mockReset();
  fetchTemplates.mockReset();
  saveTemplate.mockReset();
  vi.mocked(toast.success).mockReset();
  vi.mocked(toast.error).mockReset();
  document.title = "";
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the words of the Publish step", () => {
  it("describes each stage in plain words", () => {
    expect(stageChoices("Employment Tribunal")).toEqual([
      {
        stage: "draft",
        title: "Draft",
        text: "No judge can choose it. Use this while you set it up.",
      },
      {
        stage: "test",
        title: "Test",
        text: "This jurisdiction’s test group and administrators can choose it. The test group is chosen in",
      },
      {
        stage: "live",
        title: "Live",
        text: "All Employment Tribunal judges can choose it.",
      },
    ]);
  });

  it("has a toast for each stage", () => {
    expect(savedToast("live")).toBe("Saved. Every judge can now choose it.");
    expect(savedToast("test")).toBe(
      "Saved. Your test group can now choose it."
    );
    expect(savedToast("draft")).toBe("Saved. It’s a draft.");
  });

  it("asks before taking a Live template away, and says hearings keep it", () => {
    expect(isMoveBack("live", "test")).toBe(true);
    expect(isMoveBack("live", "draft")).toBe(true);
    expect(isMoveBack("live", "live")).toBe(false);
    expect(isMoveBack("test", "draft")).toBe(false);
    expect(moveBackTitle("Decision", "test")).toBe("Move “Decision” to Test?");
    expect(moveBackText("test")).toBe(
      "Only the test group and administrators will be able to choose it for new hearings. Hearings that already use it keep it."
    );
    expect(moveBackText("draft")).toBe(
      "No judge will be able to choose it for new hearings. Hearings that already use it keep it."
    );
  });

  it("needs a sign-off when a template goes Live, not when a Live one is saved", () => {
    expect(needsSignOff(template({ stage: "test" }), "live")).toBe(true);
    expect(needsSignOff(template({ stage: "draft" }), "live")).toBe(true);
    expect(
      needsSignOff(template({ stage: "live", sign_off: SIGNED }), "live")
    ).toBe(false);
    expect(needsSignOff(template({ stage: "test" }), "test")).toBe(false);
  });

  it("reads the problems from problem_items, else from problems", () => {
    expect(
      problemMessages(
        template({
          problems: ["a"],
          problem_items: [
            { tag: "X", setting: "box", message: "a" },
            { tag: null, setting: "list", message: "b" },
          ],
        })
      )
    ).toEqual(["a", "b"]);
    expect(problemMessages(template({ problems: ["a"] }))).toEqual(["a"]);
    expect(
      problemMessages(template({ problems: ["a"], problem_items: [] }))
    ).toEqual([]);
  });
});

describe("the Publish step", () => {
  it("draws one card: name and service, who can choose it, sharing and Save", async () => {
    await open(template({ stage: "test" }));
    expect(document.title).toBe("Decision and reasons – Publish – BenchNotes");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(
      (screen.getByLabelText("Name judges choose it by") as HTMLInputElement)
        .value
    ).toBe("Decision and reasons");
    const service = screen.getByLabelText(
      "Service (where it applies) (optional)"
    ) as HTMLInputElement;
    expect(service.value).toBe("Protection appeals");
    expect(
      (screen.getByLabelText("Name judges choose it by") as HTMLInputElement)
        .maxLength
    ).toBe(200);

    const group = screen.getByRole("group", { name: "Who can choose it?" });
    expect(within(group).getByRole("heading", { level: 2 }).textContent).toBe(
      "Who can choose it?"
    );
    expect(within(group).getAllByRole("radio")).toHaveLength(3);
    expect((radio("Test") as HTMLInputElement).checked).toBe(true);
    expect(radio("Draft").getAttribute("aria-describedby")).toBeTruthy();
    expect(group.textContent).toContain(
      "No judge can choose it. Use this while you set it up."
    );
    expect(group.textContent).toContain(
      "All Immigration and Asylum Chamber judges can choose it."
    );
    expect(
      within(group).getByRole("link", { name: "People" }).getAttribute("href")
    ).toBe("/manage/people");
    expect(screen.getByRole("group", { name: "Sharing" })).toBeTruthy();
    // Name judges choose it by, Service: no sign-off while it does not go Live.
    expect(screen.queryByRole("group", { name: "Sign-off" })).toBeNull();
  });

  it("keeps the chosen card and its dot visible in forced colours", async () => {
    await open(template({ stage: "test" }));
    const card = (name: string) => radio(name).closest("label") as HTMLElement;

    // A card that is not chosen keeps a border and the ring of its dot in a system colour.
    for (const name of ["Draft", "Live"]) {
      expect(card(name).className).toContain(
        "forced-colors:border-[CanvasText]"
      );
      expect(card(name).className).not.toContain(
        "forced-colors:border-[Highlight]"
      );
      expect(
        card(name).querySelector("[aria-hidden='true']")?.className
      ).toContain("forced-colors:border-[CanvasText]");
    }
    // The chosen one has the thick Highlight border and the filled dot, drawn in a system
    // colour (a forced-colours page drops background colours, so the dot would vanish).
    expect(card("Test").className).toContain(
      "forced-colors:border-[Highlight]"
    );
    expect(card("Test").className).toContain("forced-colors:border-[3px]");
    const dots = document.querySelectorAll("[data-slot='stage-dot']");
    expect(dots).toHaveLength(1);
    expect(dots[0].className).toContain("forced-colors:bg-[CanvasText]");
    expect(card("Test").contains(dots[0])).toBe(true);
  });

  it("moves between the three cards with the arrow keys and saves nothing on the way", async () => {
    const { user } = await open(template({ stage: "draft" }));
    radio("Draft").focus();
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(radio("Test"));
    expect((radio("Test") as HTMLInputElement).checked).toBe(true);
    await user.keyboard("{ArrowDown}");
    expect((radio("Live") as HTMLInputElement).checked).toBe(true);
    await user.keyboard("{ArrowUp}");
    expect((radio("Test") as HTMLInputElement).checked).toBe(true);
    expect(saveTemplate).not.toHaveBeenCalled();
  });

  it("chooses a card by clicking its text, and does not save", async () => {
    const { user } = await open(template());
    await user.click(
      screen.getByText(
        "All Immigration and Asylum Chamber judges can choose it."
      )
    );
    expect((radio("Live") as HTMLInputElement).checked).toBe(true);
    expect(saveTemplate).not.toHaveBeenCalled();
  });

  it("puts a draft in the test group, sending the fields as the live editor does", async () => {
    const { user, save } = await open(template());
    await user.click(radio("Test"));
    await user.click(save);

    await waitFor(() => expect(saveTemplate).toHaveBeenCalledTimes(1));
    expect(saveTemplate.mock.calls[0].slice(0, 2)).toEqual(["IAC", "dr"]);
    expect(sent()).toMatchObject({
      name: "Decision and reasons",
      service: "Protection appeals",
      stage: "test",
      version: "v1",
      shared_as_base: false,
    });
    expect(sent().sign_off).toBeUndefined();
    expect(sent().fields).toEqual([
      expect.objectContaining({ tag: "Reference", source: null, options: [] }),
    ]);
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        "Saved. Your test group can now choose it."
      )
    );
  });

  it("also saves what was changed on the Fields step", async () => {
    const { user, save } = await open(template({ stage: "test" }));
    await user.click(
      screen.getByRole("button", { name: "Relabel a field on Fields" })
    );
    await user.click(save);
    await waitFor(() => expect(saveTemplate).toHaveBeenCalledTimes(1));
    expect(sent().fields[0]).toMatchObject({
      tag: "Reference",
      label: "Case number",
    });
  });

  it("sends the name and service as edited, and none when the service is cleared", async () => {
    const { user, save } = await open(template());
    const name = screen.getByLabelText("Name judges choose it by");
    await user.clear(name);
    await user.paste("Decision v5");
    await user.clear(screen.getByLabelText(/^Service \(where it applies\)/));
    await user.click(save);
    await waitFor(() => expect(saveTemplate).toHaveBeenCalledTimes(1));
    expect(sent()).toMatchObject({ name: "Decision v5", service: null });
  });

  it("keeps the focus on the h1 after a save, and shows each toast", async () => {
    const { user, save } = await open(template());
    await user.click(radio("Draft"));
    await user.click(save);
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Saved. It’s a draft.")
    );
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 1 })
    );
  });

  it("says when a save failed in plain words, and keeps the edits", async () => {
    const { user, save } = await open(template());
    saveTemplate.mockRejectedValue(
      new TemplateRefusedError("This template was changed meanwhile.", [], 409)
    );
    await user.click(radio("Test"));
    await user.click(save);
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "This template was changed meanwhile."
      )
    );
    expect((radio("Test") as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("the service lead's sign-off", () => {
  it("goes live only with the service lead's sign-off, then says who gave it", async () => {
    const { user, save } = await open(template({ stage: "test" }));
    await user.click(radio("Live"));

    const group = screen.getByRole("group", { name: "Sign-off" });
    expect(group.textContent).toContain(
      "A template can only go live once the service lead has signed off this version."
    );
    const name = within(group).getByLabelText("Service lead who signed it off");
    expect(name.getAttribute("autocomplete")).toBe("name");
    const tick = within(group).getByRole("checkbox", {
      name: "I confirm the service lead has signed off version 4",
    });

    // Both missing: inline and in a summary, nothing saved, focus on the first.
    await user.click(save);
    expect(saveTemplate).not.toHaveBeenCalled();
    const summary = alert();
    expect(
      within(summary).getByRole("heading", { name: "There's a problem" })
    ).toBeTruthy();
    expect(
      within(summary)
        .getAllByRole("link")
        .map((link) => link.textContent)
    ).toEqual([
      "Enter the name of the service lead who signed it off",
      "Confirm the service lead has signed off this version",
    ]);
    expect(group.textContent).toContain(
      "Enter the name of the service lead who signed it off"
    );
    expect(document.activeElement).toBe(name);
    expect(document.title).toBe(
      "Error: Decision and reasons – Publish – BenchNotes"
    );

    await user.click(name);
    await user.paste("A Lead");
    await user.click(tick);
    await user.click(save);

    await waitFor(() => expect(saveTemplate).toHaveBeenCalledTimes(1));
    expect(sent()).toMatchObject({
      stage: "live",
      sign_off: { service_lead: "A Lead", confirmed: true },
    });
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        "Saved. Every judge can now choose it."
      )
    );
    expect(
      await screen.findByText("Signed off by A Lead on 12 November 2026.")
    ).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Sign-off" })).toBeNull();
    expect(
      document.querySelector('[data-bn-badge][data-stage="live"]')?.textContent
    ).toBe("Live");
  });

  it("names only what is missing, and focuses the tick when only the tick is", async () => {
    const { user, save } = await open(template());
    await user.click(radio("Live"));
    await user.click(screen.getByLabelText("Service lead who signed it off"));
    await user.paste("A Lead");
    await user.click(save);
    expect(saveTemplate).not.toHaveBeenCalled();
    expect(
      within(alert())
        .getAllByRole("link")
        .map((link) => link.textContent)
    ).toEqual(["Confirm the service lead has signed off this version"]);
    expect(document.activeElement).toBe(
      screen.getByRole("checkbox", {
        name: "I confirm the service lead has signed off version 4",
      })
    );
  });

  it("names the missing service lead when only the tick is given", async () => {
    const { user, save } = await open(template());
    await user.click(radio("Live"));
    await user.click(screen.getByRole("checkbox", { name: /I confirm/ }));
    await user.click(save);
    expect(saveTemplate).not.toHaveBeenCalled();
    expect(
      within(alert())
        .getAllByRole("link")
        .map((link) => link.textContent)
    ).toEqual(["Enter the name of the service lead who signed it off"]);
    expect(document.activeElement).toBe(
      screen.getByLabelText("Service lead who signed it off")
    );
  });

  it("does not ask again when a live template is saved, and says who signed it off", async () => {
    const { user, save } = await open(
      template({ stage: "live", sign_off: SIGNED })
    );
    expect(
      screen.getByText("Signed off by A Lead on 12 November 2026.")
    ).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Sign-off" })).toBeNull();
    await user.type(screen.getByLabelText("Name judges choose it by"), "!");
    await user.click(save);
    await waitFor(() => expect(saveTemplate).toHaveBeenCalledTimes(1));
    expect(sent().stage).toBe("live");
    expect(sent().sign_off).toBeUndefined();
  });

  it("drops the sign-off fields when another card is chosen", async () => {
    const { user } = await open(template());
    await user.click(radio("Live"));
    expect(screen.getByRole("group", { name: "Sign-off" })).toBeTruthy();
    await user.click(radio("Test"));
    expect(screen.queryByRole("group", { name: "Sign-off" })).toBeNull();
  });
});

describe("sharing as a base", () => {
  it("shares a template as a base for other jurisdictions", async () => {
    const { user, save } = await open(template({ shared_as_base: false }));
    const box = screen.getByRole("checkbox", {
      name: "Let administrators in other jurisdictions start from a copy of this template",
    });
    expect(box.getAttribute("aria-describedby")).toBeTruthy();
    expect(
      screen.getByRole("group", { name: "Sharing" }).textContent
    ).toContain("Changes saved here later do not change their copies.");
    await user.click(box);
    await user.click(save);
    await waitFor(() => expect(saveTemplate).toHaveBeenCalledTimes(1));
    expect(sent().shared_as_base).toBe(true);
  });

  it("makes the sharing and sign-off confirmation checkboxes 24 px (AC-X4, WCAG 2.5.8)", async () => {
    const { user } = await open(template({ shared_as_base: false }));
    expect(
      screen.getByRole("checkbox", {
        name: "Let administrators in other jurisdictions start from a copy of this template",
      }).className
    ).toContain("size-6");
    await user.click(radio("Live"));
    expect(
      screen.getByRole("checkbox", { name: /^I confirm the service lead/ })
        .className
    ).toContain("size-6");
  });

  it("offers no sharing against an API from before it, and sends none", async () => {
    const { user, save } = await open(template({ shared_as_base: undefined }));
    expect(screen.queryByRole("group", { name: "Sharing" })).toBeNull();
    await user.click(save);
    await waitFor(() => expect(saveTemplate).toHaveBeenCalledTimes(1));
    expect(sent()).not.toHaveProperty("shared_as_base");
  });
});

describe("problems block Test and Live", () => {
  const PROBLEMS = {
    problems: ["Box “Hearing” needs a field", "Hearing centre has no options"],
    problem_items: [
      {
        tag: "Hearing",
        setting: "box",
        message: "Box “Hearing” needs a field",
      },
      {
        tag: "Centre",
        setting: "options",
        message: "Hearing centre has no options",
      },
    ],
  };

  it("stops Test and Live with a summary of the API's messages, and saves nothing", async () => {
    const { user, save } = await open(template(PROBLEMS));
    await user.click(radio("Test"));
    // Nothing is said until Save is pressed: choosing a card must not move focus.
    expect(screen.queryByRole("alert")).toBeNull();
    await user.click(save);

    expect(saveTemplate).not.toHaveBeenCalled();
    const summary = alert();
    expect(summary.getAttribute("tabindex")).toBe("-1");
    expect(document.activeElement).toBe(summary);
    expect(
      within(summary).getByRole("heading", { name: "There’s a problem" })
    ).toBeTruthy();
    expect(summary.textContent).toContain(
      "Fix these on the Fields step before this template can be tested or go live:"
    );
    expect(
      within(summary)
        .getAllByRole("listitem")
        .map((li) => li.textContent)
    ).toEqual(PROBLEMS.problems);
    expect(
      within(summary).getByRole("link", { name: "Fields" }).getAttribute("href")
    ).toBe("/admin/templates/dr/fields");
    expect(document.title).toBe(
      "Error: Decision and reasons – Publish – BenchNotes"
    );

    await user.click(radio("Live"));
    await user.click(save);
    expect(saveTemplate).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(alert());
  });

  it("still saves a Draft with problems", async () => {
    const { user, save } = await open(template({ ...PROBLEMS, stage: "test" }));
    await user.click(radio("Draft"));
    await user.click(save);
    await waitFor(() => expect(saveTemplate).toHaveBeenCalledTimes(1));
    expect(sent().stage).toBe("draft");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("takes the summary away when Draft is chosen", async () => {
    const { user, save } = await open(template(PROBLEMS));
    await user.click(radio("Test"));
    await user.click(save);
    expect(alert()).toBeTruthy();
    await user.click(radio("Draft"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.title).toBe("Decision and reasons – Publish – BenchNotes");
  });

  it("keeps focus on the card chosen after the summary was shown (Test, Save, Draft, Live)", async () => {
    const { user, save } = await open(template(PROBLEMS));
    await user.click(radio("Test"));
    await user.click(save);
    expect(document.activeElement).toBe(alert());
    await user.click(radio("Draft"));
    expect(screen.queryByRole("alert")).toBeNull();
    await user.click(radio("Live"));
    expect(document.activeElement).toBe(radio("Live"));
    expect(screen.queryByRole("alert")).toBeNull();
    // Arrowing on from there keeps focus on the radios too.
    await user.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(radio("Test"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("takes a summary away when another card is chosen, and does not bring it back", async () => {
    const { user, save } = await open(template(PROBLEMS));
    await user.click(radio("Test"));
    await user.click(save);
    expect(alert()).toBeTruthy();
    await user.click(radio("Live"));
    expect(screen.queryByRole("alert")).toBeNull();
    await user.click(radio("Test"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.title).toBe("Decision and reasons – Publish – BenchNotes");
  });

  it("takes a refused-save summary away when another card is chosen", async () => {
    const { user, save } = await open(template());
    saveTemplate.mockRejectedValue(
      new TemplateRefusedError("Not saved", ["Box “Party” needs a field"], 400)
    );
    await user.click(radio("Test"));
    await user.click(save);
    await waitFor(() => expect(alert()).toBeTruthy());
    await user.click(radio("Draft"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("falls back to the plain problems list on an API without problem_items", async () => {
    const { user, save } = await open(
      template({ problems: ["Box “Room” needs a field"] })
    );
    await user.click(radio("Test"));
    await user.click(save);
    expect(saveTemplate).not.toHaveBeenCalled();
    expect(alert().textContent).toContain("Box “Room” needs a field");
  });

  it("shows what the API says is missing when it refuses a save", async () => {
    const { user, save } = await open(template());
    saveTemplate.mockRejectedValue(
      new TemplateRefusedError("Not saved", ["Box “Party” needs a field"], 400)
    );
    await user.click(radio("Test"));
    await user.click(save);
    await waitFor(() =>
      expect(alert().textContent).toContain("Box “Party” needs a field")
    );
    expect(alert().textContent).toContain("This template cannot be saved yet.");
    expect(document.activeElement).toBe(alert());
    // A refusal is not a toast as well: the summary says it.
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("taking a Live template away from judges", () => {
  const live = () => template({ stage: "live", sign_off: SIGNED });

  it("asks first, names the template and says hearings keep it (to Test)", async () => {
    const { user, save } = await open(live());
    await user.click(radio("Test"));
    await user.click(save);

    const dialog = await screen.findByRole("alertdialog");
    expect(
      within(dialog).getByRole("heading", {
        name: "Move “Decision and reasons” to Test?",
      })
    ).toBeTruthy();
    expect(dialog.textContent).toContain(
      "Only the test group and administrators will be able to choose it for new hearings. Hearings that already use it keep it."
    );
    expect(dialog.textContent).not.toMatch(/\d+ hearings/);
    expect(saveTemplate).not.toHaveBeenCalled();

    await user.click(
      within(dialog).getByRole("button", { name: "Move to Test" })
    );
    await waitFor(() => expect(saveTemplate).toHaveBeenCalledTimes(1));
    expect(sent().stage).toBe("test");
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        "Saved. Your test group can now choose it."
      )
    );
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("heading", { level: 1 })
      )
    );
  });

  it("asks first when it goes to Draft, saying no judge can choose it", async () => {
    const { user, save } = await open(live());
    await user.click(radio("Draft"));
    await user.click(save);
    const dialog = await screen.findByRole("alertdialog");
    expect(
      within(dialog).getByRole("heading", {
        name: "Move “Decision and reasons” to Draft?",
      })
    ).toBeTruthy();
    expect(dialog.textContent).toContain(
      "No judge will be able to choose it for new hearings. Hearings that already use it keep it."
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Move to Draft" })
    );
    await waitFor(() => expect(saveTemplate).toHaveBeenCalledTimes(1));
    expect(sent().stage).toBe("draft");
  });

  it("keeps it live on Keep it live, and on Escape, and returns focus to Save", async () => {
    const { user, save } = await open(live());
    await user.click(radio("Test"));
    await user.click(save);
    let dialog = await screen.findByRole("alertdialog");
    // Keep it live is the default focus, so Enter does not move it by accident.
    expect(document.activeElement).toBe(
      within(dialog).getByRole("button", { name: "Keep it live" })
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Keep it live" })
    );
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(saveTemplate).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(save);

    await user.click(save);
    dialog = await screen.findByRole("alertdialog");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(saveTemplate).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(save);
  });

  it("shows what the API refused from the dialog and puts focus on the summary", async () => {
    const { user, save } = await open(live());
    saveTemplate.mockRejectedValue(
      new TemplateRefusedError("Not saved", ["Box “Party” needs a field"], 400)
    );
    await user.click(radio("Test"));
    await user.click(save);
    const dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Move to Test" })
    );
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(alert().textContent).toContain("Box “Party” needs a field");
    await waitFor(() => expect(document.activeElement).toBe(alert()));
    expect(toast.success).not.toHaveBeenCalled();
    expect(radio("Test")).toHaveProperty("checked", true);
  });

  it("keeps the edits and puts focus on Save when a save from the dialog fails", async () => {
    const { user, save } = await open(live());
    saveTemplate.mockRejectedValue(new Error("Network down"));
    await user.click(radio("Test"));
    await user.click(save);
    const dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Move to Test" })
    );
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(toast.error).toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(save));
    expect(radio("Test")).toHaveProperty("checked", true);
  });

  it("does not ask when a Live template stays Live, or when a Test one goes to Draft", async () => {
    const first = await open(live());
    await first.user.click(first.save);
    await waitFor(() => expect(saveTemplate).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alertdialog")).toBeNull();

    cleanup();
    saveTemplate.mockReset();
    const second = await open(template({ stage: "test" }));
    await second.user.click(radio("Draft"));
    await second.user.click(second.save);
    await waitFor(() => expect(saveTemplate).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("is not asked for the problems of a Live template that is moved to Draft", async () => {
    const t = template({
      stage: "live",
      sign_off: SIGNED,
      problems: ["x"],
      problem_items: [{ tag: null, setting: "box", message: "x" }],
    });
    const { user, save } = await open(t);
    await user.click(radio("Draft"));
    await user.click(save);
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    expect(screen.queryByText("There’s a problem")).toBeNull();
  });
});
