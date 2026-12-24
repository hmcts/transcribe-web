import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AdminLayout from "@/app/admin/layout";
import DecisionsLayout from "@/app/decisions/layout";
import RecordLayout from "@/app/record/layout";
import RecordingLayout from "@/app/recording/layout";
import UploadLayout from "@/app/upload/layout";
import { isPathAllowed, landingAfterSwitch, ruleFor } from "@/lib/access/routes";
import type { MeResponse } from "@/lib/access/types";
import { accessValueFor } from "@/lib/access/permissions";
import { ROUTES } from "@/lib/routes";
import { ME } from "../access-helpers";

// DIAAT-384: a page at its address shows "not available in your role" unless
// the active context holds the permission its area needs.

let mockPersona: MeResponse = ME.judge;
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => mockPersona)
);
vi.mock("@/providers/jurisdiction", async () =>
  (await import("../jurisdiction-helpers")).mockJurisdictionModule("IAC")
);
// The /decisions layout holds the redirect to Hearings (flag off here).
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

afterEach(() => {
  mockPersona = ME.judge;
});

type Layout = (props: { children: React.ReactNode }) => React.ReactNode;

const AREAS: [string, Layout, string][] = [
  ["/decisions", DecisionsLayout as Layout, "dictation"],
  ["/record", RecordLayout as Layout, "dictation"],
  ["/upload", UploadLayout as Layout, "dictation"],
  ["/recording", RecordingLayout as Layout, "recordings"],
  ["/admin", AdminLayout as Layout, "admin"],
];

// Which areas each persona may open, as the permissions the API gave them say.
const OPENS: [string, MeResponse, string[]][] = [
  ["a judge", ME.judge, ["/decisions", "/record", "/upload", "/recording"]],
  ["a legal text manager", ME.legalTextManager, ["/admin"]],
  ["a jurisdiction administrator", ME.jurisdictionAdministrator, ["/admin"]],
  [
    "a jurisdiction super administrator",
    ME.jurisdictionSuperAdministrator,
    ["/admin"],
  ],
  ["a system administrator with no jurisdiction", ME.sysadminOnly, ["/admin"]],
];

describe("areas of the app by permission", () => {
  describe.each(OPENS)("for %s", (_name, persona, opens) => {
    it.each(AREAS)("%s", (path, Layout) => {
      mockPersona = persona;
      render(Layout({ children: <p>Area content</p> }));

      if (opens.includes(path)) {
        expect(screen.getByText("Area content")).toBeTruthy();
        expect(screen.queryByText(/not available in your role/)).toBeNull();
      } else {
        expect(screen.queryByText("Area content")).toBeNull();
        expect(
          screen.getByRole("heading", { name: /not available in your role/ })
        ).toBeTruthy();
      }
    });
  });

  it("says which role the user is working as, and offers the home page", () => {
    mockPersona = ME.legalTextManager;
    render(RecordLayout({ children: <p>Area content</p> }));

    expect(screen.getByText(/Immigration and Asylum Chamber as legal text manager/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to the home page" }).getAttribute("href")).toBe("/");
  });

  it("agrees with isPathAllowed, which the switch uses", () => {
    for (const [, persona, opens] of OPENS) {
      const { can } = accessValueFor(persona);
      for (const [path] of AREAS) {
        expect(isPathAllowed(path, can)).toBe(opens.includes(path));
      }
    }
    // Open to anyone who can see the app.
    expect(isPathAllowed("/", accessValueFor(ME.judge).can)).toBe(true);
    expect(isPathAllowed("/help", accessValueFor(ME.legalTextManager).can)).toBe(true);
  });
});

describe("where a tab lands after a switch", () => {
  const judge = accessValueFor(ME.judge).can;
  const administrator = accessValueFor(ME.jurisdictionAdministrator).can;

  it("stays on a list-level page the new context may use", () => {
    expect(landingAfterSwitch("/admin", administrator)).toBe("/admin");
    expect(landingAfterSwitch("/recording", judge)).toBe("/recording");
    expect(landingAfterSwitch("/decisions", judge)).toBe("/decisions");
  });

  it("keeps the page's query with a page that stays (an email's approval link), and with nothing else", () => {
    expect(landingAfterSwitch("/admin", administrator, "?tab=approvals&request=r1")).toBe(
      "/admin?tab=approvals&request=r1"
    );
    expect(landingAfterSwitch("/admin", judge, "?tab=approvals")).toBe("/");
    expect(landingAfterSwitch("/recording/jobs/abc", judge, "?x=1")).toBe("/");
  });

  it("leaves a page the new context may not use, for the home page", () => {
    expect(landingAfterSwitch("/record", administrator)).toBe("/");
    expect(landingAfterSwitch("/admin", judge)).toBe("/");
  });

  it("never carries a page about one item to the new context", () => {
    expect(landingAfterSwitch("/recording/jobs/abc", judge)).toBe("/");
    expect(landingAfterSwitch("/", judge)).toBe("/");
  });
});

// DIAAT-563, templates-13: the Templates pages under /admin/templates.
describe("where a tab lands after a switch from the Templates pages", () => {
  const judge = accessValueFor(ME.judge).can;
  const administrator = accessValueFor(ME.jurisdictionAdministrator).can;
  const legal = accessValueFor(ME.legalTextManager).can;

  it("keeps the list, with its query, as the live Templates tab stays", () => {
    expect(landingAfterSwitch("/admin/templates", administrator)).toBe(
      "/admin/templates"
    );
    expect(landingAfterSwitch("/admin/templates", administrator, "?x=1")).toBe(
      "/admin/templates?x=1"
    );
  });

  it("sends a page about one template, and the upload page, to the list", () => {
    for (const path of [
      "/admin/templates/t1",
      "/admin/templates/t1/fields",
      "/admin/templates/t1/preview",
      "/admin/templates/t1/publish",
      "/admin/templates/new",
    ]) {
      expect(landingAfterSwitch(path, administrator)).toBe("/admin/templates");
      expect(landingAfterSwitch(path, administrator, "?x=1")).toBe(
        "/admin/templates"
      );
    }
  });

  it("goes to /admin when the new context may use Admin but not Templates, and home when not Admin", () => {
    expect(landingAfterSwitch("/admin/templates", legal)).toBe("/admin");
    expect(landingAfterSwitch("/admin/templates/t1/fields", legal)).toBe(
      "/admin"
    );
    expect(landingAfterSwitch("/admin/templates", judge)).toBe("/");
    expect(landingAfterSwitch("/admin/templates/t1/fields", judge)).toBe("/");
  });

  it("is not confused by a path that only starts with the same letters", () => {
    expect(landingAfterSwitch("/admin/templatesx", administrator)).toBe("/");
  });

  it("is guarded by Admin's rule, and the page asks for templates.manage itself", () => {
    expect(ruleFor("/admin/templates/t1/fields")?.prefix).toBe("/admin");
    expect(isPathAllowed("/admin/templates", administrator)).toBe(true);
    expect(isPathAllowed("/admin/templates", judge)).toBe(false);
  });
});

describe("Your access at /account (content-8)", () => {
  it.each([
    ["a judge", ME.judge],
    ["a legal text manager", ME.legalTextManager],
    ["a jurisdiction administrator", ME.jurisdictionAdministrator],
    ["a system administrator with no jurisdiction", ME.sysadminOnly],
  ])("is not guarded: %s may open it", (_name, persona) => {
    const { can } = accessValueFor(persona);
    expect(ruleFor("/account")).toBeUndefined();
    expect(isPathAllowed("/account", can)).toBe(true);
  });

  it("has no rule at /request-access either: it only redirects, and its layout is gone", () => {
    expect(ruleFor("/request-access")).toBeUndefined();
  });

  it("does not stay on the page after a switch: the roles table is about to change (BD-content-8-3)", () => {
    const { can } = accessValueFor(ME.judge);
    expect(landingAfterSwitch("/account", can)).toBe("/");
    expect(landingAfterSwitch("/request-access", can)).toBe("/");
  });
});

describe("Today (DIAAT-552a)", () => {
  it("is open to someone who dictates or owns recordings, and to nobody else", () => {
    expect(isPathAllowed("/today", accessValueFor(ME.judge).can)).toBe(true);
    expect(isPathAllowed("/today", accessValueFor(ME.jurisdictionAdministrator).can)).toBe(false);
    expect(isPathAllowed("/today", accessValueFor(ME.legalTextManager).can)).toBe(false);
  });

  it("stays after a switch to another context that may use it", () => {
    expect(landingAfterSwitch("/today", accessValueFor(ME.judge).can)).toBe("/today");
    expect(landingAfterSwitch("/today", accessValueFor(ME.legalTextManager).can)).toBe("/");
  });
});

// DIAAT-553: the Hearings rows (shell-4-route-map).
describe("the Hearings routes", () => {
  const judge = accessValueFor(ME.judge).can;
  const administrator = accessValueFor(ME.jurisdictionAdministrator).can;

  it("opens the list and the workspace to a judge, not to an administrator", () => {
    for (const path of [
      "/hearings",
      "/hearings/new",
      "/hearings/add-recording",
      "/hearing/h1/transcript",
      "/hearing/current/notes",
    ]) {
      expect(isPathAllowed(path, judge)).toBe(true);
      expect(isPathAllowed(path, administrator)).toBe(false);
    }
  });

  it("opens them to anyone who can dictate or own recordings, either alone", () => {
    expect(isPathAllowed("/hearings", (p) => p === "dictation.use")).toBe(true);
    expect(isPathAllowed("/hearings", (p) => p === "recording.own")).toBe(true);
    expect(isPathAllowed("/hearing/h1/details", (p) => p === "dictation.use")).toBe(true);
    expect(isPathAllowed("/hearing/h1/details", (p) => p === "recording.own")).toBe(true);
    expect(isPathAllowed("/hearings", () => false)).toBe(false);
  });

  it("does not let /hearing and /hearings stand in for each other", () => {
    expect(ruleFor("/hearings/new")?.prefix).toBe("/hearings");
    expect(ruleFor("/hearing/h1/transcript")?.prefix).toBe("/hearing");
  });

  it("stays on the Hearings list after a switch, with its query, and on nothing below it", () => {
    expect(landingAfterSwitch("/hearings", judge)).toBe("/hearings");
    expect(landingAfterSwitch("/hearings", judge, "?type=dictation")).toBe(
      "/hearings?type=dictation"
    );
    expect(landingAfterSwitch("/hearings", administrator)).toBe("/");
    expect(landingAfterSwitch("/hearings/new", judge)).toBe("/");
    expect(landingAfterSwitch("/hearings/add-recording", judge)).toBe("/");
  });

  it("never carries a page about one hearing over a switch ", () => {
    expect(landingAfterSwitch("/hearing/h1/transcript", judge)).toBe("/");
    expect(landingAfterSwitch("/hearing/current/notes", judge, "?x=1")).toBe("/");
  });

  // The welcome page at "/" is open. Today is at ROUTES.today ("/today"), which the
  // /today row (hearings-8-today-skeleton, DIAAT-552a) gates; it is tested in the block above.
  it("has no rule for the welcome page, and one for Today", () => {
    expect(ruleFor(ROUTES.home)).toBeUndefined();
    expect(ruleFor(ROUTES.today)).toBeDefined();
  });
});

// Every route in ROUTES that needs a permission has a row in ROUTE_PERMISSIONS.
// A route whose owner has not merged is skipped, naming the owner.
describe("every ROUTES entry that needs a permission has a row", () => {
  const needs: [string, string, string | undefined][] = [
    ["today", ROUTES.today, undefined],
    ["hearings", ROUTES.hearings, undefined],
    ["newHearing", ROUTES.newHearing, undefined],
    ["addRecording", ROUTES.addRecording, undefined],
    ["workspace", ROUTES.workspace("h1"), undefined],
    ["workspaceCurrent", ROUTES.workspaceCurrent(), undefined],
    ["yourDetails", ROUTES.yourDetails, undefined],
    ["admin", ROUTES.admin, undefined],
    ["decisions", ROUTES.decisions, undefined],
    ["recordings", ROUTES.recordings, undefined],
    ["dictate", ROUTES.dictate.split("?")[0], undefined],
    // manageother-3 adds the /manage row.
    ["manage", ROUTES.manage, "manageother-3 (the /manage row) has not merged"],
  ];

  const waiting = needs.filter(([, path, owner]) => owner && !ruleFor(path));
  const ready = needs.filter((entry) => !waiting.includes(entry));

  it.each(ready)("%s (%s)", (name, path) => {
    expect(ruleFor(path), `no ROUTE_PERMISSIONS row for ROUTES.${name}`).toBeDefined();
  });

  // Skipped until the owner merges; the title says who.
  it.skip.each(waiting)("%s (%s), waiting on: %s", () => undefined);

  it("leaves the open pages without a row", () => {
    for (const path of [
      ROUTES.home,
      ROUTES.yourAccess,
      ROUTES.help,
      ROUTES.cookies,
      ROUTES.privacy,
      ROUTES.accessibility,
      ROUTES.signedOut,
    ]) {
      expect(ruleFor(path)).toBeUndefined();
    }
  });
});

// DIAAT-565a (shell-18-states-core): under `redesign_shell` the refusal is the new state, with
// the words, the home page for the role and Ask for access. The tests above keep the old words.
describe("the refusal with redesign_shell on", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is 'This isn’t available in your role', with the home page and Ask for access", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    mockPersona = ME.legalTextManager;
    render(RecordLayout({ children: <p>Area content</p> }));

    expect(screen.queryByText("Area content")).toBeNull();
    expect(
      screen.getByRole("heading", { level: 1, name: "This isn’t available in your role" })
    ).toBeTruthy();
    expect(screen.queryByText(/not available in your role/)).toBeNull();
    expect(
      screen.getByText(/Immigration and Asylum Chamber as legal text manager/)
    ).toBeTruthy();
    // The redesign includes Manage, so an administrator's home is /manage.
    expect(screen.getByRole("link", { name: "Go to your home page" }).getAttribute("href")).toBe("/manage");
    expect(screen.getByRole("link", { name: "Ask for access" }).getAttribute("href")).toBe("/account");
    expect(document.title).toBe("Not available – BenchNotes");
  });

  it("still lets in a role that may use the area", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    mockPersona = ME.judge;
    render(RecordLayout({ children: <p>Area content</p> }));
    expect(screen.getByText("Area content")).toBeTruthy();
  });
});
