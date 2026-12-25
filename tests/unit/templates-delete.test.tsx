import {
  act,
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
import TemplatesLayout from "@/app/admin/templates/layout";
import { TemplatesPage } from "@/components/admin/templates/templates-page";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import {
  moveToDraftText,
  mustMoveToDraftFirst,
  versionInProgress,
} from "@/lib/template-delete";
import { type AdminTemplate, TemplateRefusedError } from "@/lib/templates-api";
import { ME } from "../access-helpers";
import { IAC } from "../jurisdiction-helpers";

// DIAAT-563 templates-22: Delete template… only in Draft, after a named confirm, and the
// dialog for a template that is not in Draft (with the fix for a version in progress, SD-10).

let params: Record<string, string> = {};
let pathname = "/admin/templates/t1/fields";
const push = vi.fn();
const replace = vi.fn();
const fetchTemplates = vi.fn();
const deleteTemplate = vi.fn();
const toastSuccess = vi.fn();
const toastError = vi.fn();
const jurisdiction = jurisdictionContextValue(IAC, [IAC]);

vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(
    () => ME.jurisdictionAdministrator
  )
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => jurisdiction,
}));
vi.mock("@/hooks/use-templates-redesign", () => ({
  useTemplatesRedesign: () => ({ enabled: true, loaded: true }),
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
    <a href={href} onClick={(event) => event.preventDefault()} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/toast", () => ({
  toast: {
    success: (...args: unknown[]) => toastSuccess(...args),
    error: (...args: unknown[]) => toastError(...args),
  },
}));
vi.mock("@/lib/templates-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/templates-api")>()),
  fetchTemplates: (...args: unknown[]) => fetchTemplates(...args),
  deleteTemplate: (...args: unknown[]) => deleteTemplate(...args),
}));

const template = (
  id: string,
  name: string,
  extra: Record<string, unknown> = {}
): AdminTemplate =>
  ({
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
  }) as AdminTemplate;

const DRAFT = template("t1", "Directions");
const OTHER = template("t2", "Another template");

function Area({ list = false }: { list?: boolean }) {
  return (
    <TemplatesLayout>
      {list ? (
        <TemplatesPage />
      ) : (
        <TemplateLayout>
          <p>Step body</p>
        </TemplateLayout>
      )}
    </TemplatesLayout>
  );
}

function open(current: AdminTemplate) {
  fetchTemplates.mockResolvedValue([current, OTHER]);
  params = { templateId: current.id };
  pathname = `/admin/templates/${current.id}/fields`;
  const view = render(<Area />);
  return view;
}

const deleteButton = () =>
  screen.findByRole("button", { name: "Delete template…" });

beforeEach(() => {
  params = {};
  pathname = "/admin/templates/t1/fields";
  for (const fn of [push, replace, fetchTemplates, deleteTemplate])
    fn.mockReset();
  toastSuccess.mockReset();
  toastError.mockReset();
});

afterEach(cleanup);

describe("the copy and the helpers", () => {
  it("reads a version in progress only from what the API sent", () => {
    expect(versionInProgress(DRAFT)).toBeNull();
    expect(
      versionInProgress(
        template("x", "X", {
          stage: "live",
          live_version: 3,
          revision_stage: "draft",
          version_number: 4,
        })
      )
    ).toEqual({ number: 4 });
    expect(
      versionInProgress(template("x", "X", { revision_stage: "test" }))
    ).toEqual({ number: null });
  });

  it("needs Draft first for Test, Live and a version in progress, not for a plain Draft", () => {
    expect(mustMoveToDraftFirst(DRAFT)).toBe(false);
    expect(mustMoveToDraftFirst(template("x", "X", { stage: "test" }))).toBe(
      true
    );
    expect(mustMoveToDraftFirst(template("x", "X", { stage: "live" }))).toBe(
      true
    );
    expect(mustMoveToDraftFirst(template("x", "X", { live_version: 2 }))).toBe(
      true
    );
  });

  it("says a version in progress has no number when the API sent none, without making one up", () => {
    expect(
      moveToDraftText(
        template("x", "X", { stage: "live", revision_stage: "draft" })
      )
    ).toEqual({
      why: "A template can only be deleted once it’s in Draft, so no judge is choosing it. It’s live now, and a newer version is in progress.",
      discard: "Discard that version first, then move the template to Draft.",
    });
  });
});

describe("the Delete template… button", () => {
  it("is in the header, a danger button, and not beside any Save", async () => {
    open(DRAFT);
    const button = await deleteButton();
    expect(button.closest("header")).toBeTruthy();
    expect(
      within(button.closest("header") as HTMLElement).queryByRole("button", {
        name: /save/i,
      })
    ).toBeNull();
    expect(button.className).toContain("danger");
  });
});

describe("a template that is not in Draft", () => {
  it("says to move a Live template to Draft first, and links to Publish", async () => {
    const user = userEvent.setup();
    open(template("t1", "Directions", { stage: "live" }));
    await user.click(await deleteButton());
    const dialog = screen.getByRole("alertdialog", {
      name: "Move “Directions” to Draft first",
    });
    expect(dialog.textContent).toContain(
      "A template can only be deleted once it’s in Draft, so no judge is choosing it. It’s live now."
    );
    expect(dialog.textContent).not.toContain("in progress");
    expect(
      within(dialog)
        .getByRole("link", { name: "Go to Publish" })
        .getAttribute("href")
    ).toBe("/admin/templates/t1/publish");
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeTruthy();
    expect(
      within(dialog).queryByRole("button", { name: /delete/i })
    ).toBeNull();
    expect(deleteTemplate).not.toHaveBeenCalled();
  });

  it("says it is in Test for a Test template", async () => {
    const user = userEvent.setup();
    open(template("t1", "Directions", { stage: "test" }));
    await user.click(await deleteButton());
    expect(screen.getByRole("alertdialog").textContent).toContain(
      "It’s in Test now."
    );
  });

  it("with a version in progress says to discard it first, then links to Publish where it is discarded", async () => {
    const user = userEvent.setup();
    open(
      template("t1", "Directions", {
        stage: "live",
        live_version: 3,
        revision_stage: "test",
        version_number: 5,
      })
    );
    await user.click(await deleteButton());
    const dialog = screen.getByRole("alertdialog", {
      name: "Move “Directions” to Draft first",
    });
    expect(dialog.textContent).toContain(
      "It’s live now, and version 5 is in progress. Discard version 5 first, then move the template to Draft."
    );
    expect(
      within(dialog)
        .getByRole("link", { name: "Go to Publish" })
        .getAttribute("href")
    ).toBe("/admin/templates/t1/publish");
  });

  it("closes on Esc and puts focus back on the button", async () => {
    const user = userEvent.setup();
    open(template("t1", "Directions", { stage: "live" }));
    const button = await deleteButton();
    await user.click(button);
    expect(screen.getByRole("button", { name: "Cancel" })).toBe(
      document.activeElement
    );
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(button);
  });
});

describe("a template in Draft", () => {
  it("names the template and the jurisdiction, and Keep it has focus", async () => {
    const user = userEvent.setup();
    open(DRAFT);
    await user.click(await deleteButton());
    const dialog = screen.getByRole("alertdialog", {
      name: `Delete “Directions” from ${IAC.name}?`,
    });
    expect(dialog.textContent).toContain(
      "Judges won’t be able to choose it. Hearings that used it keep their answers and documents."
    );
    expect(document.activeElement).toBe(
      within(dialog).getByRole("button", { name: "Keep it" })
    );
    expect(
      within(dialog).getByRole("button", { name: "Permanently delete" })
    ).toBeTruthy();
    expect(deleteTemplate).not.toHaveBeenCalled();
  });

  it("deletes only once confirmed", async () => {
    const user = userEvent.setup();
    deleteTemplate.mockResolvedValue(undefined);
    open(DRAFT);
    await user.click(await deleteButton());
    await user.click(screen.getByRole("button", { name: "Keep it" }));
    expect(deleteTemplate).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();

    await user.click(await deleteButton());
    await user.click(
      screen.getByRole("button", { name: "Permanently delete" })
    );
    await waitFor(() =>
      expect(deleteTemplate).toHaveBeenCalledWith("IAC", "t1")
    );
    expect(deleteTemplate).toHaveBeenCalledTimes(1);
  });

  it("closes on Esc without deleting and puts focus back on the button", async () => {
    const user = userEvent.setup();
    open(DRAFT);
    const button = await deleteButton();
    await user.click(button);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(button);
    expect(deleteTemplate).not.toHaveBeenCalled();
  });

  it("on success toasts, goes to the list and the row is gone once the page has gone", async () => {
    const user = userEvent.setup();
    deleteTemplate.mockResolvedValue(undefined);
    const view = open(DRAFT);
    await user.click(await deleteButton());
    await user.click(
      screen.getByRole("button", { name: "Permanently delete" })
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin/templates"));
    expect(toastSuccess).toHaveBeenCalledWith("Deleted Directions");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    // Until the navigation completes the page is not replaced by "Template not found".
    expect(screen.queryByText("Template not found")).toBeNull();

    // The navigation completes: the list opens, its h1 is the page's heading.
    params = {};
    pathname = "/admin/templates";
    view.rerender(<Area list />);
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe(
      "Templates"
    );
    await screen.findByRole("link", { name: "Another template" });
    expect(screen.queryByRole("link", { name: "Directions" })).toBeNull();
  });

  it("shows the API's text in the dialog when the page was stale, and does not delete anything else", async () => {
    const user = userEvent.setup();
    deleteTemplate.mockRejectedValue(
      new TemplateRefusedError(
        "“Directions” can only be deleted while it is a draft. Move it to Draft first.",
        [],
        400,
        "template_not_draft"
      )
    );
    open(DRAFT);
    await user.click(await deleteButton());
    await user.click(
      screen.getByRole("button", { name: "Permanently delete" })
    );
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(
      "“Directions” can only be deleted while it is a draft. Move it to Draft first."
    );
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
    expect(toastError).not.toHaveBeenCalled();
    // It is the editor that stays: the heading is still there.
    expect(
      screen.getByRole("heading", { level: 1, hidden: true }).textContent
    ).toBe("Directions");
  });

  it("toasts another failure with the API's message, leaves the editor and the template", async () => {
    const user = userEvent.setup();
    deleteTemplate.mockRejectedValue(
      new TemplateRefusedError("Directions changed meanwhile", [], 409)
    );
    open(DRAFT);
    await user.click(await deleteButton());
    await user.click(
      screen.getByRole("button", { name: "Permanently delete" })
    );
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith("Directions changed meanwhile")
    );
    expect(push).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Directions"
    );
    expect(screen.getByText("Step body")).toBeTruthy();
  });

  it("does not ask the API twice for a double activation", async () => {
    const user = userEvent.setup();
    let release: () => void = () => undefined;
    deleteTemplate.mockReturnValue(
      new Promise<void>((resolve) => {
        release = resolve;
      })
    );
    open(DRAFT);
    await user.click(await deleteButton());
    const confirm = screen.getByRole("button", { name: "Permanently delete" });
    await user.click(confirm);
    await user.click(confirm);
    expect(deleteTemplate).toHaveBeenCalledTimes(1);
    await act(async () => release());
  });
});
