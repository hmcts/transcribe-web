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
import { takeFlash } from "@/lib/manage/flash";
import { WORDING_MAP } from "@/lib/manage/wording-map";
import { SIGN_OFF_MISSING } from "@/lib/sign-off";
import { ME } from "../access-helpers";

// M-8, S-6.12, D36 (manageother-22): the settings that replace "Screen wording" on Manage >
// Jurisdictions > Edit. The three fields (party names and Welsh are not rendered, D11, D12), the
// case reference name's rule (required when leaving Draft, a notice on a Test or Live one), the
// error summary and focus, the old wording keys sent back unchanged, and the panel that says
// where each of the 16 keys went. The Add page's side of it is in manage-jurisdictions-add.test.tsx.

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

const request = vi.mocked(apiClient.request);

Element.prototype.scrollIntoView ??= vi.fn();
Element.prototype.hasPointerCapture ??= vi.fn(() => false);
Element.prototype.releasePointerCapture ??= vi.fn();
globalThis.ResizeObserver ??= class {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
};

/** What `GET /admin/jurisdictions/wording-keys` answers: the 16 keys and what each is for. */
const KEYS: Record<string, string> = {
  "home.intro": "Introduction on the home page",
  "help.subtitle": "Under the service name on Help",
  "nav.recordings": "Name of Recordings in the navigation",
  "records.column_title": "Title column of the documents list",
  "records.column_type": "Type column of the documents list",
  "records.search_placeholder": "Search box placeholder",
  "records.search_hint": "Search box hint for screen readers",
  "records.filter_label": "Type filter label for screen readers",
  "records.filter_placeholder": "Type filter placeholder",
  "records.filter_all": "Type filter: all types",
  "records.no_match": "Nothing matched",
  "records.open": "Open button",
  "records.rename_hint": "Rename hint",
  "records.no_transcript": "No transcript found",
  "autosave.record_name": "What a saved record is called in messages",
  "alerts.speech_lost_guidance": "What to do if the speech connection is lost",
};

const DRAFT: api.AdminJurisdiction = {
  code: "ET",
  name: "Employment Tribunal",
  display_name: null,
  service: null,
  stage: "draft",
  enabled: true,
  settings: { wording: {}, features: { hearing_recordings: false } },
  resolved_settings: {},
  member_count: 1,
  problems: [],
  version: "v1",
};
const TEST: api.AdminJurisdiction = {
  ...DRAFT,
  code: "FAM",
  name: "Family",
  stage: "test",
};
const LIVE: api.AdminJurisdiction = {
  ...DRAFT,
  code: "IAC",
  name: "Immigration and Asylum Chamber",
  stage: "live",
  sign_off: { service_lead: "A Lead", signed_off_at: "2026-11-12T10:00:00" },
};

function serve(
  jurisdictions: api.AdminJurisdiction[],
  keys: Record<string, string> = KEYS
) {
  request.mockReset();
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit) => {
      const method = options?.method ?? "GET";
      if (endpoint === "/admin/jurisdictions" && method === "GET") {
        return { data: jurisdictions };
      }
      if (endpoint === "/admin/jurisdictions/wording-keys") {
        return { data: { keys } };
      }
      const put = endpoint.match(/^\/admin\/jurisdictions\/(\w+)$/);
      if (put && method === "PUT") {
        const existing = jurisdictions.find((row) => row.code === put[1]);
        const body = JSON.parse(String(options?.body));
        return {
          data: { ...existing, ...body, version: `${existing?.version}+` },
        };
      }
      if (endpoint.startsWith("/admin/users?")) {
        return { data: { items: [], total: 0, page: 1, page_size: 100 } };
      }
      throw new Error(`Unexpected ${method} ${endpoint}`);
    }
  );
  return {
    puts: () =>
      request.mock.calls
        .filter(([, o]) => o?.method === "PUT")
        .map(([, o]) => JSON.parse(String(o?.body))),
  };
}

async function open(code: string) {
  const user = userEvent.setup();
  render(<JurisdictionEditPage code={code} />);
  await screen.findByRole("button", { name: "Save" });
  return user;
}

type User = ReturnType<typeof userEvent.setup>;
const save = (user: User) =>
  user.click(screen.getByRole("button", { name: "Save" }));
const refName = () =>
  screen.getByLabelText("What a case reference is called") as HTMLInputElement;
const example = () =>
  screen.getByLabelText("An example reference (optional)") as HTMLInputElement;
const guidance = () =>
  screen.getByLabelText(
    "What to do if dictation stops (optional)"
  ) as HTMLTextAreaElement;
const chooseStage = async (user: User, word: "Draft" | "Test" | "Live") => {
  await user.click(screen.getByLabelText("Who sees it"));
  await user.click(await screen.findByRole("option", { name: word }));
};

beforeEach(() => {
  persona = ME.jurisdictionSuperAdministrator;
  takeFlash("");
  document.title = "";
});
afterEach(() => {
  cleanup();
});

describe("Manage Edit: the Wording settings", () => {
  describe("the fieldset", () => {
    it("is a group whose legend is an h2 'Wording', with the spec's intro and three fields", async () => {
      serve([DRAFT]);
      await open("ET");

      expect(
        screen.getByRole("heading", { level: 2, name: "Wording" })
      ).toBeTruthy();
      const group = screen.getByRole("group", { name: "Wording" });
      expect(
        within(group).getByText(
          "Settings that are the same across the whole jurisdiction. Anything that differs by document, such as the document’s name, party roles or judge titles, is set in its templates."
        )
      ).toBeTruthy();
      expect(within(group).getAllByRole("textbox")).toHaveLength(3);
      expect(refName().maxLength).toBe(40);
      expect(example().maxLength).toBe(40);
      expect([guidance().tagName, guidance().maxLength]).toEqual([
        "TEXTAREA",
        500,
      ]);
      expect(
        within(group).getByText(
          "Used in the hearings list, search and upload, for example “Appeal number” or “Claim number”"
        )
      ).toBeTruthy();
      expect(
        within(group).getByText("Shown as a hint, for example PA/01234/2026")
      ).toBeTruthy();
      expect(
        within(group).getByText(
          /Say what the fallback is here, for example a Tascam/
        )
      ).toBeTruthy();
    });

    it("renders no party names or Welsh control, and no 'Wording and privacy', anywhere on the page", async () => {
      serve([DRAFT]);
      await open("ET");

      expect(screen.queryByLabelText(/party names/i)).toBeNull();
      expect(screen.queryByText(/Show party names in lists/)).toBeNull();
      expect(screen.queryByText(/Works in Welsh/)).toBeNull();
      expect(screen.queryByLabelText(/welsh/i)).toBeNull();
      expect(document.querySelector("[lang='cy']")).toBeNull();
      expect(screen.queryByText(/Wording and privacy/)).toBeNull();
    });

    it("no longer has the 16-field 'Screen wording' editor, only the still-required keys", async () => {
      serve([{ ...DRAFT, settings: { wording: { "home.intro": "Hello" } } }]);
      await open("ET");

      expect(screen.queryByText(/Screen wording \(blank/)).toBeNull();
      // The other keys are not fields; only those the API still requires are (below).
      expect(screen.queryByLabelText("Search box placeholder")).toBeNull();
      expect(screen.queryByLabelText("Open button")).toBeNull();
      expect(document.getElementById("wording-home.intro")).toBeNull();
    });

    it("starts from the new setting, else the value migrated from the old key, and never a default", async () => {
      serve([
        {
          ...DRAFT,
          settings: {
            wording: {
              "records.column_title": "Title",
              "alerts.speech_lost_guidance": "Use the Tascam",
            },
            case_reference: { name: "Appeal number", example: "PA/01234/2026" },
          },
          resolved_settings: {
            case_reference_name: "Appeal number",
            case_reference_example: "PA/01234/2026",
            dictation_stop_guidance: "Use the Tascam",
          },
        },
      ]);
      await open("ET");
      expect([refName().value, example().value, guidance().value]).toEqual([
        "Appeal number",
        "PA/01234/2026",
        "Use the Tascam",
      ]);
      cleanup();

      serve([
        {
          ...DRAFT,
          settings: { wording: { "records.column_title": "Claim number" } },
          resolved_settings: { case_reference_name: "Claim number" },
        },
      ]);
      await open("ET");
      expect(refName().value).toBe("Claim number");
      expect([example().value, guidance().value]).toEqual(["", ""]);
      cleanup();

      serve([DRAFT]);
      await open("ET");
      expect([refName().value, example().value, guidance().value]).toEqual([
        "",
        "",
        "",
      ]);
    });
  });

  describe("the case reference name is required when the save leaves Draft", () => {
    it("lets a Draft be saved with it blank", async () => {
      const fake = serve([DRAFT]);
      const user = await open("ET");
      await save(user);

      await waitFor(() => expect(fake.puts()).toHaveLength(1));
      expect(
        screen.queryByRole("heading", { name: /There.s a problem/ })
      ).toBeNull();
      expect(fake.puts()[0].settings.case_reference).toEqual({
        name: "",
        example: "",
      });
    });

    it("blocks moving a Draft to Test with it blank: summary, inline error, 'Error: ' title, nothing sent, focus from the link", async () => {
      const fake = serve([DRAFT]);
      const user = await open("ET");
      await chooseStage(user, "Test");
      await save(user);

      const summary = (
        await screen.findByRole("heading", { name: /There.s a problem/ })
      ).closest("[role=alert]") as HTMLElement;
      const link = within(summary).getByRole("link", {
        name: "Enter what a case reference is called",
      });
      expect(document.activeElement).toBe(summary);
      expect(document.title).toBe("Error: Edit ET – BenchNotes");
      expect(refName().getAttribute("aria-invalid")).toBe("true");
      expect(refName().getAttribute("aria-describedby")).toContain(
        `${refName().id}-error`
      );
      expect(
        within(refName().closest("[data-slot=field]") as HTMLElement).getByText(
          "Enter what a case reference is called"
        )
      ).toBeTruthy();
      expect(fake.puts()).toHaveLength(0);

      await user.click(link);
      expect(document.activeElement).toBe(refName());
    });

    it("blocks moving a Draft straight to Live with it blank, and names it with the sign-off error", async () => {
      const fake = serve([DRAFT]);
      const user = await open("ET");
      await chooseStage(user, "Live");
      await save(user);

      const summary = (
        await screen.findByRole("heading", { name: /There.s a problem/ })
      ).closest("[role=alert]") as HTMLElement;
      expect(
        within(summary)
          .getAllByRole("link")
          .map((a) => a.textContent)
      ).toEqual([SIGN_OFF_MISSING, "Enter what a case reference is called"]);
      expect(fake.puts()).toHaveLength(0);
    });

    it("clears the error as it is typed, and then the move is sent with the setting", async () => {
      const fake = serve([DRAFT]);
      const user = await open("ET");
      await chooseStage(user, "Test");
      await save(user);
      await screen.findByRole("heading", { name: /There.s a problem/ });

      await user.type(refName(), "Appeal number");
      await waitFor(() =>
        expect(refName().getAttribute("aria-invalid")).toBeNull()
      );
      await save(user);

      await waitFor(() => expect(fake.puts()).toHaveLength(1));
      expect(fake.puts()[0]).toMatchObject({
        stage: "test",
        settings: { case_reference: { name: "Appeal number" } },
      });
    });

    it("never forces a Test jurisdiction out: it can be saved blank, and its checklist still says so", async () => {
      const fake = serve([TEST]);
      const user = await open("FAM");
      const item = screen.getByRole("link", {
        name: /What a case reference is called/,
      });
      expect(item.parentElement?.textContent).toContain("(not done)");
      await save(user);

      await waitFor(() => expect(fake.puts()).toHaveLength(1));
      expect(
        screen.queryByRole("heading", { name: /There.s a problem/ })
      ).toBeNull();
    });

    it("tells the person about a blank on a Live jurisdiction in a notice that links to the field, and still saves it", async () => {
      const fake = serve([LIVE]);
      const user = await open("IAC");

      const notice = screen.getByRole("link", {
        name: "Add what a case reference is called",
      });
      expect(notice.closest("[role=status]")).not.toBeNull();
      expect(
        screen.queryByRole("heading", { name: /There.s a problem/ })
      ).toBeNull();
      await user.click(notice);
      await waitFor(() => expect(document.activeElement).toBe(refName()));

      await save(user);
      await waitFor(() => expect(fake.puts()).toHaveLength(1));
      expect(
        screen.queryByRole("heading", { name: /There.s a problem/ })
      ).toBeNull();
    });

    it("has no such notice once the name is there, nor for a Draft or Test (their checklist covers it)", async () => {
      serve([
        {
          ...LIVE,
          settings: { case_reference: { name: "Appeal number" } },
        },
      ]);
      await open("IAC");
      expect(
        screen.queryByRole("link", {
          name: "Add what a case reference is called",
        })
      ).toBeNull();
      cleanup();

      serve([DRAFT]);
      await open("ET");
      expect(
        screen.queryByRole("link", {
          name: "Add what a case reference is called",
        })
      ).toBeNull();
    });
  });

  describe("limits", () => {
    const LONG = "x".repeat(45);
    const LONG_ROW: api.AdminJurisdiction = {
      ...LIVE,
      settings: {
        wording: { "records.column_title": LONG },
        features: { hearing_recordings: false },
      },
      resolved_settings: { case_reference_name: LONG },
    };

    it("does not block an unrelated edit of a Live jurisdiction whose migrated name is too long: a notice, and the old key stays the source", async () => {
      const fake = serve([LONG_ROW]);
      const user = await open("IAC");
      expect(refName().value).toBe(LONG);
      expect(
        screen.getByRole("link", {
          name: "What a case reference is called is longer than 40 characters",
        })
      ).toBeTruthy();

      await user.click(screen.getByLabelText("Uses hearing recordings"));
      await save(user);

      await waitFor(() => expect(fake.puts()).toHaveLength(1));
      const body = fake.puts()[0];
      // Not sent as the new setting (the API would refuse it with a 422) ...
      expect(body.settings.case_reference.name).toBe("");
      // ... the old key goes back unchanged, so it is still what is read.
      expect(body.settings.wording["records.column_title"]).toBe(LONG);
      expect(body.settings.features.hearing_recordings).toBe(true);
    });

    it("blocks nothing for it on a Draft either, until the name is shortened and then saves it as the setting", async () => {
      const fake = serve([{ ...LONG_ROW, stage: "draft", sign_off: null }]);
      const user = await open("IAC");
      await save(user);
      await waitFor(() => expect(fake.puts()).toHaveLength(1));
      expect(fake.puts()[0].settings.case_reference.name).toBe("");
      await screen.findByText("IAC saved.");

      await user.clear(refName());
      await user.type(refName(), "Case number");
      // Once touched there is no notice, and the new name is what is sent.
      expect(
        screen.queryByRole("link", { name: /is longer than 40 characters/ })
      ).toBeNull();
      await save(user);
      await waitFor(() => expect(fake.puts()).toHaveLength(2));
      expect(fake.puts()[1].settings.case_reference.name).toBe("Case number");
      // The old key still goes back as stored; the API mirrors the new name into it.
      expect(fake.puts()[1].settings.wording["records.column_title"]).toBe(
        LONG
      );
    });
  });

  describe("the old keys the API still requires to leave Draft (BD-22-10)", () => {
    const REQUIRED = [
      "Introduction on the home page",
      "Under the service name on Help",
      "Type column of the documents list",
      "What a saved record is called in messages",
    ];
    const NOT_READY: api.AdminJurisdiction = {
      ...DRAFT,
      problems: [
        "Add the screen wording for: Introduction on the home page; Under the service name on Help; Type column of the documents list; What a saved record is called in messages.",
      ],
    };

    it("opens by itself while the API lists the wording as missing, with the four fields and the key in monospace", async () => {
      serve([NOT_READY]);
      await open("ET");

      const details = document.querySelector(
        "[data-slot='required-wording']"
      ) as HTMLDetailsElement;
      expect(details.open).toBe(true);
      expect(
        within(details).getByText("Still required until the screens move")
      ).toBeTruthy();
      for (const label of REQUIRED) {
        expect(screen.getByLabelText(label)).toBeTruthy();
      }
      expect(within(details).getByText("home.intro")).toBeTruthy();
      // Not the recordings name while hearing recordings are off.
      expect(
        screen.queryByLabelText("Name of Recordings in the navigation")
      ).toBeNull();
    });

    it("is closed when nothing is missing, and offers the recordings name once recordings are on", async () => {
      serve([DRAFT]);
      const user = await open("ET");
      const details = document.querySelector(
        "[data-slot='required-wording']"
      ) as HTMLDetailsElement;
      expect(details.open).toBe(false);

      await user.click(screen.getByLabelText("Uses hearing recordings"));
      expect(
        screen.getByLabelText("Name of Recordings in the navigation")
      ).toBeTruthy();
    });

    it("makes the API's blocker line a link that opens the section and focuses the first blank field", async () => {
      serve([
        {
          ...NOT_READY,
          settings: { wording: { "home.intro": "Hello" } },
        },
      ]);
      const user = await open("ET");
      const details = document.querySelector(
        "[data-slot='required-wording']"
      ) as HTMLDetailsElement;
      await user.click(
        within(details).getByText("Still required until the screens move")
      );
      expect(details.open).toBe(false);

      await user.click(
        screen.getByRole("link", { name: /Add the screen wording for/ })
      );
      await waitFor(() => expect(details.open).toBe(true));
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByLabelText("Under the service name on Help")
        )
      );
    });

    it("lets a Draft with those keys blank reach Test from the Manage page: type them with the name, and the move is sent with them", async () => {
      const fake = serve([NOT_READY]);
      const user = await open("ET");
      await user.click(refName());
      await user.paste("Case number");
      for (const label of REQUIRED) {
        await user.click(screen.getByLabelText(label));
        await user.paste(`${label} text`);
      }
      await chooseStage(user, "Test");
      await save(user);

      await waitFor(() => expect(fake.puts()).toHaveLength(1));
      const body = fake.puts()[0];
      expect(body.stage).toBe("test");
      expect(body.settings.case_reference.name).toBe("Case number");
      expect(body.settings.wording).toEqual({
        "home.intro": "Introduction on the home page text",
        "help.subtitle": "Under the service name on Help text",
        "records.column_type": "Type column of the documents list text",
        "autosave.record_name":
          "What a saved record is called in messages text",
      });
    });

    it("sends other stored keys back unchanged while those are edited, and counts the edit as unsaved work", async () => {
      const fake = serve([
        {
          ...DRAFT,
          settings: {
            wording: { "home.intro": "Hello", "records.open": "Go" },
          },
        },
      ]);
      const user = await open("ET");
      const discard = screen.getByRole("button", { name: "Discard changes" });
      expect((discard as HTMLButtonElement).disabled).toBe(true);
      await user.click(
        screen.getByText("Still required until the screens move")
      );
      await user.type(
        screen.getByLabelText("Introduction on the home page"),
        "!"
      );
      expect((discard as HTMLButtonElement).disabled).toBe(false);
      await save(user);

      await waitFor(() => expect(fake.puts()).toHaveLength(1));
      expect(fake.puts()[0].settings.wording).toEqual({
        "home.intro": "Hello!",
        "records.open": "Go",
      });
    });

    it("offers nothing for an API whose key list is empty", async () => {
      serve([NOT_READY], {});
      await open("ET");
      expect(
        document.querySelector("[data-slot='required-wording']")
      ).toBeNull();
      // The API's line is still shown, as plain text.
      expect(
        screen.getByText(/Add the screen wording for/).closest("a")
      ).toBeNull();
    });
  });

  describe("what a save sends (parity: the old wording keys stay)", () => {
    const STORED = {
      "records.column_title": "Title",
      "alerts.speech_lost_guidance": "Old guidance",
      "help.subtitle": "Subtitle ET",
      "nav.recordings": "ET Hearing",
    };

    it("sends every stored old key back unchanged beside the new settings", async () => {
      const fake = serve([
        {
          ...DRAFT,
          settings: {
            wording: STORED,
            features: { hearing_recordings: true },
          },
          resolved_settings: { case_reference_name: "Title" },
        },
      ]);
      const user = await open("ET");
      await user.clear(refName());
      await user.type(refName(), "Appeal number");
      await user.type(example(), "PA/01234/2026");
      await user.clear(guidance());
      await user.type(guidance(), "Ask the clerk");
      await save(user);

      await waitFor(() => expect(fake.puts()).toHaveLength(1));
      expect(fake.puts()[0].settings).toEqual({
        wording: STORED,
        case_reference: { name: "Appeal number", example: "PA/01234/2026" },
        dictation_stop_guidance: "Ask the clerk",
        features: { hearing_recordings: true },
      });
    });

    it("sends the old keys back unchanged when only something else was edited", async () => {
      const fake = serve([
        {
          ...DRAFT,
          settings: { wording: STORED },
          resolved_settings: {
            case_reference_name: "Title",
            dictation_stop_guidance: "Old guidance",
          },
        },
      ]);
      const user = await open("ET");
      await user.type(screen.getByLabelText("Name"), " Service");
      await save(user);

      await waitFor(() => expect(fake.puts()).toHaveLength(1));
      const { settings } = fake.puts()[0];
      expect(settings.wording).toEqual(STORED);
      expect(settings.case_reference.name).toBe("Title");
      expect(settings.dictation_stop_guidance).toBe("Old guidance");
    });

    it("leaves out the old key of a setting the person cleared, or the API would keep the old value", async () => {
      const fake = serve([
        {
          ...DRAFT,
          settings: { wording: STORED },
          resolved_settings: { dictation_stop_guidance: "Old guidance" },
        },
      ]);
      const user = await open("ET");
      await user.clear(guidance());
      await save(user);

      await waitFor(() => expect(fake.puts()).toHaveLength(1));
      const { settings } = fake.puts()[0];
      expect(settings.dictation_stop_guidance).toBe("");
      expect(settings.wording).toEqual({
        "records.column_title": "Title",
        "help.subtitle": "Subtitle ET",
        "nav.recordings": "ET Hearing",
      });
    });

    it("sends no party names or Welsh setting", async () => {
      const fake = serve([DRAFT]);
      const user = await open("ET");
      await save(user);
      await waitFor(() => expect(fake.puts()).toHaveLength(1));
      expect(JSON.stringify(fake.puts()[0])).not.toMatch(
        /party|welsh|show_party_names|_cy/i
      );
    });

    it("for an API from before the settings, edits the old keys and shows no example", async () => {
      const { resolved_settings: _gone, ...before } = DRAFT;
      const fake = serve([
        {
          ...before,
          settings: { wording: { ...STORED } },
        },
      ]);
      const user = await open("ET");
      expect(screen.queryByLabelText(/An example reference/)).toBeNull();
      expect(refName().value).toBe("Title");
      await user.clear(refName());
      await user.type(refName(), "Appeal number");
      await save(user);

      await waitFor(() => expect(fake.puts()).toHaveLength(1));
      const { settings } = fake.puts()[0];
      expect(settings).not.toHaveProperty("case_reference");
      expect(settings).not.toHaveProperty("dictation_stop_guidance");
      expect(settings.wording).toEqual({
        ...STORED,
        "records.column_title": "Appeal number",
      });
    });
  });

  describe("What happened to “Screen wording”?", () => {
    const panel = () =>
      document.querySelector("[data-slot=wording-map]") as HTMLDetailsElement;

    it("is a collapsed card with the spec's summary, after the form's fields", async () => {
      serve([DRAFT]);
      await open("ET");

      expect(panel().tagName).toBe("DETAILS");
      expect(panel().open).toBe(false);
      expect(
        within(panel().querySelector("summary") as HTMLElement).getByText(
          /What happened to “Screen wording”\?/
        )
      ).toBeTruthy();
      expect(panel().textContent).toContain(
        "· today’s 16 fields, and where each went"
      );
      const group = screen.getByRole("group", { name: "Wording" });
      expect(
        group.compareDocumentPosition(panel()) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    });

    it("lists the API's 16 keys, each with its description, the key in monospace, and the value stored today", async () => {
      serve([
        {
          ...DRAFT,
          settings: {
            wording: {
              "nav.recordings": "ET Hearing",
              "help.subtitle": "Subtitle ET",
              "records.open": "   ",
            },
          },
        },
      ]);
      await open("ET");

      const table = within(panel()).getByRole("table", {
        name: "Today’s screen wording and its replacement",
      });
      expect(
        within(table)
          .getAllByRole("columnheader")
          .map((th) => th.textContent)
      ).toEqual(["Today’s field", "ET’s value today", "Now"]);
      const rows = within(table).getAllByRole("row").slice(1);
      expect(rows).toHaveLength(16);
      expect(
        rows.map((row) =>
          within(row).getByRole("rowheader").getAttribute("scope")
        )
      ).toEqual(Array(16).fill("row"));
      const rowOf = (key: string) =>
        rows.find((row) => within(row).queryByText(key)) as HTMLElement;
      const nav = rowOf("nav.recordings");
      expect(
        within(nav).getByText("Name of Recordings in the navigation")
      ).toBeTruthy();
      expect(within(nav).getByText("nav.recordings").className).toMatch(
        /font-mono/
      );
      expect(within(nav).getAllByRole("cell")[0].textContent).toBe(
        "ET Hearing"
      );
      // Nothing stored, or only spaces: a dash, said as "Not set".
      expect(
        within(rowOf("home.intro")).getAllByRole("cell")[0].textContent
      ).toBe("—Not set");
      expect(
        within(rowOf("records.open")).getAllByRole("cell")[0].textContent
      ).toBe("—Not set");
      expect(
        within(rowOf("help.subtitle")).getAllByRole("cell")[0].textContent
      ).toBe("Subtitle ET");
    });

    it("says in words what became of each key, from the prototype's map", async () => {
      serve([DRAFT]);
      await open("ET");
      const table = within(panel()).getByRole("table");
      const rowOf = (key: string) =>
        within(table)
          .getAllByRole("row")
          .find((row) => within(row).queryByText(key)) as HTMLElement;

      for (const [key, [fate, line]] of Object.entries(WORDING_MAP)) {
        const row = rowOf(key);
        const now = within(row).getAllByRole("cell")[1];
        expect(within(now).getByText(fate)).toBeTruthy();
        if (line) expect(within(now).getByText(line)).toBeTruthy();
      }
      expect(within(rowOf("nav.recordings")).getByText("Removed")).toBeTruthy();
      expect(
        within(rowOf("records.column_title")).getByText("Case reference")
      ).toBeTruthy();
      expect(
        within(rowOf("alerts.speech_lost_guidance")).getByText(
          "What to do if dictation stops"
        )
      ).toBeTruthy();
      expect(
        within(rowOf("records.search_placeholder")).getByText("Generated")
      ).toBeTruthy();
    });

    it("carries the note that the changes are still coming, and none of the developer note", async () => {
      serve([DRAFT]);
      await open("ET");
      expect(
        within(panel()).getByText(
          "These changes take effect as each screen moves to the new settings."
        )
      ).toBeTruthy();
      expect(panel().textContent).not.toMatch(
        /REQUIRED_WORDING_KEYS|For developers|requires 6/
      );
    });

    it("shows the rows of the API's key list and a dash for a key the map does not know, and nothing for an empty list", async () => {
      serve([DRAFT], {
        "home.intro": "Introduction",
        "brand.new_key": "A key this release does not know",
      });
      await open("ET");
      const rows = within(panel()).getAllByRole("row").slice(1);
      expect(rows).toHaveLength(2);
      expect(within(rows[1]).getAllByRole("cell")[1].textContent).toBe(
        "—Not listed"
      );
      cleanup();

      serve([DRAFT], {});
      await open("ET");
      expect(panel()).toBeNull();
    });

    it("shows what the jurisdiction has stored, not what is being typed, and survives a Live jurisdiction", async () => {
      serve([
        {
          ...LIVE,
          settings: { wording: { "records.column_title": "Appeal number" } },
          resolved_settings: { case_reference_name: "Appeal number" },
        },
      ]);
      const user = await open("IAC");
      await user.clear(refName());
      await user.type(refName(), "Something else");
      const row = within(panel())
        .getAllByRole("row")
        .find((r) =>
          within(r).queryByText("records.column_title")
        ) as HTMLElement;
      expect(within(row).getAllByRole("cell")[0].textContent).toBe(
        "Appeal number"
      );
      expect(within(panel()).getByText("IAC’s value today")).toBeTruthy();
    });
  });
});
