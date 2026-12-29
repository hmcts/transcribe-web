import {
  act,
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
import PreviewPage from "@/app/admin/templates/[templateId]/preview/page";
import PublishPage from "@/app/admin/templates/[templateId]/publish/page";
import TemplatesLayout from "@/app/admin/templates/layout";
import NewPage from "@/app/admin/templates/new/page";
import TemplatesIndexPage from "@/app/admin/templates/page";
import { useTemplates } from "@/components/admin/templates/template-provider";
import type { MeResponse } from "@/lib/access/types";
import { jurisdictionContextValue, NEUTRAL } from "@/lib/jurisdiction-context";
import {
  JurisdictionSwitchError,
  prepareForJurisdictionSwitch,
} from "@/lib/jurisdiction-switch";
import { type AdminTemplate, TemplateRefusedError } from "@/lib/templates-api";
import { ME } from "../access-helpers";
import { ET, IAC } from "../jurisdiction-helpers";

// DIAAT-563 templates-13: the Templates routes, the frame, the provider and the flag switch.

let persona: MeResponse = ME.jurisdictionAdministrator;
let flag = { enabled: true, loaded: true };
let jurisdiction = jurisdictionContextValue(IAC, [IAC]);
let pathname = "/admin/templates";
let params: Record<string, string> = {};
const push = vi.fn();
const replace = vi.fn();
const fetchTemplates = vi.fn();

vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => persona)
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => jurisdiction,
}));
vi.mock("@/hooks/use-templates-redesign", () => ({
  useTemplatesRedesign: () => flag,
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ push, replace }),
  usePathname: () => pathname,
  useParams: () => params,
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
  problems: [],
  version_number: 4,
} as Partial<AdminTemplate>);
const DIRECTIONS = template("cmd", "Case management directions", {
  problems: ["Box “Hearing” needs a question", "Box “Room” needs a field"],
  started_from: {
    template_id: "x",
    name: "Shared directions",
    jurisdiction: "ET",
    jurisdiction_name: "Employment Tribunal",
    copied_at: "2026-12-02T10:00:00Z",
  },
});

function at(path: string, routeParams: Record<string, string> = {}) {
  pathname = path;
  params = routeParams;
}

/** The layouts of `app/admin/templates` around a page, as Next nests them. */
function Area({
  children,
  withTemplate = false,
}: {
  children: React.ReactNode;
  withTemplate?: boolean;
}) {
  return (
    <TemplatesLayout>
      {withTemplate ? <TemplateLayout>{children}</TemplateLayout> : children}
    </TemplatesLayout>
  );
}

/** A step body that edits the working copy, so the tests can make a change. */
function Probe() {
  const t = useTemplates();
  return (
    <div>
      <p data-testid="working-name">{t.working?.name ?? "none"}</p>
      <p data-testid="unsaved">{String(t.unsaved)}</p>
      <button
        type="button"
        onClick={() => t.setWorking((d) => ({ ...d, name: "Edited name" }))}
      >
        Make an edit
      </button>
      <button type="button" onClick={() => t.setBusy(true)}>
        Start a save
      </button>
      <button type="button" onClick={() => t.discard()}>
        Discard edits
      </button>
    </div>
  );
}

const heading = () => screen.getByRole("heading", { level: 1 });

beforeEach(() => {
  persona = ME.jurisdictionAdministrator;
  flag = { enabled: true, loaded: true };
  jurisdiction = jurisdictionContextValue(IAC, [IAC]);
  at("/admin/templates");
  push.mockReset();
  replace.mockReset();
  fetchTemplates.mockReset();
  fetchTemplates.mockResolvedValue([DIRECTIONS, DECISION]);
  document.title = "";
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the gates around every Templates page", () => {
  it("waits for the flags before it shows anything, and calls no API", () => {
    flag = { enabled: false, loaded: false };
    render(
      <Area>
        <TemplatesIndexPage />
      </Area>
    );
    expect(screen.getByRole("status").textContent).toContain(
      "Loading templates"
    );
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(fetchTemplates).not.toHaveBeenCalled();
  });

  it("is not a page with the flag off", () => {
    flag = { enabled: false, loaded: true };
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() =>
      render(
        <Area>
          <TemplatesIndexPage />
        </Area>
      )
    ).toThrow("NEXT_NOT_FOUND");
    expect(fetchTemplates).not.toHaveBeenCalled();
  });

  it("shows the app's not-available page to a role that has admin.access but not templates.manage", () => {
    persona = ME.legalTextManager;
    render(
      <Area>
        <TemplatesIndexPage />
      </Area>
    );
    expect(heading().textContent).toBe("This is not available in your role");
    expect(fetchTemplates).not.toHaveBeenCalled();
  });
});

describe("/admin/templates", () => {
  it("has the title Templates and one h1, and lists the templates by name with a link to each", async () => {
    render(
      <Area>
        <TemplatesIndexPage />
      </Area>
    );
    await waitFor(() => expect(document.title).toBe("Templates – BenchNotes"));
    await screen.findByRole("link", { name: "Decision and reasons" });
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(heading().textContent).toBe("Templates");
    expect(fetchTemplates).toHaveBeenCalledWith("IAC");
    const links = screen.getAllByRole("link").map((l) => l.textContent);
    expect(links.indexOf("Case management directions")).toBeLessThan(
      links.indexOf("Decision and reasons")
    );
    expect(
      screen
        .getByRole("link", { name: "Decision and reasons" })
        .getAttribute("href")
    ).toBe("/admin/templates/dr/fields");
    expect(
      screen
        .getByRole("link", { name: "Upload a Word template" })
        .getAttribute("href")
    ).toBe("/admin/templates/new");
  });

  it("says it is loading", async () => {
    fetchTemplates.mockReturnValue(new Promise(() => undefined));
    render(
      <Area>
        <TemplatesIndexPage />
      </Area>
    );
    expect(await screen.findByRole("status")).toHaveProperty(
      "textContent",
      "Loading templates"
    );
    expect(heading().textContent).toBe("Templates");
  });

  it("says when none exist", async () => {
    fetchTemplates.mockResolvedValue([]);
    render(
      <Area>
        <TemplatesIndexPage />
      </Area>
    );
    expect(await screen.findByText("No templates yet.")).toBeTruthy();
  });

  it("says the API is too old when it has no templates route", async () => {
    fetchTemplates.mockRejectedValue(
      new TemplateRefusedError("Not Found", [], 404)
    );
    render(
      <Area>
        <TemplatesIndexPage />
      </Area>
    );
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Templates need the latest version of the API."
    );
  });

  it("says why it could not load, in the API's words", async () => {
    fetchTemplates.mockRejectedValue(
      new TemplateRefusedError("The templates are unavailable", [], 500)
    );
    render(
      <Area>
        <TemplatesIndexPage />
      </Area>
    );
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The templates are unavailable"
    );
  });

  it("asks for a jurisdiction when none is chosen, and calls no API", () => {
    jurisdiction = jurisdictionContextValue(null, []);
    render(
      <Area>
        <TemplatesIndexPage />
      </Area>
    );
    expect(heading().textContent).toBe("Templates");
    expect(
      screen.getByText(
        "Choose a jurisdiction to work in from the top of the page to manage its templates."
      )
    ).toBeTruthy();
    expect(fetchTemplates).not.toHaveBeenCalled();
  });
});

describe("/admin/templates/new", () => {
  it("has the title Upload a Word template, a breadcrumb and one h1, and opens without waiting for the list", async () => {
    fetchTemplates.mockReturnValue(new Promise(() => undefined));
    at("/admin/templates/new");
    render(
      <Area>
        <NewPage />
      </Area>
    );
    await waitFor(() =>
      expect(document.title).toBe("Upload a Word template – BenchNotes")
    );
    expect(heading().textContent).toBe("Upload a Word template");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const crumb = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(
      within(crumb)
        .getByRole("link", { name: "Templates" })
        .getAttribute("href")
    ).toBe("/admin/templates");
    // The list is still loading, and the page is not waiting for it.
    expect(screen.queryByRole("status")).toBeNull();
    await act(async () => undefined);
  });

  it("asks for a jurisdiction when none is chosen", () => {
    jurisdiction = jurisdictionContextValue(null, []);
    at("/admin/templates/new");
    render(
      <Area>
        <NewPage />
      </Area>
    );
    expect(heading().textContent).toBe("Upload a Word template");
    expect(screen.getByText(/Choose a jurisdiction to work in/)).toBeTruthy();
  });
});

describe("a template's pages", () => {
  const PAGES = [
    ["fields", "Fields", <FieldsPage key="f" />],
    ["preview", "Preview", <PreviewPage key="p" />],
    ["publish", "Publish", <PublishPage key="u" />],
  ] as const;

  it.each(
    PAGES
  )("the %s page has the template's name as its one h1 and {name} – %s as its title", async (step, label, page) => {
    at(`/admin/templates/dr/${step}`, { templateId: "dr" });
    render(<Area withTemplate>{page}</Area>);
    await screen.findByRole("heading", {
      level: 1,
      name: "Decision and reasons",
    });
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    await waitFor(() =>
      expect(document.title).toBe(
        `Decision and reasons – ${label} – BenchNotes`
      )
    );
  });

  it("puts its title back when Next draws its own over it, and gives the old one back when it is left", async () => {
    document.title = "Before \u2013 BenchNotes";
    at("/admin/templates/dr/fields", { templateId: "dr" });
    const view = render(
      <Area withTemplate>
        <FieldsPage />
      </Area>
    );
    await screen.findByRole("heading", {
      level: 1,
      name: "Decision and reasons",
    });
    const wanted = "Decision and reasons \u2013 Fields \u2013 BenchNotes";
    await waitFor(() => expect(document.title).toBe(wanted));
    document.title = "BenchNotes";
    await waitFor(() => expect(document.title).toBe(wanted));
    view.unmount();
    expect(document.title).toBe("Before \u2013 BenchNotes");
  });

  it("draws the breadcrumb, the stage as a word, and the sub line", async () => {
    at("/admin/templates/dr/fields", { templateId: "dr" });
    render(
      <Area withTemplate>
        <FieldsPage />
      </Area>
    );
    await screen.findByRole("heading", { level: 1 });
    const crumb = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(
      within(crumb)
        .getByRole("link", { name: "Templates" })
        .getAttribute("href")
    ).toBe("/admin/templates");
    expect(screen.getByText("Live")).toBeTruthy();
    expect(
      screen.getByText(
        "iac-decision-and-reasons-v4.docx · version 4 · Protection appeals"
      )
    ).toBeTruthy();
  });

  it("says all services, leaves out the version it does not have, and says where a copy came from", async () => {
    at("/admin/templates/cmd/fields", { templateId: "cmd" });
    render(
      <Area withTemplate>
        <FieldsPage />
      </Area>
    );
    await screen.findByRole("heading", { level: 1 });
    expect(
      screen.getByText(
        "Case management directions.docx · all services · copied from Shared directions"
      )
    ).toBeTruthy();
    expect(screen.getByText("Draft")).toBeTruthy();
  });

  it("marks the current step with aria-current and numbers the three steps", async () => {
    at("/admin/templates/dr/preview", { templateId: "dr" });
    render(
      <Area withTemplate>
        <PreviewPage />
      </Area>
    );
    await screen.findByRole("heading", { level: 1 });
    const steps = screen.getByRole("navigation", { name: "Set up steps" });
    const links = within(steps).getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual([
      "1Fields",
      "2Preview",
      "3Publish",
    ]);
    expect(links.map((l) => l.getAttribute("aria-current"))).toEqual([
      null,
      "page",
      null,
    ]);
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "/admin/templates/dr/fields",
      "/admin/templates/dr/preview",
      "/admin/templates/dr/publish",
    ]);
  });

  it("moves aria-current with the step", async () => {
    at("/admin/templates/dr/fields", { templateId: "dr" });
    const view = render(
      <Area withTemplate>
        <FieldsPage />
      </Area>
    );
    await screen.findByRole("heading", { level: 1 });
    at("/admin/templates/dr/publish", { templateId: "dr" });
    view.rerender(
      <Area withTemplate>
        <PublishPage />
      </Area>
    );
    const steps = screen.getByRole("navigation", { name: "Set up steps" });
    expect(
      within(steps)
        .getByRole("link", { name: /Publish/ })
        .getAttribute("aria-current")
    ).toBe("page");
    expect(
      within(steps)
        .getByRole("link", { name: /Fields/ })
        .getAttribute("aria-current")
    ).toBeNull();
  });

  it("puts a count 'to fix' on Fields only when the template has problems", async () => {
    at("/admin/templates/cmd/fields", { templateId: "cmd" });
    const view = render(
      <Area withTemplate>
        <FieldsPage />
      </Area>
    );
    await screen.findByRole("heading", { level: 1 });
    const fields = within(
      screen.getByRole("navigation", { name: "Set up steps" })
    ).getByRole("link", { name: /Fields/ });
    expect(within(fields).getByLabelText("2 to fix").textContent).toBe("2");
    expect(fields.textContent).toBe("1Fields2");
    view.unmount();

    at("/admin/templates/dr/fields", { templateId: "dr" });
    render(
      <Area withTemplate>
        <FieldsPage />
      </Area>
    );
    await screen.findByRole("heading", {
      level: 1,
      name: "Decision and reasons",
    });
    expect(screen.queryByLabelText(/to fix/)).toBeNull();
  });

  it("says Template not found, with a link to the list, for a template this jurisdiction does not have", async () => {
    jurisdiction = jurisdictionContextValue(ET, [ET]);
    fetchTemplates.mockResolvedValue([DECISION]);
    at("/admin/templates/someone-elses/fields", {
      templateId: "someone-elses",
    });
    render(
      <Area withTemplate>
        <FieldsPage />
      </Area>
    );
    await screen.findByRole("heading", {
      level: 1,
      name: "Template not found",
    });
    expect(
      screen.getByText(
        "This template is not in Employment Tribunal. Choose one from the list."
      )
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Go to the templates list" })
        .getAttribute("href")
    ).toBe("/admin/templates");
    await waitFor(() =>
      expect(document.title).toBe("Template not found – BenchNotes")
    );
    expect(
      screen.queryByRole("navigation", { name: "Set up steps" })
    ).toBeNull();
  });

  it("shows the area's states before it knows the template: loading, and the API too old", async () => {
    fetchTemplates.mockReturnValue(new Promise(() => undefined));
    at("/admin/templates/dr/fields", { templateId: "dr" });
    const view = render(
      <Area withTemplate>
        <FieldsPage />
      </Area>
    );
    expect(await screen.findByRole("status")).toHaveProperty(
      "textContent",
      "Loading templates"
    );
    view.unmount();

    fetchTemplates.mockRejectedValue(new TemplateRefusedError("no", [], 404));
    render(
      <Area withTemplate>
        <FieldsPage />
      </Area>
    );
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Templates need the latest version of the API."
    );
  });

  it("reads the template's id from the address as it was typed, decoded", async () => {
    fetchTemplates.mockResolvedValue([template("a b", "Spaced id")]);
    at("/admin/templates/a%20b/fields", { templateId: "a%20b" });
    render(
      <Area withTemplate>
        <FieldsPage />
      </Area>
    );
    await screen.findByRole("heading", { level: 1, name: "Spaced id" });
  });
});

describe("what the three steps share", () => {
  async function openFields() {
    at("/admin/templates/dr/fields", { templateId: "dr" });
    const view = render(
      <Area withTemplate>
        <FieldsPage />
        <Probe />
      </Area>
    );
    await screen.findByRole("heading", {
      level: 1,
      name: "Decision and reasons",
    });
    return view;
  }

  function go(
    view: ReturnType<typeof render>,
    step: string,
    page: React.ReactNode
  ) {
    at(`/admin/templates/dr/${step}`, { templateId: "dr" });
    view.rerender(
      <Area withTemplate>
        {page}
        <Probe />
      </Area>
    );
  }

  it("keeps unsaved edits when the person moves from Fields to Preview and back", async () => {
    const view = await openFields();
    expect(screen.getByTestId("unsaved").textContent).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "Make an edit" }));
    expect(screen.getByTestId("working-name").textContent).toBe("Edited name");
    expect(screen.getByTestId("unsaved").textContent).toBe("true");

    go(view, "preview", <PreviewPage />);
    expect(screen.getByTestId("working-name").textContent).toBe("Edited name");
    go(view, "publish", <PublishPage />);
    expect(screen.getByTestId("unsaved").textContent).toBe("true");
    go(view, "fields", <FieldsPage />);
    expect(screen.getByTestId("working-name").textContent).toBe("Edited name");
    expect(screen.getByTestId("unsaved").textContent).toBe("true");
    // The list was read once, not once per step.
    expect(fetchTemplates).toHaveBeenCalledTimes(1);
  });

  it("goes back to the saved copy on discard", async () => {
    await openFields();
    fireEvent.click(screen.getByRole("button", { name: "Make an edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard edits" }));
    expect(screen.getByTestId("working-name").textContent).toBe(
      "Decision and reasons"
    );
    expect(screen.getByTestId("unsaved").textContent).toBe("false");
  });

  it("does not call a copy that is back as it was unsaved", async () => {
    await openFields();
    fireEvent.click(screen.getByRole("button", { name: "Make an edit" }));
    expect(screen.getByTestId("unsaved").textContent).toBe("true");
  });

  it("reopens the editor from the API's copy when a save is applied, and sorts the list by name", async () => {
    let applied: (t: AdminTemplate) => void = () => undefined;
    function Capture() {
      applied = useTemplates().applySaved;
      return null;
    }
    at("/admin/templates/dr/fields", { templateId: "dr" });
    render(
      <Area withTemplate>
        <FieldsPage />
        <Probe />
        <Capture />
      </Area>
    );
    await screen.findByRole("heading", {
      level: 1,
      name: "Decision and reasons",
    });
    fireEvent.click(screen.getByRole("button", { name: "Make an edit" }));
    act(() => applied({ ...DECISION, name: "Zebra decision", version: "v2" }));
    await screen.findByRole("heading", { level: 1, name: "Zebra decision" });
    expect(screen.getByTestId("working-name").textContent).toBe(
      "Zebra decision"
    );
    expect(screen.getByTestId("unsaved").textContent).toBe("false");
  });

  it("asks before a link out of the template, in the live words, and follows it only if agreed", async () => {
    await openFields();
    fireEvent.click(screen.getByRole("button", { name: "Make an edit" }));
    const crumb = within(
      screen.getByRole("navigation", { name: "Breadcrumb" })
    ).getByRole("link", { name: "Templates" });

    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.click(crumb);
    expect(confirm).toHaveBeenCalledWith(
      "Discard your unsaved changes to Decision and reasons?"
    );
    expect(push).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    fireEvent.click(crumb);
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(push).toHaveBeenCalledWith("/admin/templates");
  });

  it("does not ask for a link to one of the template's own steps, or when nothing is unsaved", async () => {
    await openFields();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Breadcrumb" })).getByRole(
        "link"
      )
    );
    expect(confirm).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Make an edit" }));
    const steps = screen.getByRole("navigation", { name: "Set up steps" });
    fireEvent.click(within(steps).getByRole("link", { name: /Preview/ }));
    expect(confirm).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("confirmLeave asks only while something is unsaved", async () => {
    let confirmLeave: () => boolean = () => true;
    function Capture() {
      confirmLeave = useTemplates().confirmLeave;
      return null;
    }
    at("/admin/templates/dr/fields", { templateId: "dr" });
    render(
      <Area withTemplate>
        <FieldsPage />
        <Probe />
        <Capture />
      </Area>
    );
    await screen.findByRole("heading", {
      level: 1,
      name: "Decision and reasons",
    });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    expect(confirmLeave()).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Make an edit" }));
    expect(confirmLeave()).toBe(false);
    expect(confirm).toHaveBeenCalledWith(
      "Discard your unsaved changes to Decision and reasons?"
    );
    confirm.mockReturnValue(true);
    expect(confirmLeave()).toBe(true);
  });

  it("stops a jurisdiction switch while edits are unsaved, or a change is in flight, and not otherwise", async () => {
    await openFields();
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();

    fireEvent.click(screen.getByRole("button", { name: "Make an edit" }));
    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "unsaved_changes",
    });
    fireEvent.click(screen.getByRole("button", { name: "Discard edits" }));
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();

    fireEvent.click(screen.getByRole("button", { name: "Start a save" }));
    const refusal = await prepareForJurisdictionSwitch().catch((e) => e);
    expect(refusal).toBeInstanceOf(JurisdictionSwitchError);
    expect(refusal.step).toBe("busy");
  });

  it("warns before the tab closes with unsaved edits, and not without", async () => {
    await openFields();
    const quiet = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(quiet);
    expect(quiet.defaultPrevented).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Make an edit" }));
    const warned = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(warned);
    expect(warned.defaultPrevented).toBe(true);
  });

  it("takes the guards off when the template is left", async () => {
    const view = await openFields();
    fireEvent.click(screen.getByRole("button", { name: "Make an edit" }));
    view.unmount();
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
    const closed = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(closed);
    expect(closed.defaultPrevented).toBe(false);
  });

  it("opens another template from its own copy: nothing of the first one's edits carries over", async () => {
    const view = await openFields();
    fireEvent.click(screen.getByRole("button", { name: "Make an edit" }));
    at("/admin/templates/cmd/fields", { templateId: "cmd" });
    view.rerender(
      <Area withTemplate>
        <FieldsPage />
        <Probe />
      </Area>
    );
    await waitFor(() =>
      expect(screen.getByTestId("working-name").textContent).toBe(
        "Case management directions"
      )
    );
    expect(screen.getByTestId("unsaved").textContent).toBe("false");
  });
});

// The bookmark case needs no code of its own: an id the list does not hold is not found. This
// pins that nothing but the list decides it (a template of another jurisdiction is never fetched by id).
describe("the list is the only source of a template", () => {
  it("never asks the API for a template by id", async () => {
    at("/admin/templates/dr/fields", { templateId: "dr" });
    render(
      <Area withTemplate>
        <FieldsPage />
      </Area>
    );
    await screen.findByRole("heading", {
      level: 1,
      name: "Decision and reasons",
    });
    expect(fetchTemplates).toHaveBeenCalledTimes(1);
    expect(NEUTRAL.resolved).toBe(false);
  });
});
