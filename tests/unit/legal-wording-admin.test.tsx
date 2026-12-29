import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminPage from "@/app/admin/page";
import type { MeResponse } from "@/lib/access/types";
import type { ContentList } from "@/lib/admin-api";
import { apiClient } from "@/lib/api-client";
import { jurisdictionContextValue, NEUTRAL } from "@/lib/jurisdiction-context";
import { prepareForJurisdictionSwitch } from "@/lib/jurisdiction-switch";
import { ME } from "../access-helpers";
import { DT, IAC } from "../jurisdiction-helpers";

// DIAAT-342: the admin area edits the legal wording of the jurisdiction the tab
// works in, says which, and explains each refusal. The wording is the jurisdiction's
// content lists, every one its own: none is built in, the IAC's included.

let mockContext = jurisdictionContextValue(DT);
// DIAAT-373: which tabs show follows the permissions the API returned.
let mockPersona: MeResponse = ME.legalTextManager;
// DIAAT-564: /admin shows the tabs once the runtime flags have been read and redesign_manage is off.
vi.mock("@/hooks/use-manage-flag", () => ({
  useManageFlag: () => ({ enabled: false, loaded: true }),
}));
// DIAAT-563: the Templates tab is the live editor once the flags have been read and templates_redesign is off.
vi.mock("@/hooks/use-templates-redesign", () => ({
  useTemplatesRedesign: () => ({ enabled: false, loaded: true }),
}));
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => mockPersona)
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => mockContext,
}));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
vi.mock("@/components/admin/jurisdictions-panel", () => ({
  JurisdictionsPanel: () => <div>Jurisdictions panel</div>,
}));

import { toast } from "@/lib/toast";

const request = vi.mocked(apiClient.request);

// The sidebar asks whether the screen is a phone's.
vi.stubGlobal("matchMedia", (query: string) => ({
  matches: false,
  media: query,
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
}));

const LISTS = "/admin/document-content/lists";

const FRAMEWORKS: ContentList = {
  id: "legal_frameworks",
  name: "Legal frameworks",
  parts: [
    { id: "content", name: "Content", tag: "Content", kind: "long_text" },
    { id: "issues", name: "Issues", tag: "Issues", kind: "lines" },
  ],
  items: [
    {
      id: "credibility",
      title: "Credibility",
      values: { content: "Credibility text", issues: ["Is it credible?"] },
      retired: false,
    },
    {
      id: "devaseelan",
      title: "Devaseelan",
      values: { content: "Devaseelan text", issues: [] },
      retired: false,
    },
  ],
  used_by: [],
  parts_used_by: {},
};

const asDt = () => jurisdictionContextValue(DT, [DT]);

/** A fake of the API: the lists, and saves of their items (``onSave`` may hold one). */
function serve(
  lists: ContentList[] = [FRAMEWORKS],
  onSave?: (body: unknown) => Promise<void>
) {
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit) => {
      const method = options?.method ?? "GET";
      // The Templates tab (DIAAT-344) reads a list of templates.
      if (/\/templates$/.test(endpoint)) return { data: [], status: 200 };
      if (endpoint === LISTS && method === "GET")
        return { data: { lists }, status: 200 };
      if (method === "PUT" && endpoint.includes("/items/")) {
        const body = JSON.parse(String(options?.body));
        await onSave?.(body);
        return {
          data: { id: endpoint.split("/").pop(), ...body },
          status: 200,
        };
      }
      return { data: [], status: 200 };
    }
  );
}

async function openItem(title: string) {
  const user = userEvent.setup();
  render(<AdminPage />);
  await user.click(await screen.findByRole("button", { name: title }));
  const form = screen.getByRole("group", { name: `Edit “${title}”` });
  return { user, form, titleBox: within(form).getByLabelText(/^Title/) };
}

describe("Admin area: legal wording of the active jurisdiction (DIAAT-342)", () => {
  beforeEach(() => {
    mockContext = asDt();
    request.mockReset();
    vi.mocked(toast.success).mockClear();
    vi.mocked(toast.error).mockClear();
    mockPersona = ME.legalTextManager;
  });

  it("shows which jurisdiction is being edited, and loads only its content lists", async () => {
    serve();
    render(<AdminPage />);

    const banner = await screen.findByText(/Editing the legal wording of/);
    expect(banner.textContent).toContain("Decision Tribunal");
    expect(
      await screen.findByRole("button", { name: "Legal frameworks" })
    ).toBeTruthy();
    // One read: its lists; the tab's jurisdiction travels as their header. The
    // built-in wording of old (hearing types, anonymity) is never asked for.
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(LISTS, { cache: "no-store" });
  });

  it("opens on the first list, and offers to add one when there is none", async () => {
    serve([]);
    render(<AdminPage />);

    expect(await screen.findByText("Select a list")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Add list/ })).toBeTruthy();
    expect(screen.queryByText(/Hearing Types|Anonymity/)).toBeNull();
  });

  it("treats the IAC as any other jurisdiction: its lists only", async () => {
    mockContext = jurisdictionContextValue(IAC);
    serve();
    render(<AdminPage />);

    const banner = await screen.findByText(/Editing the legal wording of/);
    expect(banner.textContent).toContain(IAC.name);
    expect(
      await screen.findByRole("button", { name: "Legal frameworks" })
    ).toBeTruthy();
    expect(request).not.toHaveBeenCalledWith(
      "/admin/document-content",
      expect.anything()
    );
  });

  it("edits Long text with the rich text editor, and saves what it writes", async () => {
    serve();
    const { user, form } = await openItem("Credibility");

    // The live site's editor: its formatting toolbar, labelled by the part's name.
    expect(
      within(form).getByRole("toolbar", { name: "Text formatting toolbar" })
    ).toBeTruthy();
    const content = await within(form).findByRole("textbox", {
      name: /^Content/,
    });
    expect(content.getAttribute("contenteditable")).toBe("true");
    expect(content.textContent).toBe("Credibility text");
    // Lines stay a plain box, one per line.
    expect(
      (within(form).getByLabelText(/^Issues/) as HTMLTextAreaElement).value
    ).toBe("Is it credible?");

    await user.click(within(form).getByRole("button", { name: /Save item/ }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const put = request.mock.calls.find(([, o]) => o?.method === "PUT");
    expect(put?.[0]).toBe(`${LISTS}/legal_frameworks/items/credibility`);
    expect(JSON.parse(String(put?.[1]?.body)).values).toEqual({
      content: "Credibility text",
      issues: ["Is it credible?"],
    });
  });

  it("makes Long text read-only while the item saves, as the other fields are", async () => {
    let finishSave: () => void = () => undefined;
    serve(
      [FRAMEWORKS],
      () =>
        new Promise<void>((resolve) => {
          finishSave = resolve;
        })
    );
    const { user, form } = await openItem("Credibility");
    const content = await within(form).findByRole("textbox", {
      name: /^Content/,
    });
    expect(content.getAttribute("contenteditable")).toBe("true");

    await user.click(within(form).getByRole("button", { name: /Save item/ }));
    await waitFor(() =>
      expect(content.getAttribute("contenteditable")).toBe("false")
    );
    expect(
      within(form).getByRole("button", { name: "Undo" }).matches(":disabled")
    ).toBe(true);

    finishSave();
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    await waitFor(() =>
      expect(
        within(
          screen.getByRole("group", { name: "Edit “Credibility”" })
        ).getByRole("textbox", { name: /^Content/ }).getAttribute("contenteditable")
      ).toBe("true")
    );
  });

  it.each([
    [
      "jurisdiction_not_available",
      403,
      "You do not belong to Decision Tribunal, or it is not available to you.",
    ],
    [
      "permission_denied",
      403,
      "Your role cannot change the legal wording of Decision Tribunal.",
    ],
    [
      "jurisdiction_not_in_scope",
      403,
      "Decision Tribunal is not the jurisdiction you are working in.",
    ],
    [
      "no_jurisdiction",
      403,
      "The role you are working as is not tied to one jurisdiction",
    ],
    ["context_required", 403, "Choose where you are working"],
  ])("explains %s, without offering a retry", async (code, status, text) => {
    request.mockResolvedValue({ error: "raw message", status, code });
    render(<AdminPage />);

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(new RegExp(text))).toBeTruthy();
    expect(within(alert).queryByText("raw message")).toBeNull();
    expect(within(alert).queryByRole("button", { name: "Retry" })).toBeNull();
    expect(screen.queryByText(/Editing the legal wording/)).toBeNull();
  });

  it("offers a retry for a failure that trying again could fix", async () => {
    request.mockResolvedValueOnce({
      error: "HTTP error! status: 500",
      status: 500,
    });
    serve();
    const user = userEvent.setup();
    render(<AdminPage />);

    await user.click(await screen.findByRole("button", { name: "Retry" }));
    expect(
      await screen.findByText(/Editing the legal wording of/)
    ).toBeTruthy();
  });

  it("says why a refused save was refused", async () => {
    serve();
    const { user, form } = await openItem("Credibility");
    request.mockResolvedValue({
      error: "Your role does not allow this.",
      status: 403,
      code: "permission_denied",
    });
    await user.click(within(form).getByRole("button", { name: /Save item/ }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        expect.stringContaining("Your role cannot change the legal wording")
      )
    );
  });

  it("waits for the jurisdiction before asking for anything", () => {
    mockContext = NEUTRAL;
    render(<AdminPage />);

    expect(request).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says so, and asks for nothing, when the tab works in no jurisdiction", () => {
    mockContext = jurisdictionContextValue(null);
    render(<AdminPage />);

    expect(request).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toMatch(
      /not working in a jurisdiction yet/
    );
  });

  it("shows each tab only to a role holding its permission (DIAAT-384)", async () => {
    serve();
    const tabsFor = async (persona: MeResponse) => {
      mockPersona = persona;
      const { unmount } = render(<AdminPage />);
      const names = (await screen.findAllByRole("tab")).map((t) =>
        (t.textContent ?? "").trim()
      );
      unmount();
      return names;
    };

    // DIAAT-406: the legal text manager has the legal text only; the jurisdiction
    // administrator its users, templates and approvals; the super administrator the
    // jurisdictions, their administrators and user accounts.
    expect(await tabsFor(ME.legalTextManager)).toEqual(["Document Content"]);
    expect(await tabsFor(ME.jurisdictionAdministrator)).toEqual([
      "Templates",
      "Users",
      "Approvals",
    ]);
    expect(await tabsFor(ME.jurisdictionSuperAdministrator)).toEqual([
      "Jurisdictions",
      "User accounts",
    ]);
    // DIAAT-403: a system administrator gives only the super administrator role,
    // so it has no Jurisdictions tab.
    expect(await tabsFor(ME.sysadminOnly)).toEqual([
      "Super administrators",
      "Feature flags",
      "Feedback",
    ]);
    // The same tabs for a system administrator who holds other roles, while acting as one.
    expect(await tabsFor(ME.sysadminMultiAsSystem)).toEqual([
      "Super administrators",
      "Feature flags",
      "Feedback",
    ]);
  });

  it("shows a judge no tab at all", async () => {
    serve();
    mockPersona = ME.judge;
    render(<AdminPage />);

    expect(
      await screen.findByText("There is nothing to manage here in your role.")
    ).toBeTruthy();
    expect(screen.queryAllByRole("tab")).toEqual([]);
  });

  it("shows a system administrator acting as a judge no tab at all (DIAAT-403)", async () => {
    serve();
    mockPersona = ME.sysadminMultiAsJudge;
    render(<AdminPage />);

    expect(
      await screen.findByText("There is nothing to manage here in your role.")
    ).toBeTruthy();
    expect(screen.queryAllByRole("tab")).toEqual([]);
    expect(screen.queryByText("Super administrators")).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it("opens on the first tab the role has, and does not load legal wording for a role without it", async () => {
    mockPersona = ME.jurisdictionAdministrator;
    serve();
    render(<AdminPage />);

    // The Templates tab (DIAAT-344) shows the active jurisdiction's templates.
    expect(
      await screen.findByRole("heading", { name: /Templates/ })
    ).toBeTruthy();
    expect(request).toHaveBeenCalledWith(
      "/admin/jurisdictions/DT/templates",
      undefined
    );
    expect(request).not.toHaveBeenCalledWith(LISTS, expect.anything());
  });

  it("asks a jurisdiction administrator to choose a jurisdiction before managing its templates", () => {
    mockPersona = ME.jurisdictionAdministrator;
    mockContext = jurisdictionContextValue(null);
    render(<AdminPage />);

    expect(screen.getByRole("heading", { name: "Templates" })).toBeTruthy();
    expect(
      screen.getByText(
        "Choose a jurisdiction to work in from the top of the page to manage its templates."
      )
    ).toBeTruthy();
    expect(request).not.toHaveBeenCalled();
  });

  it("opens the working Users panel, which asks the API for the roles and the users (DIAAT-385)", async () => {
    mockPersona = ME.jurisdictionAdministrator;
    const user = userEvent.setup();
    render(<AdminPage />);
    await user.click(await screen.findByRole("tab", { name: /Users/ }));

    expect(await screen.findByRole("heading", { name: "Users" })).toBeTruthy();
    expect(screen.queryByText(/not available in this screen yet/)).toBeNull();
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith("/admin/roles", expect.anything())
    );
    expect(request).toHaveBeenCalledWith(
      expect.stringContaining("/admin/users"),
      expect.anything()
    );
  });

  it("shows the working jurisdictions panel to a role that manages jurisdictions", async () => {
    mockPersona = ME.jurisdictionSuperAdministrator;
    const user = userEvent.setup();
    render(<AdminPage />);
    await user.click(await screen.findByRole("tab", { name: /Jurisdictions/ }));

    expect(await screen.findByText("Jurisdictions panel")).toBeTruthy();
  });

  it("keeps the jurisdictions panel, and so its unsaved edits, while another tab is open (DIAAT-344)", async () => {
    mockPersona = ME.jurisdictionSuperAdministrator;
    request.mockResolvedValue({ data: { items: [], total: 0 }, status: 200 });
    const user = userEvent.setup();
    render(<AdminPage />);
    const panel = await screen.findByText("Jurisdictions panel");
    const panelState = () =>
      panel.closest('[role="tabpanel"]')?.getAttribute("data-state");

    await user.click(screen.getByRole("tab", { name: "User accounts" }));
    await screen.findByRole("heading", { name: "User accounts" });
    expect(panel.isConnected).toBe(true);
    expect(panelState()).toBe("inactive");

    await user.click(screen.getByRole("tab", { name: "Jurisdictions" }));
    expect(screen.queryByRole("heading", { name: "User accounts" })).toBeNull();
    expect(panel.isConnected).toBe(true);
    expect(panelState()).toBe("active");
  });

  it("opens the working User accounts panel, which asks the API for the accounts (DIAAT-406)", async () => {
    mockPersona = ME.jurisdictionSuperAdministrator;
    request.mockResolvedValue({ data: { items: [], total: 0 }, status: 200 });
    const user = userEvent.setup();
    render(<AdminPage />);
    await user.click(await screen.findByRole("tab", { name: "User accounts" }));

    expect(
      await screen.findByRole("heading", { name: "User accounts" })
    ).toBeTruthy();
    expect(await screen.findByText("No users yet.")).toBeTruthy();
    expect(request).toHaveBeenCalledWith("/admin/users?page=1&page_size=25", {
      method: "GET",
      cache: "no-store",
    });
  });

  it("says there is nothing to manage for a role with no admin permission", async () => {
    mockPersona = ME.judge;
    render(<AdminPage />);

    expect(await screen.findByText(/nothing to manage here/)).toBeTruthy();
    expect(screen.queryByRole("tab")).toBeNull();
  });

  it("keeps the other tabs reachable when the legal wording is refused", async () => {
    mockPersona = {
      ...ME.legalTextManager,
      permissions: [...ME.legalTextManager.permissions, "users.manage"],
    };
    request.mockResolvedValue({
      error: "x",
      status: 403,
      code: "permission_denied",
    });
    render(<AdminPage />);

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(await screen.findByRole("tab", { name: /Users/ })).toBeTruthy();
  });
});

// DIAAT-332: switching jurisdiction reloads the tab, so it waits for edits to be
// saved or discarded, and for a save to finish.
describe("Admin area and switching jurisdiction", () => {
  beforeEach(() => {
    mockContext = asDt();
    request.mockReset();
    vi.mocked(toast.success).mockClear();
    mockPersona = ME.legalTextManager;
  });

  it("allows a switch while nothing is edited, the rich text loaded included", async () => {
    serve();
    const { form } = await openItem("Credibility");
    await within(form).findByRole("textbox", { name: /^Content/ });

    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
  });

  it("stops a switch while an edit is unsaved, and allows it once the edit is undone", async () => {
    serve();
    const { user, titleBox } = await openItem("Credibility");

    await user.type(titleBox, "!");
    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "unsaved_changes",
    });

    await user.type(titleBox, "{Backspace}");
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
  });

  it("stops a switch while a save is under way, and allows it once saved", async () => {
    let finishSave: () => void = () => undefined;
    serve(
      [FRAMEWORKS],
      () =>
        new Promise<void>((resolve) => {
          finishSave = resolve;
        })
    );
    const { user, form, titleBox } = await openItem("Credibility");
    await user.type(titleBox, "!");
    await user.click(within(form).getByRole("button", { name: /Save item/ }));

    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "busy",
    });
    finishSave();
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    await waitFor(() =>
      expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined()
    );
  });

  it("stops caring once the admin area is left", async () => {
    serve();
    const user = userEvent.setup();
    const { unmount } = render(<AdminPage />);
    await user.click(await screen.findByRole("button", { name: "Credibility" }));
    await user.type(screen.getByLabelText(/^Title/), "!");
    await expect(prepareForJurisdictionSwitch()).rejects.toBeDefined();

    unmount();

    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
  });
});
