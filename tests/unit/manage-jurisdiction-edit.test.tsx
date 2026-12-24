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
import type { MeResponse } from "@/lib/access/types";
import type * as api from "@/lib/admin-jurisdictions-api";
import { apiClient } from "@/lib/api-client";
import type { HistoryVersion } from "@/lib/history-api";
import { prepareForJurisdictionSwitch } from "@/lib/jurisdiction-switch";
import { setFlash, takeFlash } from "@/lib/manage/flash";
import { ME } from "../access-helpers";

// M-6, S-6.12 (manageother-18): Manage > Jurisdictions > Edit {CODE}. What is missing before it can
// go live, the about fields, the stage and the service lead's sign-off, the confirm for moving a
// Live jurisdiction down or off, a stale version, the history drawer and going back, the
// administrators, and edits that survive leaving the section. The rules are the API's; the fake
// below answers as it does.

vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

let persona: MeResponse = ME.jurisdictionSuperAdministrator;
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => persona)
);
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} onClick={(event) => event.preventDefault()} {...rest}>
      {children}
    </a>
  ),
}));

import { JurisdictionEditPage } from "@/components/manage/jurisdictions/jurisdiction-edit-page";
import { ManageDraftProvider } from "@/components/manage/manage-draft-context";
import { toast } from "@/lib/toast";

const request = vi.mocked(apiClient.request);

// Radix Select and Checkbox use DOM APIs jsdom does not have.
Element.prototype.scrollIntoView ??= vi.fn();
Element.prototype.hasPointerCapture ??= vi.fn(() => false);
Element.prototype.releasePointerCapture ??= vi.fn();
globalThis.ResizeObserver ??= class {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
};

const NOT_READY = [
  "Add the screen wording for: Under the service name.",
  "Add what a case reference is called.",
  "Assign at least one jurisdiction admin.",
];

const ET: api.AdminJurisdiction = {
  code: "ET",
  name: "Employment Tribunal",
  display_name: "Employment Tribunals (ET)",
  service: "England and Wales",
  stage: "draft",
  enabled: true,
  settings: { wording: {}, features: { hearing_recordings: false } },
  resolved_settings: {},
  member_count: 0,
  problems: NOT_READY,
  version: "v1",
};
const LIVE: api.AdminJurisdiction = {
  ...ET,
  code: "IAC",
  name: "Immigration and Asylum Chamber",
  display_name: null,
  service: null,
  stage: "live",
  sign_off: { service_lead: "A Lead", signed_off_at: "2026-11-12T10:00:00" },
  problems: [],
  settings: {
    wording: { "records.column_title": "Appeal number" },
    features: { hearing_recordings: true },
  },
  resolved_settings: { case_reference_name: "Appeal number" },
  version: "v7",
};

type Holder = {
  assignmentId: string;
  email: string;
  id: string;
  pending?: boolean;
};

const version = (
  number: number,
  extra: Partial<HistoryVersion> = {}
): HistoryVersion => ({
  number,
  saved_at: "2026-11-12T14:05:00Z",
  saved_by: { id: "u1", email: "lead@example.test", name: "A Lead" },
  restored_from: null,
  first: false,
  content_as_now: false,
  changes: [],
  ...extra,
});
const HISTORY: HistoryVersion[] = [
  version(3, {
    content_as_now: true,
    changes: [
      {
        setting: "settings.wording.records.column_title",
        before: "Title",
        after: "Appeal number",
      },
    ],
  }),
  version(2, {
    saved_by: null,
    changes: [{ setting: "enabled", before: false, after: true }],
  }),
  version(1, { first: true }),
];

interface Options {
  jurisdictions?: api.AdminJurisdiction[];
  admins?: Holder[];
  /** The save is refused with this. */
  putRefusal?: {
    error: string;
    status: number;
    code?: string;
    problems?: string[];
  };
  /** The list cannot be read. */
  listRefused?: boolean;
}

function serve({
  jurisdictions = [ET, LIVE],
  admins = [],
  putRefusal,
  listRefused = false,
}: Options = {}) {
  let list = [...jurisdictions];
  const holders = [...admins];
  request.mockReset();
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit) => {
      const method = options?.method ?? "GET";
      const body = options?.body ? JSON.parse(String(options.body)) : undefined;
      if (endpoint === "/admin/jurisdictions" && method === "GET") {
        return listRefused
          ? { error: "Service unavailable", status: 503 }
          : {
              data: list.map((row) =>
                row.code === "ET" && holders.length > 0
                  ? {
                      ...row,
                      problems: (row.problems ?? []).filter(
                        (p) => !/admin/.test(p)
                      ),
                    }
                  : row
              ),
            };
      }
      if (endpoint === "/admin/jurisdictions/wording-keys") {
        return {
          data: {
            keys: {
              "records.column_title": "What a case reference is called",
              "help.subtitle": "Under the service name",
            },
          },
        };
      }
      const history = endpoint.match(
        /^\/admin\/jurisdictions\/(\w+)\/history$/
      );
      if (history) return { data: { versions: HISTORY } };
      const restore = endpoint.match(
        /^\/admin\/jurisdictions\/(\w+)\/history\/(\d+)\/restore$/
      );
      if (restore && method === "POST") {
        const current = list.find((row) => row.code === restore[1]);
        if (!current || current.version !== body.version) {
          return { error: "changed", status: 409, code: "edit_conflict" };
        }
        const restored = { ...current, version: `${current.version}-restored` };
        list = list.map((row) => (row.code === restored.code ? restored : row));
        return { data: restored };
      }
      const put = endpoint.match(/^\/admin\/jurisdictions\/(\w+)$/);
      if (put && method === "PUT") {
        if (putRefusal) return putRefusal;
        const existing = list.find((row) => row.code === put[1]);
        if (!existing || existing.version !== body.version) {
          return { error: "changed", status: 409, code: "edit_conflict" };
        }
        const { version: _v, sign_off: signOff, ...fields } = body;
        const saved = {
          ...existing,
          ...fields,
          sign_off:
            fields.stage === "live"
              ? signOff
                ? {
                    service_lead: signOff.service_lead,
                    signed_off_at: "2026-12-01T10:00:00",
                  }
                : (existing.sign_off ?? null)
              : null,
          version: `${existing.version}+`,
        } as api.AdminJurisdiction;
        list = list.map((row) => (row.code === saved.code ? saved : row));
        return { data: saved };
      }
      if (endpoint.startsWith("/admin/users?") && method === "GET") {
        const items = holders.map((holder) => ({
          id: holder.id,
          email: holder.email,
          name: null,
          is_active: true,
          pending: !!holder.pending,
          assignments: [
            {
              id: holder.assignmentId,
              jurisdiction: { code: "ET", name: "ET" },
              role: "JurisdictionAdministrator",
            },
          ],
        }));
        return {
          data: { items, total: items.length, page: 1, page_size: 100 },
        };
      }
      if (endpoint === "/admin/assignments" && method === "POST") {
        holders.push({
          assignmentId: `a-${holders.length + 1}`,
          id: `holder-${holders.length + 1}`,
          email: body.email ?? "me@example.test",
          pending: true,
        });
        return { data: { id: "new" }, status: 201 };
      }
      if (endpoint.startsWith("/admin/assignments/") && method === "DELETE") {
        const index = holders.findIndex(
          (holder) => holder.assignmentId === endpoint.split("/").pop()
        );
        holders.splice(index, 1);
        return { data: undefined, status: 204 };
      }
      throw new Error(`Unexpected ${method} ${endpoint}`);
    }
  );
  return {
    /** Someone else saves `code` meanwhile. */
    changeElsewhere(code: string, name: string) {
      list = list.map((row) =>
        row.code === code ? { ...row, name, version: `${row.version}+` } : row
      );
    },
    puts: () =>
      request.mock.calls
        .filter(([, o]) => o?.method === "PUT")
        .map(([endpoint, o]) => ({
          endpoint: String(endpoint),
          body: JSON.parse(String(o?.body)),
        })),
  };
}

async function open(code = "ET", wrap = false) {
  const user = userEvent.setup();
  const page = <JurisdictionEditPage code={code} />;
  const view = render(
    wrap ? <ManageDraftProvider>{page}</ManageDraftProvider> : page
  );
  await screen.findByRole("button", { name: "Save" });
  return { user, view };
}

type User = ReturnType<typeof userEvent.setup>;
const save = (user: User) =>
  user.click(screen.getByRole("button", { name: "Save" }));
const chooseStage = async (user: User, word: "Draft" | "Test" | "Live") => {
  await user.click(screen.getByLabelText("Who sees it"));
  await user.click(await screen.findByRole("option", { name: word }));
};

beforeEach(() => {
  persona = ME.jurisdictionSuperAdministrator;
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  takeFlash("");
  document.title = "";
});
afterEach(() => {
  cleanup();
});

describe("Manage Edit a jurisdiction", () => {
  describe("the page", () => {
    it("has a breadcrumb back to the list, one h1, the name beneath it, and a History button", async () => {
      serve();
      await open();

      const crumb = screen.getByRole("navigation", { name: "Breadcrumb" });
      expect(
        within(crumb)
          .getByRole("link", { name: "Jurisdictions" })
          .getAttribute("href")
      ).toBe("/manage/jurisdictions");
      expect(
        screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)
      ).toEqual(["Edit ET"]);
      expect(screen.getByText("Employment Tribunal")).toBeTruthy();
      expect(screen.getByRole("button", { name: "History" })).toBeTruthy();
      expect(document.title).toBe("Edit ET – BenchNotes");
    });

    it("shows the about fields from the stored jurisdiction, with the code read only", async () => {
      serve();
      await open();

      expect(
        screen.getByRole("group", { name: "About the jurisdiction" })
      ).toBeTruthy();
      const codeInput = screen.getByLabelText("Code") as HTMLInputElement;
      expect([codeInput.value, codeInput.readOnly]).toEqual(["ET", true]);
      expect(screen.getByText("Set when it was added")).toBeTruthy();
      expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe(
        "Employment Tribunal"
      );
      expect(
        (screen.getByLabelText("Display name (optional)") as HTMLInputElement)
          .value
      ).toBe("Employment Tribunals (ET)");
      expect(
        (screen.getByLabelText("Service (optional)") as HTMLInputElement).value
      ).toBe("England and Wales");
      expect(screen.getByLabelText("Who sees it").textContent).toBe("Draft");
      expect(
        screen.getByText(
          "Draft: only its administrators. Test: its test group too (chosen in People). Live: everyone with a role there."
        )
      ).toBeTruthy();
      expect(
        screen.getByLabelText("Enabled").getAttribute("aria-checked")
      ).toBe("true");
      expect(
        screen
          .getByLabelText("Uses hearing recordings")
          .getAttribute("aria-checked")
      ).toBe("false");
    });

    it("keeps the one h1 node, and its focus, while the list loads and arrives", async () => {
      serve();
      const user = userEvent.setup();
      render(<JurisdictionEditPage code="ET" />);
      const heading = screen.getByRole("heading", { level: 1 });
      heading.focus();
      await screen.findByRole("button", { name: "Save" });
      expect(heading.isConnected).toBe(true);
      expect(document.activeElement).toBe(heading);
      expect(user).toBeTruthy();
    });

    it("shows the message a save has left for it (a jurisdiction was just added)", async () => {
      setFlash(
        "ET added as a Draft. Appoint its administrators next.",
        "/manage/jurisdictions/ET"
      );
      serve();
      await open();
      expect(
        (await screen.findAllByRole("status")).some(
          (el) =>
            el.textContent ===
            "ET added as a Draft. Appoint its administrators next."
        )
      ).toBe(true);
    });

    it("says so for a code that is not in the list, and for a list that cannot be read", async () => {
      serve();
      render(<JurisdictionEditPage code="XX" />);
      expect(
        await screen.findByText(
          "There is no jurisdiction XX, or you can’t edit it."
        )
      ).toBeTruthy();
      expect(screen.queryByRole("button", { name: "History" })).toBeNull();
      expect(
        screen.getByRole("link", { name: "Back to Jurisdictions" })
      ).toBeTruthy();
      cleanup();

      serve({ listRefused: true });
      const user = userEvent.setup();
      render(<JurisdictionEditPage code="ET" />);
      expect(await screen.findByText("Service unavailable")).toBeTruthy();
      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
      expect(user).toBeTruthy();
      expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    });

    it("asks the API for nothing without jurisdictions.manage", async () => {
      persona = ME.judge;
      serve();
      render(<JurisdictionEditPage code="ET" />);
      expect(
        await screen.findByText(
          "You don’t have permission to edit a jurisdiction."
        )
      ).toBeTruthy();
      expect(request).not.toHaveBeenCalled();
    });
  });

  describe("what is missing before it can go live", () => {
    it("lists a Draft's checklist as links, with the status in words, and the API's other problems", async () => {
      serve({ jurisdictions: [{ ...ET, problems: NOT_READY }] });
      await open();

      expect(screen.getByText("This jurisdiction is in Draft.")).toBeTruthy();
      expect(
        screen.getByText(/Only its administrators can see it\./)
      ).toBeTruthy();
      const admin = screen.getByRole("link", {
        name: /At least one administrator/,
      });
      expect(admin.getAttribute("href")).toBe(
        "#jurisdiction-administrators-who"
      );
      expect(admin.parentElement?.textContent).toContain("(not done)");
      const caseReference = screen.getByRole("link", {
        name: /What a case reference is called/,
      });
      expect(caseReference.parentElement?.textContent).toContain("(not done)");
      const signOff = screen.getByRole("link", {
        name: /The service lead’s sign-off/,
      });
      expect(signOff.parentElement?.textContent).toContain("(not done)");
      // The API's own words for what the checklist has no item for.
      expect(
        screen.getByText("Add the screen wording for: Under the service name.")
      ).toBeTruthy();
    });

    it("says done for what is there, from the API's problems and from what is typed", async () => {
      serve({
        jurisdictions: [
          { ...ET, problems: ["Add what a case reference is called."] },
        ],
      });
      const { user } = await open();

      const admin = screen.getByRole("link", {
        name: /At least one administrator/,
      });
      expect(admin.parentElement?.textContent).toContain("(done)");
      const caseReference = () =>
        screen.getByRole("link", { name: /What a case reference is called/ });
      expect(caseReference().parentElement?.textContent).toContain(
        "(not done)"
      );

      await user.click(caseReference());
      const input = screen.getByLabelText(
        "What a case reference is called"
      ) as HTMLInputElement;
      await waitFor(() => expect(document.activeElement).toBe(input));
      await user.type(input, "Appeal number");
      expect(caseReference().parentElement?.textContent).toContain("(done)");
    });

    it("says Test in its notice, and nothing at all for a Live jurisdiction", async () => {
      serve({ jurisdictions: [{ ...ET, stage: "test" }, LIVE] });
      await open("ET");
      expect(screen.getByText("This jurisdiction is in Test.")).toBeTruthy();
      expect(
        screen.getByText(/Its administrators and test group can see it\./)
      ).toBeTruthy();
      cleanup();

      render(<JurisdictionEditPage code="IAC" />);
      await screen.findByRole("button", { name: "Save" });
      expect(screen.queryByText(/This jurisdiction is in/)).toBeNull();
    });

    it("moves focus to the sign-off field once Live is chosen, and to Who sees it before", async () => {
      serve({ jurisdictions: [{ ...ET, stage: "test", problems: [] }] });
      const { user } = await open();

      await user.click(
        screen.getByRole("link", { name: /The service lead’s sign-off/ })
      );
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByLabelText("Who sees it")
        )
      );
      await chooseStage(user, "Live");
      await user.click(
        screen.getByRole("link", { name: /The service lead’s sign-off/ })
      );
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByLabelText("Service lead who signed it off")
        )
      );
    });

    it("shows the API's list of what is missing when it refuses to move the stage", async () => {
      serve({
        // Named, so the move is sent and it is the API that refuses it.
        jurisdictions: [
          {
            ...ET,
            resolved_settings: { case_reference_name: "Appeal number" },
          },
          LIVE,
        ],
        putRefusal: {
          error:
            "ET is not ready to be switched on. Assign at least one jurisdiction admin.",
          status: 400,
          code: "jurisdiction_not_ready",
          problems: ["Assign at least one jurisdiction admin."],
        },
      });
      const { user } = await open();
      await chooseStage(user, "Test");
      await save(user);

      const alert = await screen.findByText(
        "ET is not ready to be switched on."
      );
      expect(alert.closest("[role=alert]")?.textContent).toContain(
        "Assign at least one jurisdiction admin."
      );
      expect(toast.error).toHaveBeenCalled();
    });
  });

  describe("while a save runs and when it is refused", () => {
    it("stops edits with inert, not a disabled fieldset, and puts focus back where the person was when the save is refused", async () => {
      serve({
        putRefusal: { error: "The service is down.", status: 503 },
      });
      const respond = request.getMockImplementation() as (
        endpoint: string,
        options?: RequestInit
      ) => Promise<unknown>;
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      request.mockImplementation((async (
        endpoint: string,
        options?: RequestInit
      ) => {
        if (options?.method === "PUT") await gate;
        return respond(endpoint, options);
      }) as never);
      const { user, view } = await open();
      const about = screen.getByRole("group", {
        name: "About the jurisdiction",
      });
      expect(about.hasAttribute("inert")).toBe(false);

      // Enter in the Name field saves from there.
      const name = screen.getByLabelText("Name");
      await user.click(name);
      await user.keyboard("{Enter}");
      await waitFor(() => expect(about.hasAttribute("inert")).toBe(true));
      // No disabled fieldset wraps the form: it would make every control look unavailable.
      expect(view.container.querySelector("fieldset[disabled]")).toBeNull();
      expect(about.tagName).not.toBe("FIELDSET");
      // A browser takes focus off a control that goes inert or disabled.
      (document.activeElement as HTMLElement | null)?.blur();

      release();
      await screen.findByText("The service is down.");
      await waitFor(() => expect(about.hasAttribute("inert")).toBe(false));
      expect(document.activeElement).toBe(name);
    });

    it("puts focus back on Save when the Save button was the one used", async () => {
      serve({ putRefusal: { error: "The service is down.", status: 503 } });
      const { user } = await open();
      const button = screen.getByRole("button", { name: "Save" });
      await user.click(button);
      await screen.findByText("The service is down.");
      await waitFor(() => expect(document.activeElement).toBe(button));
    });
  });

  describe("saving", () => {
    it("sends what the API's rules need: the stage, display name, service, enabled, recordings and the version it loaded", async () => {
      const fake = serve({ jurisdictions: [{ ...ET, problems: [] }] });
      const { user } = await open();
      await user.clear(screen.getByLabelText("Name"));
      await user.type(screen.getByLabelText("Name"), "Employment Tribunals");
      await user.click(screen.getByLabelText("Uses hearing recordings"));
      await save(user);

      await waitFor(() => expect(fake.puts()).toHaveLength(1));
      expect(fake.puts()[0]).toEqual({
        endpoint: "/admin/jurisdictions/ET",
        body: {
          name: "Employment Tribunals",
          display_name: "Employment Tribunals (ET)",
          service: "England and Wales",
          stage: "draft",
          enabled: true,
          settings: {
            wording: {},
            case_reference: { name: "", example: "" },
            dictation_stop_guidance: "",
            features: { hearing_recordings: true },
          },
          version: "v1",
        },
      });
      expect(toast.success).toHaveBeenCalledWith("ET saved.");
      // The page says it too (D24), and the next save names the new version.
      expect(
        screen
          .getAllByRole("status")
          .some((el) => el.textContent === "ET saved.")
      ).toBe(true);
      await save(user);
      await waitFor(() => expect(fake.puts()).toHaveLength(2));
      expect(fake.puts()[1].body.version).toBe("v1+");
    });

    it("keeps the screen wording the jurisdiction has, drops blank lines and keys the API no longer knows", async () => {
      const fake = serve({
        jurisdictions: [
          {
            ...ET,
            problems: [],
            settings: {
              wording: {
                "records.column_title": "Appeal number",
                "help.subtitle": "   ",
                "retired.key": "x",
              },
            },
          },
        ],
      });
      const { user } = await open();
      await save(user);
      await waitFor(() => expect(fake.puts()).toHaveLength(1));
      expect(fake.puts()[0].body.settings.wording).toEqual({
        "records.column_title": "Appeal number",
      });
    });

    it("asks for a name with the error pattern, and sends nothing", async () => {
      const fake = serve();
      const { user } = await open();
      await user.clear(screen.getByLabelText("Name"));
      await save(user);

      const summary = (
        await screen.findByRole("heading", { name: /There.s a problem/ })
      ).closest("[role=alert]") as HTMLElement;
      expect(
        within(summary).getByRole("link", { name: "Enter a name" })
      ).toBeTruthy();
      expect(document.activeElement).toBe(summary);
      expect(document.title).toBe("Error: Edit ET – BenchNotes");
      expect(screen.getByLabelText("Name").getAttribute("aria-invalid")).toBe(
        "true"
      );
      expect(fake.puts()).toHaveLength(0);
    });

    it("discards the edits with a named toast, and the form is the stored copy again", async () => {
      serve();
      const { user } = await open();
      const discard = screen.getByRole("button", { name: "Discard changes" });
      expect((discard as HTMLButtonElement).disabled).toBe(true);
      await user.type(screen.getByLabelText("Name"), " changed");
      expect((discard as HTMLButtonElement).disabled).toBe(false);
      await user.click(discard);

      expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe(
        "Employment Tribunal"
      );
      expect(toast.success).toHaveBeenCalledWith("Changes discarded");
      expect(
        screen
          .getAllByRole("status")
          .some((el) => el.textContent === "Changes discarded")
      ).toBe(true);
    });
  });

  describe("going Live (DIAAT-347)", () => {
    it("needs the service lead's name and the box ticked, and each missing item is named", async () => {
      const fake = serve({
        jurisdictions: [{ ...ET, stage: "test", problems: [] }],
      });
      const { user } = await open();
      expect(
        screen.queryByRole("group", { name: "Sign-off to go live" })
      ).toBeNull();

      await chooseStage(user, "Live");
      expect(
        screen.getByRole("group", { name: "Sign-off to go live" })
      ).toBeTruthy();
      await save(user);
      expect(
        (
          await screen.findAllByText(
            "Enter the service lead's name and tick that they have signed it off."
          )
        ).length
      ).toBeGreaterThan(0);
      expect(fake.puts()).toHaveLength(0);

      await user.type(
        screen.getByLabelText("Service lead who signed it off"),
        "A Lead"
      );
      await user.click(
        screen.getByLabelText("The service lead has signed this off")
      );
      await save(user);

      await waitFor(() => expect(fake.puts()).toHaveLength(1));
      expect(fake.puts()[0].body).toMatchObject({
        stage: "live",
        sign_off: { service_lead: "A Lead", confirmed: true },
      });
      expect(toast.success).toHaveBeenCalledWith("ET saved. It’s live.");
      // Signed off, so the fieldset is gone and the line says who.
      await waitFor(() =>
        expect(
          screen.queryByRole("group", { name: "Sign-off to go live" })
        ).toBeNull()
      );
      expect(
        screen.getByText(/Signed off by A Lead on 1 December 2026\./)
      ).toBeTruthy();
    });

    it("marks the sign-off done in the checklist once it is complete", async () => {
      serve({ jurisdictions: [{ ...ET, stage: "test", problems: [] }] });
      const { user } = await open();
      await chooseStage(user, "Live");
      const item = () =>
        screen.getByRole("link", { name: /The service lead’s sign-off/ })
          .parentElement as HTMLElement;
      expect(item().textContent).toContain("(not done)");
      await user.type(
        screen.getByLabelText("Service lead who signed it off"),
        "A Lead"
      );
      await user.click(
        screen.getByLabelText("The service lead has signed this off")
      );
      expect(item().textContent).toContain("(done)");
    });

    it("shows who signed a Live jurisdiction off, and does not ask again for a save that keeps it Live", async () => {
      const fake = serve();
      const { user } = await open("IAC");
      expect(
        screen.getByText("Signed off by A Lead on 12 November 2026.")
      ).toBeTruthy();
      expect(
        screen.queryByRole("group", { name: "Sign-off to go live" })
      ).toBeNull();
      await save(user);
      await waitFor(() => expect(fake.puts()).toHaveLength(1));
      expect(fake.puts()[0].body).not.toHaveProperty("sign_off");
    });
  });

  describe("moving a Live jurisdiction down or off", () => {
    it("asks first, by name, and keeps it Live (nothing sent) when told to", async () => {
      const fake = serve();
      const { user } = await open("IAC");
      await chooseStage(user, "Test");
      await save(user);

      const dialog = await screen.findByRole("alertdialog", {
        name: "Move IAC to Test?",
      });
      expect(
        within(dialog).getByText(
          "Only its administrators and test group will see Immigration and Asylum Chamber. Its judges and legal text managers lose access straight away. Their work is kept."
        )
      ).toBeTruthy();
      await user.click(
        within(dialog).getByRole("button", { name: "Keep it live" })
      );
      expect(fake.puts()).toHaveLength(0);
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("moves it when confirmed, and names Draft with only its administrators", async () => {
      const fake = serve();
      const { user } = await open("IAC");
      await chooseStage(user, "Draft");
      await save(user);
      const dialog = await screen.findByRole("alertdialog", {
        name: "Move IAC to Draft?",
      });
      expect(
        within(dialog).getByText(/^Only its administrators will see/)
      ).toBeTruthy();
      await user.click(
        within(dialog).getByRole("button", { name: "Move to Draft" })
      );

      await waitFor(() => expect(fake.puts()).toHaveLength(1));
      expect(fake.puts()[0].body).toMatchObject({
        stage: "draft",
        enabled: true,
      });
    });

    it("asks the same for switching it off", async () => {
      const fake = serve();
      const { user } = await open("IAC");
      await user.click(screen.getByLabelText("Enabled"));
      await save(user);
      const dialog = await screen.findByRole("alertdialog", {
        name: "Switch IAC off?",
      });
      await user.click(
        within(dialog).getByRole("button", { name: "Switch it off" })
      );
      await waitFor(() => expect(fake.puts()).toHaveLength(1));
      expect(fake.puts()[0].body).toMatchObject({
        stage: "live",
        enabled: false,
      });
    });

    it("does not ask for a Draft, or for a Live jurisdiction whose other settings change", async () => {
      const fake = serve();
      const { user } = await open("IAC");
      await user.click(screen.getByLabelText("Uses hearing recordings"));
      await save(user);
      await waitFor(() => expect(fake.puts()).toHaveLength(1));
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
  });

  describe("a version changed meanwhile", () => {
    it("says so with a Reload that drops the local copy and takes the new one", async () => {
      const fake = serve({ jurisdictions: [{ ...ET, problems: [] }] });
      const { user } = await open();
      await user.type(screen.getByLabelText("Name"), " (mine)");
      fake.changeElsewhere("ET", "Employment Tribunal (theirs)");
      await save(user);

      const notice = await screen.findByText(
        "ET was changed by someone else meanwhile; load it again"
      );
      expect(toast.error).toHaveBeenCalledWith(
        "ET was changed by someone else meanwhile; load it again"
      );
      await user.click(
        within(notice.closest("[role=alert]") as HTMLElement).getByRole(
          "button",
          { name: "Reload" }
        )
      );

      await waitFor(() =>
        expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe(
          "Employment Tribunal (theirs)"
        )
      );
      expect(screen.queryByText(/was changed by someone else/)).toBeNull();
      // And the next save names the version it just read.
      await user.type(screen.getByLabelText("Name"), "!");
      await save(user);
      await waitFor(() => expect(fake.puts()).toHaveLength(2));
      expect(fake.puts()[1].body.version).toBe("v1+");
    });
  });

  describe("history", () => {
    it("opens a drawer with every version, who and when, what changed in words, and the live rule for going back", async () => {
      serve({ jurisdictions: [LIVE] });
      const { user } = await open("IAC");
      await user.click(screen.getByRole("button", { name: "History" }));

      const drawer = await screen.findByRole("dialog", {
        name: "History · IAC",
      });
      expect(
        within(drawer).getByText(
          "Every saved change to Immigration and Asylum Chamber’s settings. Going back makes a new version. Administrators are listed separately."
        )
      ).toBeTruthy();
      const versions = await within(drawer).findByRole("list", {
        name: "Versions",
      });
      const items = Array.from(versions.children) as HTMLElement[];
      expect(items).toHaveLength(3);
      expect(items[0].textContent).toContain("Version 3 (current)");
      expect(items[0].textContent).toContain("A Lead");
      expect(items[0].textContent).toContain(
        "Screen text: What a case reference is called: was Title, now Appeal number"
      );
      expect(items[1].textContent).toContain(
        "not recorded (changed outside the admin area)"
      );
      expect(items[1].textContent).toContain("Enabled: was No, now Yes");
      expect(items[2].textContent).toContain(
        "The history starts here, with the settings as they were then."
      );
      // The current version has no Go back; the others do.
      expect(within(items[0]).queryByRole("button")).toBeNull();
      expect(
        within(items[1]).getByRole("button", {
          name: "Go back to this version 2",
        })
      ).toBeTruthy();
    });

    it("goes back after a named confirm that says what stays as it is, naming the version it edited", async () => {
      serve({ jurisdictions: [LIVE] });
      const { user } = await open("IAC");
      await user.click(screen.getByRole("button", { name: "History" }));
      const drawer = await screen.findByRole("dialog", {
        name: "History · IAC",
      });
      await user.click(
        await within(drawer).findByRole("button", {
          name: "Go back to this version 2",
        })
      );

      const confirm = await screen.findByRole("alertdialog", {
        name: "Go back to version 2?",
      });
      expect(
        within(confirm).getByText(
          "This makes a new version of IAC with version 2’s settings. Who can see it, whether it is on and its sign-off stay as they are now."
        )
      ).toBeTruthy();
      // The prototype's "it may need sign-off again" is not what the API does.
      expect(screen.queryByText(/may need sign-off again/)).toBeNull();
      await user.click(
        within(confirm).getByRole("button", { name: "Go back to version 2" })
      );

      await waitFor(() =>
        expect(toast.success).toHaveBeenCalledWith("IAC is back to version 2.")
      );
      const restore = request.mock.calls.find(([endpoint]) =>
        String(endpoint).endsWith("/restore")
      );
      expect(restore?.[0]).toBe("/admin/jurisdictions/IAC/history/2/restore");
      expect(JSON.parse(String(restore?.[1]?.body))).toEqual({ version: "v7" });
      // The form took the API's copy: the next save names its version.
      await user.keyboard("{Escape}");
      await user.click(screen.getByLabelText("Uses hearing recordings"));
      await save(user);
      await waitFor(() =>
        expect(
          request.mock.calls.filter(([, o]) => o?.method === "PUT")
        ).toHaveLength(1)
      );
      const put = request.mock.calls.find(([, o]) => o?.method === "PUT");
      expect(JSON.parse(String(put?.[1]?.body)).version).toBe("v7-restored");
    });

    it("keeps the confirm open with the API's reason when going back is refused", async () => {
      serve({ jurisdictions: [LIVE] });
      const { user } = await open("IAC");
      await user.click(screen.getByRole("button", { name: "History" }));
      const drawer = await screen.findByRole("dialog", {
        name: "History · IAC",
      });
      await user.click(
        await within(drawer).findByRole("button", {
          name: "Go back to this version 2",
        })
      );
      const base = request.getMockImplementation();
      request.mockImplementation(async (endpoint, options) =>
        String(endpoint).endsWith("/restore")
          ? {
              error: "IAC was changed meanwhile",
              status: 409,
              code: "edit_conflict",
            }
          : (base?.(endpoint, options) as never)
      );
      const confirm = await screen.findByRole("alertdialog", {
        name: "Go back to version 2?",
      });
      await user.click(
        within(confirm).getByRole("button", { name: "Go back to version 2" })
      );
      expect(
        await within(confirm).findByText("IAC was changed meanwhile")
      ).toBeTruthy();
      expect(screen.getByRole("alertdialog")).toBeTruthy();
    });

    it("does not offer going back while there are unsaved edits, and says why", async () => {
      serve({ jurisdictions: [LIVE] });
      const { user } = await open("IAC");
      await user.type(screen.getByLabelText("Name"), "x");
      await user.click(screen.getByRole("button", { name: "History" }));
      const drawer = await screen.findByRole("dialog", {
        name: "History · IAC",
      });
      expect(
        await within(drawer).findByText(
          "Save or discard your changes before going back to an earlier version."
        )
      ).toBeTruthy();
      expect(
        (
          within(drawer).getByRole("button", {
            name: "Go back to this version 2",
          }) as HTMLButtonElement
        ).disabled
      ).toBe(true);
    });

    it("says what an API before the history route answers", async () => {
      serve({ jurisdictions: [LIVE] });
      const base = request.getMockImplementation();
      request.mockImplementation(async (endpoint, options) =>
        String(endpoint).endsWith("/history")
          ? { error: "Not found", status: 404 }
          : (base?.(endpoint, options) as never)
      );
      const { user } = await open("IAC");
      await user.click(screen.getByRole("button", { name: "History" }));
      expect(
        await screen.findByText(
          "The history needs the latest version of the API."
        )
      ).toBeTruthy();
    });

    it("returns focus to the History button when the drawer closes", async () => {
      serve({ jurisdictions: [LIVE] });
      const { user } = await open("IAC");
      const button = screen.getByRole("button", { name: "History" });
      await user.click(button);
      await screen.findByRole("dialog", { name: "History · IAC" });
      await user.keyboard("{Escape}");
      await waitFor(() => expect(document.activeElement).toBe(button));
    });
  });

  describe("administrators", () => {
    it("lists them, adds one by sign-in email, appoints the caller with Add me, and removes one after a confirm", async () => {
      serve({
        jurisdictions: [
          { ...ET, problems: ["Assign at least one jurisdiction admin."] },
        ],
      });
      const { user } = await open();
      expect(
        screen.getByRole("heading", { name: "Administrators of ET" })
      ).toBeTruthy();
      expect(
        screen.getByText(
          /They add users, give and remove judge and legal text manager roles/
        )
      ).toBeTruthy();
      expect(await screen.findByText("Nobody yet.")).toBeTruthy();
      const item = () =>
        screen.getByRole("link", { name: /At least one administrator/ })
          .parentElement as HTMLElement;
      expect(item().textContent).toContain("(not done)");

      await user.type(
        screen.getByLabelText("Sign-in email"),
        "Hamza.Ahmed@justice.gov.uk"
      );
      await user.click(
        screen.getByRole("button", { name: /Add administrator/ })
      );
      expect(
        await screen.findByRole("button", {
          name: "Remove hamza.ahmed@justice.gov.uk",
        })
      ).toBeTruthy();
      // Said on the page, not only in a toast that goes.
      expect(
        screen
          .getByText("hamza.ahmed@justice.gov.uk is now an administrator")
          .getAttribute("role")
      ).toBe("status");
      const post = request.mock.calls.find(
        ([endpoint]) => endpoint === "/admin/assignments"
      );
      expect(JSON.parse(String(post?.[1]?.body))).toEqual({
        user_id: null,
        email: "hamza.ahmed@justice.gov.uk",
        jurisdiction: "ET",
        role: "JurisdictionAdministrator",
      });
      // The checklist reads the API's problems again, so it now says done.
      await waitFor(() => expect(item().textContent).toContain("(done)"));

      await user.click(screen.getByRole("button", { name: "Add me" }));
      await waitFor(() =>
        expect(
          request.mock.calls.filter(
            ([endpoint]) => endpoint === "/admin/assignments"
          )
        ).toHaveLength(2)
      );
      expect(
        JSON.parse(
          String(
            request.mock.calls.filter(
              ([endpoint]) => endpoint === "/admin/assignments"
            )[1][1]?.body
          )
        )
      ).toMatchObject({
        user_id: ME.jurisdictionSuperAdministrator.user.id,
        jurisdiction: "ET",
        role: "JurisdictionAdministrator",
      });

      // Removing needs a second, deliberate step.
      await user.click(
        await screen.findByRole("button", {
          name: /Remove hamza.ahmed@justice.gov.uk/,
        })
      );
      expect(request.mock.calls.some(([, o]) => o?.method === "DELETE")).toBe(
        false
      );
      const confirm = await screen.findByRole("alertdialog", {
        name: "Remove hamza.ahmed@justice.gov.uk?",
      });
      expect(confirm.textContent).toContain(
        "They’ll no longer be able to manage Employment Tribunal."
      );
      await user.click(within(confirm).getByRole("button", { name: "Remove" }));
      await waitFor(() =>
        expect(request.mock.calls.some(([, o]) => o?.method === "DELETE")).toBe(
          true
        )
      );
    });

    it("keeps the edits in the form when an administrator is added, and does not take the row's version", async () => {
      const fake = serve({
        jurisdictions: [
          { ...ET, problems: ["Assign at least one jurisdiction admin."] },
        ],
      });
      const { user } = await open();
      await user.type(screen.getByLabelText("Name"), " (mine)");
      await user.type(screen.getByLabelText("Sign-in email"), "a@example.test");
      await user.click(
        screen.getByRole("button", { name: /Add administrator/ })
      );
      await screen.findByRole("button", { name: "Remove a@example.test" });
      expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe(
        "Employment Tribunal (mine)"
      );
      await save(user);
      await waitFor(() => expect(fake.puts()).toHaveLength(1));
      expect(fake.puts()[0].body.version).toBe("v1");
    });

    it("shows the API's reason when adding is refused", async () => {
      serve();
      const base = request.getMockImplementation();
      request.mockImplementation(async (endpoint, options) =>
        endpoint === "/admin/assignments"
          ? {
              error: "You cannot give that role",
              status: 403,
              code: "assignment_not_allowed",
            }
          : (base?.(endpoint, options) as never)
      );
      const { user } = await open();
      await user.type(
        screen.getByLabelText("Sign-in email"),
        "nope@example.test"
      );
      await user.click(
        screen.getByRole("button", { name: /Add administrator/ })
      );
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith("You cannot give that role")
      );
    });

    it("is not shown without jurisdiction_admin.assign, and its checklist item is not a link", async () => {
      persona = {
        ...ME.jurisdictionSuperAdministrator,
        permissions: ME.jurisdictionSuperAdministrator.permissions.filter(
          (p) => p !== "jurisdiction_admin.assign"
        ),
      };
      serve();
      await open();
      expect(
        screen.queryByRole("heading", { name: /Administrators of/ })
      ).toBeNull();
      expect(
        screen.queryByRole("link", { name: /At least one administrator/ })
      ).toBeNull();
      expect(screen.getByText(/At least one administrator/)).toBeTruthy();
    });
  });

  describe("by permission, and for an older API", () => {
    it("locks what only jurisdiction.create may change, and leaves the recordings and wording editable", async () => {
      persona = {
        ...ME.jurisdictionSuperAdministrator,
        permissions: ME.jurisdictionSuperAdministrator.permissions.filter(
          (p) =>
            p !== "jurisdiction.create" && p !== "jurisdiction_admin.assign"
        ),
      };
      serve({ jurisdictions: [{ ...ET, problems: [] }] });
      await open();

      expect((screen.getByLabelText("Name") as HTMLInputElement).readOnly).toBe(
        true
      );
      expect(
        (screen.getByLabelText("Display name (optional)") as HTMLInputElement)
          .readOnly
      ).toBe(true);
      expect(
        (screen.getByLabelText("Service (optional)") as HTMLInputElement)
          .readOnly
      ).toBe(true);
      expect(screen.getByLabelText("Who sees it").matches(":disabled")).toBe(
        true
      );
      expect(screen.getByLabelText("Enabled").matches(":disabled")).toBe(true);
      expect(
        screen.getByLabelText("Uses hearing recordings").matches(":disabled")
      ).toBe(false);
      expect(
        screen.getByText(/Only a super administrator can change the name/)
      ).toBeTruthy();
    });

    it("explains a 403 permission_denied on save as the rename rule", async () => {
      serve({
        putRefusal: {
          error: "Not allowed",
          status: 403,
          code: "permission_denied",
        },
      });
      const { user } = await open();
      await save(user);
      expect(
        await screen.findByText(
          "Only a super administrator can rename or switch off a jurisdiction. Everything else on this page you can still change."
        )
      ).toBeTruthy();
    });

    it("offers no stage, display name or service, and sends none, to an API that does not report stages", async () => {
      const { stage: _s, problems: _p, ...before } = LIVE;
      const fake = serve({ jurisdictions: [before as api.AdminJurisdiction] });
      const { user } = await open("IAC");

      expect(screen.queryByLabelText("Who sees it")).toBeNull();
      expect(screen.queryByLabelText(/Display name/)).toBeNull();
      expect(screen.queryByLabelText(/^Service/)).toBeNull();
      expect(screen.queryByText(/This jurisdiction is in/)).toBeNull();
      await save(user);
      await waitFor(() => expect(fake.puts()).toHaveLength(1));
      const body = fake.puts()[0].body;
      expect(body).not.toHaveProperty("stage");
      expect(body).not.toHaveProperty("display_name");
      expect(body).not.toHaveProperty("service");
    });

    it("sends a blank display name and service as blank (none), and leaves enabled as it was when not edited", async () => {
      const fake = serve({
        jurisdictions: [
          {
            ...ET,
            display_name: null,
            service: null,
            enabled: false,
            problems: [],
          },
        ],
      });
      const { user } = await open();
      await save(user);
      await waitFor(() => expect(fake.puts()).toHaveLength(1));
      expect(fake.puts()[0].body).toMatchObject({
        display_name: "",
        service: "",
        enabled: false,
      });
    });
  });

  describe("unsaved edits (DIAAT-344, DIAAT-332)", () => {
    it("are held in the Manage layout, so they come back after the section was left, and are said to", async () => {
      serve();
      const user = userEvent.setup();
      // The same provider, the section left and come back to.
      const Both = ({ show }: { show: boolean }) => (
        <ManageDraftProvider>
          {show ? <JurisdictionEditPage code="ET" /> : <p>another section</p>}
        </ManageDraftProvider>
      );
      const again = render(<Both show />);
      await screen.findByRole("button", { name: "Save" });
      await user.type(screen.getByLabelText("Name"), " (draft)");
      again.rerender(<Both show={false} />);
      expect(screen.queryByLabelText("Name")).toBeNull();
      again.rerender(<Both show />);
      await screen.findByRole("button", { name: "Save" });
      expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe(
        "Employment Tribunal (draft)"
      );
      expect(
        screen.getByText("Your unsaved changes to ET are still here.")
      ).toBeTruthy();
      // A save from the held copy still names the version it started from.
      await user.click(screen.getByRole("button", { name: "Save" }));
      expect(request.mock.calls.some(([, o]) => o?.method === "PUT")).toBe(
        true
      );
      const put = request.mock.calls.find(([, o]) => o?.method === "PUT");
      expect(JSON.parse(String(put?.[1]?.body)).version).toBe("v1");
    });

    it("stops a jurisdiction switch while changes are unsaved, not once discarded (DIAAT-332)", async () => {
      serve();
      const { user } = await open();
      await user.type(screen.getByLabelText("Name"), "x");
      await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
        step: "unsaved_changes",
      });
      await user.click(screen.getByRole("button", { name: "Discard changes" }));
      await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
    });
  });
});
