import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminPage from "@/app/admin/page";
import { apiClient } from "@/lib/api-client";
import type { MeResponse } from "@/lib/access/types";
import { jurisdictionContextValue, NEUTRAL } from "@/lib/jurisdiction-context";
import { prepareForJurisdictionSwitch } from "@/lib/jurisdiction-switch";
import { ME } from "../access-helpers";
import { DT, IAC } from "../jurisdiction-helpers";

// DIAAT-342: the admin area edits the legal wording of the jurisdiction the tab
// works in, says which, and explains each refusal.

let mockContext = jurisdictionContextValue(DT);
// DIAAT-373: which tabs show follows the permissions the API returned.
let mockPersona: MeResponse = ME.legalTextManager;
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => mockPersona)
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => mockContext,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
vi.mock("@/components/admin/jurisdictions-panel", () => ({
  JurisdictionsPanel: () => <div>Jurisdictions panel</div>,
}));
vi.mock("@/components/editor/admin-editor", () => ({
  AdminEditor: ({ value }: { value: string }) => <div>{value}</div>,
}));

import { toast } from "sonner";

const request = vi.mocked(apiClient.request);

// The sidebar asks whether the screen is a phone's.
vi.stubGlobal("matchMedia", (query: string) => ({
  matches: false,
  media: query,
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
}));

const framework = (id: string, title: string, rank: number) => ({
  id,
  title,
  rank,
  content: `${title} text`,
  issues: [],
});
const wording = (overrides: Record<string, unknown> = {}) => ({
  jurisdiction: { code: "DT", name: "Decision Tribunal" },
  has_legal_wording: true,
  hearing_types: [
    {
      id: "face_to_face",
      title: "Face to face",
      hearing_title: "Hearing",
      hearing_description: "In person",
    },
  ],
  legal_frameworks: [framework("credibility", "Credibility", 1)],
  anonymity: { statuses: [] },
  ...overrides,
});

const asDt = () => jurisdictionContextValue(DT, [DT]);

function respondWith(body: unknown) {
  request.mockImplementation(async (endpoint: string) => ({
    // The Templates tab (DIAAT-344) reads a list of templates, whatever else a test serves.
    data: /\/templates$/.test(endpoint) ? [] : body,
    status: 200,
  }));
}

describe("Admin area: legal wording of the active jurisdiction (DIAAT-342)", () => {
  beforeEach(() => {
    mockContext = asDt();
    request.mockReset();
    vi.mocked(toast.success).mockClear();
    vi.mocked(toast.error).mockClear();
    mockPersona = ME.legalTextManager;
  });

  it("shows which jurisdiction is being edited, and loads only that one's wording", async () => {
    respondWith(wording());
    render(<AdminPage />);

    const banner = await screen.findByText(/Editing the legal wording of/);
    expect(banner.textContent).toContain("Decision Tribunal (DT)");
    expect(screen.getByText("Credibility")).toBeTruthy();
    // One read, of the one route; the tab's jurisdiction travels as its header.
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith("/admin/document-content", undefined);
    expect(screen.queryByText(/has no legal frameworks yet/)).toBeNull();
  });

  it("names the jurisdiction as the API does, else as the tab was told", async () => {
    respondWith(
      wording({ jurisdiction: { code: "DT", name: "Tribunal of Decisions" } })
    );
    const { unmount } = render(<AdminPage />);
    expect(
      (await screen.findByText(/Editing the legal wording of/)).textContent
    ).toContain("Tribunal of Decisions (DT)");
    unmount();

    respondWith(wording({ jurisdiction: undefined }));
    render(<AdminPage />);
    expect(
      (await screen.findByText(/Editing the legal wording of/)).textContent
    ).toBe(
      "Editing the legal wording of Decision Tribunal. Changes apply to this jurisdiction only."
    );
  });

  it("explains a jurisdiction with no legal frameworks, and that adding one turns them on", async () => {
    respondWith(wording({ has_legal_wording: false, legal_frameworks: [] }));
    render(<AdminPage />);

    expect(
      await screen.findByText(/Decision Tribunal has no legal frameworks yet/)
    ).toBeTruthy();
    expect(
      screen.getByText(/Judges are not asked for legal issues/)
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: /Add framework/ })).toBeTruthy();
  });

  it("warns that deleting the last legal framework removes legal issues for judges", async () => {
    respondWith(wording());
    const user = userEvent.setup();
    render(<AdminPage />);

    await user.click(
      await screen.findByRole("button", { name: "Credibility" })
    );
    await user.click(await screen.findByRole("button", { name: /Delete/ }));

    const dialog = await screen.findByRole("alertdialog");
    expect(
      within(dialog).getByText(/last legal framework of Decision Tribunal/)
    ).toBeTruthy();
    expect(
      within(dialog).getByText(/no longer asked for legal issues/)
    ).toBeTruthy();
  });

  it("does not warn when other legal frameworks remain", async () => {
    respondWith(
      wording({
        legal_frameworks: [
          framework("credibility", "Credibility", 1),
          framework("devaseelan", "Devaseelan", 2),
        ],
      })
    );
    const user = userEvent.setup();
    render(<AdminPage />);

    await user.click(
      await screen.findByRole("button", { name: "Credibility" })
    );
    await user.click(await screen.findByRole("button", { name: /Delete/ }));

    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).queryByText(/last legal framework/)).toBeNull();
  });

  it("does not warn about legal frameworks when deleting a hearing type", async () => {
    respondWith(wording());
    const user = userEvent.setup();
    render(<AdminPage />);

    await screen.findByDisplayValue("Hearing");
    await user.click(screen.getByRole("button", { name: /Delete/ }));

    const dialog = await screen.findByRole("alertdialog", {
      name: "Delete “Face to face”?",
    });
    expect(within(dialog).queryByText(/last legal framework/)).toBeNull();
  });

  it("keeps the legal framework when the delete is cancelled", async () => {
    respondWith(wording());
    const user = userEvent.setup();
    render(<AdminPage />);

    await user.click(
      await screen.findByRole("button", { name: "Credibility" })
    );
    await user.click(await screen.findByRole("button", { name: /Delete/ }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(
      request.mock.calls.filter(([, options]) => options?.method === "DELETE")
    ).toEqual([]);
    expect(toast.success).not.toHaveBeenCalled();
    expect(
      screen.getByRole("heading", { level: 1, name: "Credibility" })
    ).toBeTruthy();
  });

  // DIAAT-415: a jurisdiction on its own templates keeps only legal frameworks.
  it("shows only the legal frameworks of a jurisdiction without the decision template", async () => {
    respondWith(
      wording({
        decision_template: false,
        anonymity: {
          statuses: [
            {
              id: "granted",
              title: "Granted",
              content: "Granted text",
              identifier: "",
              header: "H",
              order_header: "O",
              order_text: "T",
            },
          ],
        },
      })
    );
    render(<AdminPage />);

    expect(
      await screen.findByText(
        /uses its own templates, so only its legal frameworks/
      )
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Credibility" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Add framework/ })).toBeTruthy();
    for (const hidden of [
      "Hearing Types",
      "Face to face",
      "Anonymity",
      "Granted",
    ]) {
      expect(screen.queryByText(hidden)).toBeNull();
    }
    // It opens on its first framework, not on a hearing type it cannot change.
    expect(await screen.findByText("Credibility text")).toBeTruthy();
  });

  it("says what a jurisdiction without the decision template loses with its last framework", async () => {
    respondWith(wording({ decision_template: false }));
    const user = userEvent.setup();
    render(<AdminPage />);

    await user.click(
      await screen.findByRole("button", { name: "Credibility" })
    );
    await user.click(await screen.findByRole("button", { name: /Delete/ }));

    const dialog = await screen.findByRole("alertdialog");
    expect(
      within(dialog).getByText(/legal issues questions have nothing to offer/)
    ).toBeTruthy();
    expect(within(dialog).queryByText(/no longer asked/)).toBeNull();

    // While a template judges can choose must have one answered, the API keeps it.
    const kept =
      "This is the last legal framework, and judges must choose one in “ET judgment”.";
    request.mockImplementation(
      async (_endpoint: string, options?: RequestInit) =>
        options?.method === "DELETE"
          ? { error: kept, status: 409 }
          : { data: wording({ decision_template: false }), status: 200 }
    );
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(kept));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("saves to the same route as before", async () => {
    respondWith(wording());
    const user = userEvent.setup();
    render(<AdminPage />);

    await user.click(
      await screen.findByRole("button", { name: "Face to face" })
    );
    request.mockClear();
    request.mockImplementation(
      async (_endpoint: string, options?: RequestInit) =>
        options?.method === "PUT"
          ? { data: wording().hearing_types[0], status: 200 }
          : { data: wording(), status: 200 }
    );
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(request).toHaveBeenCalledWith(
      "/admin/document-content/hearing-types/face_to_face",
      expect.objectContaining({ method: "PUT" })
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
    ["context_required", 403, "Choose where and as what you are working"],
  ])("explains %s, without offering a retry", async (code, status, text) => {
    request.mockResolvedValue({ error: "raw message", status, code });
    render(<AdminPage />);

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(new RegExp(text))).toBeTruthy();
    expect(within(alert).queryByText("raw message")).toBeNull();
    expect(within(alert).queryByRole("button", { name: "Retry" })).toBeNull();
    expect(screen.queryByText(/Editing the legal wording/)).toBeNull();
  });

  it("explains a jurisdiction without the decision template", async () => {
    request.mockResolvedValue({
      error: "Not available in this jurisdiction",
      status: 404,
    });
    render(<AdminPage />);

    const alert = await screen.findByRole("alert");
    expect(
      within(alert).getByText(
        "Decision Tribunal does not use the decision document, so it has no legal wording to edit."
      )
    ).toBeTruthy();
    expect(within(alert).queryByRole("button", { name: "Retry" })).toBeNull();
  });

  it("offers a retry for a failure that trying again could fix", async () => {
    request.mockResolvedValueOnce({
      error: "HTTP error! status: 500",
      status: 500,
    });
    request.mockResolvedValue({ data: wording(), status: 200 });
    const user = userEvent.setup();
    render(<AdminPage />);

    await user.click(await screen.findByRole("button", { name: "Retry" }));
    expect(
      await screen.findByText(/Editing the legal wording of/)
    ).toBeTruthy();
  });

  it("says why a refused save was refused", async () => {
    respondWith(wording());
    const user = userEvent.setup();
    render(<AdminPage />);

    await user.click(
      await screen.findByRole("button", { name: "Face to face" })
    );
    request.mockResolvedValue({
      error: "Your role does not allow this.",
      status: 403,
      code: "permission_denied",
    });
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Your role cannot change the legal wording of this jurisdiction. Switch to a role that can, or ask a legal text manager."
      )
    );
  });

  it("does not show another jurisdiction's wording if the server answers for one", async () => {
    respondWith(wording({ jurisdiction: { code: "IAC", name: "IAC" } }));
    render(<AdminPage />);

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(/answered for IAC, not DT/)).toBeTruthy();
    expect(screen.queryByText("Credibility")).toBeNull();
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

  it("keeps the IAC's legal wording editor as it was", async () => {
    mockContext = jurisdictionContextValue(IAC);
    respondWith(wording({ jurisdiction: { code: "IAC", name: IAC.name } }));
    render(<AdminPage />);

    const banner = await screen.findByText(/Editing the legal wording of/);
    expect(banner.textContent).toContain(`${IAC.name} (IAC)`);
    expect(request).toHaveBeenCalledWith("/admin/document-content", undefined);
  });

  it("shows each tab only to a role holding its permission (DIAAT-384)", async () => {
    respondWith(wording());
    const tabsFor = async (persona: MeResponse) => {
      mockPersona = persona;
      const { unmount } = render(<AdminPage />);
      const names = (await screen.findAllByRole("tab")).map((t) =>
        (t.textContent ?? "").trim()
      );
      unmount();
      return names;
    };

    // DIAAT-406: the legal text manager has the legal text (and frameworks) only; the
    // jurisdiction administrator its users, templates and approvals; the super
    // administrator the jurisdictions, their administrators and user accounts.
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
    ]);
    // The same tabs for a system administrator who holds other roles, while acting as one.
    expect(await tabsFor(ME.sysadminMultiAsSystem)).toEqual([
      "Super administrators",
      "Feature flags",
    ]);
  });

  it("shows a judge no tab at all", async () => {
    respondWith(wording());
    mockPersona = ME.judge;
    render(<AdminPage />);

    expect(
      await screen.findByText("There is nothing to manage here in your role.")
    ).toBeTruthy();
    expect(screen.queryAllByRole("tab")).toEqual([]);
  });

  it("shows a system administrator acting as a judge no tab at all (DIAAT-403)", async () => {
    respondWith(wording());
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
    respondWith([]); // no templates yet: what the Templates tab reads
    render(<AdminPage />);

    // The Templates tab (DIAAT-344) shows the active jurisdiction's templates.
    expect(
      await screen.findByRole("heading", { name: /Templates/ })
    ).toBeTruthy();
    expect(request).toHaveBeenCalledWith(
      "/admin/jurisdictions/DT/templates",
      undefined
    );
    expect(request).not.toHaveBeenCalledWith(
      "/admin/document-content",
      undefined
    );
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
      code: "jurisdiction_admin_required",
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
    mockPersona = ME.legalTextManager;
  });

  it("allows a switch while nothing is edited", async () => {
    respondWith(wording());
    render(<AdminPage />);
    await screen.findByDisplayValue("Hearing");

    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
  });

  it("stops a switch while an edit is unsaved, and allows it once the edit is undone", async () => {
    respondWith(wording());
    const user = userEvent.setup();
    render(<AdminPage />);

    const title = await screen.findByDisplayValue("Hearing");
    await user.type(title, "!");
    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "unsaved_changes",
    });

    await user.type(title, "{Backspace}");
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
  });

  it("stops a switch for a legal framework issue typed but not yet added", async () => {
    respondWith(wording());
    const user = userEvent.setup();
    render(<AdminPage />);

    await user.click(
      await screen.findByRole("button", { name: "Credibility" })
    );
    await user.type(
      await screen.findByLabelText("New issue"),
      "Is it credible?"
    );

    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "unsaved_changes",
    });
  });

  it("stops a switch while a save is under way, and allows it once saved", async () => {
    respondWith(wording());
    const user = userEvent.setup();
    render(<AdminPage />);
    const title = await screen.findByDisplayValue("Hearing");
    await user.type(title, "!");

    let finishSave: (value: unknown) => void = () => undefined;
    let stored = wording();
    request.mockImplementation(
      async (_endpoint: string, options?: RequestInit) => {
        if (options?.method !== "PUT") return { data: stored, status: 200 };
        const sent = JSON.parse(String(options.body));
        await new Promise((resolve) => {
          finishSave = resolve;
        });
        stored = { ...stored, hearing_types: [sent] };
        return { data: sent, status: 200 };
      }
    );
    await user.click(screen.getByRole("button", { name: "Save" }));

    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "busy",
    });
    finishSave(undefined);
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    // Once the saved wording has been reloaded.
    await waitFor(() =>
      expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined()
    );
  });

  it("keeps stopping a switch while a save is under way after another entry is selected", async () => {
    respondWith(wording());
    const user = userEvent.setup();
    render(<AdminPage />);
    const title = await screen.findByDisplayValue("Hearing");
    await user.type(title, "!");

    let finishSave: (value: unknown) => void = () => undefined;
    let stored = wording();
    request.mockImplementation(
      async (_endpoint: string, options?: RequestInit) => {
        if (options?.method !== "PUT") return { data: stored, status: 200 };
        const sent = JSON.parse(String(options.body));
        await new Promise((resolve) => {
          finishSave = resolve;
        });
        stored = { ...stored, hearing_types: [sent] };
        return { data: sent, status: 200 };
      }
    );
    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.click(screen.getByRole("button", { name: "Credibility" }));
    await screen.findByLabelText("New issue");

    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "busy",
    });
    finishSave(undefined);
    await waitFor(() =>
      expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined()
    );
  });

  it("stops a switch for an unsaved anonymity edit", async () => {
    respondWith(
      wording({
        anonymity: {
          statuses: [
            {
              id: "granted",
              title: "Granted",
              content: "c",
              identifier: "i",
              header: "Header",
              order_header: "OH",
              order_text: "OT",
            },
          ],
        },
      })
    );
    const user = userEvent.setup();
    render(<AdminPage />);

    await user.click(await screen.findByRole("button", { name: "Granted" }));
    await user.type(await screen.findByDisplayValue("Header"), "!");

    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "unsaved_changes",
    });
  });

  it("stops caring once the admin area is left", async () => {
    respondWith(wording());
    const user = userEvent.setup();
    const { unmount } = render(<AdminPage />);
    await user.type(await screen.findByDisplayValue("Hearing"), "!");
    await expect(prepareForJurisdictionSwitch()).rejects.toBeDefined();

    unmount();

    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
  });
});

describe("Admin area: saves and deletes while requests are pending", () => {
  beforeEach(() => {
    mockContext = asDt();
    request.mockReset();
    vi.mocked(toast.success).mockClear();
    mockPersona = ME.legalTextManager;
  });

  const hearingType = (id: string, title: string) => ({
    id,
    title,
    hearing_title: `${title} hearing`,
    hearing_description: `${title} description`,
  });

  it("selects from the refreshed wording after deleting the selected item, not the deleted one", async () => {
    const before = wording({
      hearing_types: [
        hearingType("first", "First"),
        hearingType("second", "Second"),
      ],
    });
    const after = wording({ hearing_types: [hearingType("second", "Second")] });
    let finishReload: () => void = () => undefined;
    let deleted = false;
    request.mockImplementation(
      async (_endpoint: string, options?: RequestInit) => {
        if (options?.method === "DELETE") {
          deleted = true;
          return { data: null, status: 204 };
        }
        if (options?.method === "PUT") {
          return { data: JSON.parse(String(options.body)), status: 200 };
        }
        if (!deleted) return { data: before, status: 200 };
        await new Promise<void>((resolve) => {
          finishReload = resolve;
        });
        return { data: after, status: 200 };
      }
    );
    const user = userEvent.setup();
    render(<AdminPage />);

    await screen.findByDisplayValue("First hearing");
    await user.click(screen.getByRole("button", { name: /Delete/ }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(deleted).toBe(true));
    await waitFor(() =>
      expect(screen.queryByDisplayValue("First hearing")).toBeNull()
    );
    finishReload();

    await screen.findByDisplayValue("Second hearing");
    request.mockClear();
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        "/admin/document-content/hearing-types/second",
        expect.objectContaining({ method: "PUT" })
      )
    );
    expect(request).not.toHaveBeenCalledWith(
      "/admin/document-content/hearing-types/first",
      expect.anything()
    );
  });

  it("keeps what was typed while a save was under way, as unsaved", async () => {
    respondWith(wording());
    const user = userEvent.setup();
    render(<AdminPage />);
    const title = await screen.findByDisplayValue("Hearing");
    await user.type(title, "!");

    let finishSave: () => void = () => undefined;
    let stored = wording();
    request.mockImplementation(
      async (_endpoint: string, options?: RequestInit) => {
        if (options?.method !== "PUT") return { data: stored, status: 200 };
        const sent = JSON.parse(String(options.body));
        await new Promise<void>((resolve) => {
          finishSave = resolve;
        });
        stored = { ...stored, hearing_types: [sent] };
        return { data: sent, status: 200 };
      }
    );
    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.type(title, "?");
    finishSave();

    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.getByDisplayValue("Hearing!?")).toBeTruthy()
    );
    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "unsaved_changes",
    });
  });
});
