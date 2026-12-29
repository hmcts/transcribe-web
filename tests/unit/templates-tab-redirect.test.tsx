import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminPage from "@/app/admin/page";
import { TemplatesRedirect } from "@/components/admin/templates/template-redirect";
import { TemplatesEditor } from "@/components/admin/templates-editor";
import type { MeResponse } from "@/lib/access/types";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import { ME } from "../access-helpers";
import { IAC } from "../jurisdiction-helpers";

// DIAAT-563 templates-13, D18, P-1, P-14: `/admin?tab=templates` is the live editor with
// templates_redesign off, and sends the person to /admin/templates with it on. The approvers'
// email link still opens the Approvals tab.

let persona: MeResponse = ME.jurisdictionAdministrator;
let flag = { enabled: false, loaded: true };
let search = "";
const replace = vi.fn();
const fetchTemplates = vi.fn();
const fetchContentLists = vi.fn();

vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => persona)
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => jurisdictionContextValue(IAC, [IAC]),
}));
vi.mock("@/hooks/use-templates-redesign", () => ({
  useTemplatesRedesign: () => flag,
}));
vi.mock("@/hooks/use-manage-flag", () => ({
  useManageFlag: () => ({ enabled: false, loaded: true }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
  usePathname: () => "/admin",
}));
vi.mock("@/lib/templates-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/templates-api")>()),
  fetchTemplates: (...args: unknown[]) => fetchTemplates(...args),
  fetchContentLists: (...args: unknown[]) => fetchContentLists(...args),
}));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/admin/approvals-panel", () => ({
  ApprovalsPanel: ({
    highlightRequestId,
  }: {
    highlightRequestId: string | null;
  }) => <p>panel:approvals:{highlightRequestId ?? "none"}</p>,
}));

const TEMPLATE = {
  id: "t1",
  name: "Decision and reasons",
  service: "Protection appeals",
  file_name: "decision.docx",
  stage: "draft",
  sign_off: null,
  boxes: [],
  fields: [],
  problems: [],
  version: "v1",
};

/** The same page with the ids React gave its controls taken out: two renders never share them. */
const normalised = (html: string) =>
  html.replace(/«r[0-9a-z]*»|_r_[0-9a-z]+_|:r[0-9a-z]+:/g, "ID");

beforeEach(() => {
  persona = ME.jurisdictionAdministrator;
  flag = { enabled: false, loaded: true };
  search = "";
  replace.mockReset();
  fetchTemplates.mockReset();
  fetchTemplates.mockResolvedValue([TEMPLATE]);
  fetchContentLists.mockReset();
  fetchContentLists.mockResolvedValue([]);
});
afterEach(cleanup);

describe("TemplatesRedirect", () => {
  it("is the live editor, exactly as before, with the flag off", async () => {
    const redirect = render(<TemplatesRedirect code="IAC" />);
    await screen
      .findByRole("link", { name: /Decision and reasons/ })
      .catch(() => undefined);
    await waitFor(() => expect(fetchTemplates).toHaveBeenCalled());
    await screen.findByText("Decision and reasons");
    const viaRedirect = normalised(redirect.container.innerHTML);
    redirect.unmount();

    const live = render(<TemplatesEditor key="templates:IAC" code="IAC" />);
    await screen.findByText("Decision and reasons");
    expect(normalised(live.container.innerHTML)).toBe(viaRedirect);
    expect(viaRedirect).toContain("Templates of IAC");
    expect(replace).not.toHaveBeenCalled();
  });

  it("goes to /admin/templates with the flag on, once, and never shows the live editor", async () => {
    flag = { enabled: true, loaded: true };
    const view = render(<TemplatesRedirect code="IAC" />);
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/admin/templates")
    );
    expect(replace).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Templates of IAC")).toBeNull();
    expect(fetchTemplates).not.toHaveBeenCalled();
    view.rerender(<TemplatesRedirect code="IAC" />);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("waits, with the live loading line, until the flags have been read", () => {
    flag = { enabled: false, loaded: false };
    render(<TemplatesRedirect code="IAC" />);
    expect(screen.getByRole("status").textContent).toBe("Loading templates");
    expect(screen.queryByText("Templates of IAC")).toBeNull();
    expect(replace).not.toHaveBeenCalled();
    expect(fetchTemplates).not.toHaveBeenCalled();
  });

  it("does not redirect while the flags are unread even if the default says on", () => {
    flag = { enabled: true, loaded: false };
    render(<TemplatesRedirect code="IAC" />);
    expect(replace).not.toHaveBeenCalled();
  });
});

describe("the Admin page", () => {
  it("opens the live Templates editor with the flag off", async () => {
    search = "tab=templates";
    render(<AdminPage />);
    expect(await screen.findByText("Templates of IAC")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it("sends ?tab=templates to the Templates list with the flag on", async () => {
    flag = { enabled: true, loaded: true };
    search = "tab=templates";
    render(<AdminPage />);
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/admin/templates")
    );
  });

  it("still opens the Approvals tab from the approvers' email link, with the flag on or off", async () => {
    persona = ME.jurisdictionAdministrator;
    for (const enabled of [false, true]) {
      flag = { enabled, loaded: true };
      search = "tab=approvals&request=r-42";
      const view = render(<AdminPage />);
      expect(await screen.findByText("panel:approvals:r-42")).toBeTruthy();
      expect(replace).not.toHaveBeenCalled();
      view.unmount();
    }
  });
});
