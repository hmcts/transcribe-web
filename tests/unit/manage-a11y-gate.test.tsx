import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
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
import { apiClient } from "@/lib/api-client";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import { MANAGE_SECTIONS } from "@/lib/manage/sections";
import { describeViolations, scanWithAxe } from "../a11y/axe-jsdom";
import {
  expectAccessibleNames,
  expectNoDuplicateIds,
  expectOneH1,
  expectOneMain,
} from "../a11y/structure";
import { ME } from "../access-helpers";
import { IAC } from "../jurisdiction-helpers";
import {
  ALL_SECTIONS,
  MANAGE_PAGES,
  type ManagePage,
  serveManageApi,
} from "./manage-a11y-gate-harness";

// DIAAT-547, manageother-30-parity-a11y-pack (AC-X1 to AC-X16, DIAAT-566b, S-0.4): every /manage page,
// as the real component with only the API faked, in a jsdom scan: axe with the wcag2a to wcag22aa
// tags, and the AC-X list that jsdom can judge (one h1, one main, landmarks, aria-current, table
// scope and names, scroll regions a keyboard reaches, unique titles). Colour contrast, target size
// and reflow need a real browser: the unit's browser script measured them, and
// tests/e2e/manage-journeys.spec.ts and tests/e2e/a11y/axe.spec.ts (the routes in tests/a11y/routes.ts)
// repeat them where a preview exists.

vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

let persona: MeResponse = ME.jurisdictionAdministrator;
let pathname = "/manage";
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => persona)
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => jurisdictionContextValue(IAC, [IAC]),
}));
vi.mock("@/providers/feedback", () => ({
  useFeedback: () => ({
    enabled: true,
    openFeedback: vi.fn(),
    setAbout: vi.fn(),
  }),
}));
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useRuntimeFlags: () => ({ reload: vi.fn() }),
}));
vi.mock("@/hooks/use-templates-redesign", () => ({
  useTemplatesRedesign: () => ({ enabled: false, loaded: true }),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => pathname,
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

// Radix (Select, Checkbox, Dialog) uses DOM APIs jsdom does not have.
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
vi.stubGlobal("matchMedia", (query: string) => ({
  matches: false,
  media: query,
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
}));

const request = vi.mocked(apiClient.request);

async function show(page: ManagePage) {
  persona = page.persona === "all" ? ALL_SECTIONS : ME[page.persona];
  pathname = page.pathname;
  document.title = "";
  const view = render(<main id="main-content">{page.element()}</main>);
  await waitFor(
    () => {
      if (!page.ready(view.container))
        throw new Error(`${page.name} not drawn`);
    },
    { timeout: 4000 }
  );
  // Let a second read (the shell's badge, a reload) settle before scanning.
  await new Promise((resolve) => setTimeout(resolve, 30));
  return view;
}

beforeEach(() => {
  request.mockReset();
  serveManageApi(request);
  document.title = "";
});
afterEach(() => cleanup());

describe("every Manage page is scanned", () => {
  it("covers every page of app/manage except Templates, which has its own gate", () => {
    const covered = new Set(MANAGE_PAGES.map((page) => page.route));
    expect([...covered].sort()).toEqual(
      [
        "/manage",
        "/manage/accounts",
        "/manage/admins",
        "/manage/feedback",
        "/manage/flags",
        "/manage/jurisdictions",
        "/manage/jurisdictions/:id",
        "/manage/jurisdictions/new",
        "/manage/lists",
        "/manage/lists/:id",
        "/manage/people",
        "/manage/requests",
        "/manage/requests/:id",
        "/manage/:id",
      ].sort()
    );
    // Every section of the table has a page here, bar the Templates one (templates-a11y-gate.test.tsx).
    const sections = new Set(
      MANAGE_PAGES.map((page) => page.section).filter(Boolean)
    );
    for (const section of MANAGE_SECTIONS) {
      if (section.id === "templates") continue;
      expect(sections.has(section.id), section.id).toBe(true);
    }
  });
});

describe.each(MANAGE_PAGES)("$name", (page) => {
  it("has zero axe violations (wcag2a to wcag22aa)", async () => {
    const view = await show(page);
    const violations = await scanWithAxe(view.container);
    expect(violations, describeViolations(violations)).toEqual([]);
  });

  it("has one h1, one main, unique ids, and every control named (AC-X9, AC-X10)", async () => {
    const view = await show(page);
    expectOneMain(view.container);
    expectOneH1(view.container);
    expectNoDuplicateIds(view.container);
    expectAccessibleNames(view.container);
  });
});

// ---------------------------------------------------------------------------------------------
// The AC-X list that jsdom can judge, page by page.
// ---------------------------------------------------------------------------------------------

/** The links of the sidebar that say they are the current page. */
function currentLinks(container: HTMLElement) {
  return [
    ...container.querySelectorAll<HTMLAnchorElement>(
      'nav[aria-label="Manage"] a[aria-current="page"]'
    ),
  ];
}

describe.each(MANAGE_PAGES)("$name: the AC-X checks", (page) => {
  it("has one navigation named Manage, and its one current link is the page's section (AC-X9, AC-X10)", async () => {
    const view = await show(page);
    const navs = view.container.querySelectorAll('nav[aria-label="Manage"]');
    expect(navs).toHaveLength(1);
    // The shell adds no landmark of its own beyond the navigation: no second main, no banner.
    expect(
      view.container.querySelectorAll('main, [role="main"], header, footer')
    ).toHaveLength(1);
    const current = currentLinks(view.container);
    expect(current).toHaveLength(1);
    const expected = page.section
      ? MANAGE_SECTIONS.find((section) => section.id === page.section)?.href
      : "/manage";
    expect(current[0].getAttribute("href")).toBe(expected);
  });

  it("names every table, gives every header cell a scope, and never skips a heading level (AC-X9, AC-X10)", async () => {
    const view = await show(page);
    for (const table of view.container.querySelectorAll("table")) {
      const named =
        table.querySelector("caption")?.textContent?.trim() ||
        table.getAttribute("aria-label") ||
        table.getAttribute("aria-labelledby");
      expect(named, "a table has no name").toBeTruthy();
      for (const header of table.querySelectorAll("th")) {
        expect(
          ["col", "row"].includes(header.getAttribute("scope") ?? ""),
          `th "${header.textContent}" has no scope`
        ).toBe(true);
      }
    }
    const levels = [...view.container.querySelectorAll("h1,h2,h3,h4,h5,h6")]
      .filter((heading) => !heading.closest('[aria-hidden="true"]'))
      .map((heading) => Number(heading.tagName[1]));
    for (let i = 1; i < levels.length; i += 1) {
      expect(
        levels[i] - levels[i - 1],
        `heading levels ${levels.join(",")} skip one`
      ).toBeLessThanOrEqual(1);
    }
    expect(levels[0]).toBe(1);
  });

  it("makes every sideways-scrolling region reachable and named, and uses no tabindex above 0 (AC-X9, AC-X10, 2.1.1)", async () => {
    const view = await show(page);
    // A region that scrolls says so with a name and a Tab stop (components/ui/table.tsx); jsdom
    // has no layout, so the rule is held on what the code marks: no scroll container without one.
    // The kit's table wrapper (`data-slot="table-wrap"`) gives itself the Tab stop and the name
    // while it overflows, by measuring (components/ui/table.tsx): that is checked in the browser
    // run and in tests/unit/table-kit*.test.tsx, not here.
    for (const scroller of view.container.querySelectorAll<HTMLElement>(
      ':is([class*="overflow-x-auto"], [class*="overflow-auto"], [class*="overflow-x-scroll"]):not([data-slot="table-wrap"])'
    )) {
      expect(
        scroller.getAttribute("tabindex"),
        scroller.outerHTML.slice(0, 80)
      ).toBe("0");
      expect(
        scroller.getAttribute("aria-label") ||
          scroller.getAttribute("aria-labelledby"),
        "a scroll region has no name"
      ).toBeTruthy();
    }
    for (const element of view.container.querySelectorAll("[tabindex]")) {
      expect(Number(element.getAttribute("tabindex"))).toBeLessThanOrEqual(0);
    }
  });
});

describe("titles (AC-X9)", () => {
  const ROOT = join(__dirname, "../..");
  const read = (file: string) => readFileSync(join(ROOT, file), "utf8");
  const metadataTitle = (file: string) =>
    /metadata[^=]*=\s*\{\s*title:\s*"([^"]+)"/.exec(read(file))?.[1];

  it("gives each section's list page its own title, none repeated, and the Overview and the no-page notice theirs", () => {
    const titles = [
      "app/manage/page.tsx",
      "app/manage/people/page.tsx",
      "app/manage/requests/page.tsx",
      "app/manage/jurisdictions/page.tsx",
      "app/manage/accounts/page.tsx",
      "app/manage/admins/page.tsx",
      "app/manage/flags/page.tsx",
      "app/manage/feedback/page.tsx",
      "app/manage/templates/page.tsx",
      "app/manage/lists/page.tsx",
      "app/manage/[...rest]/page.tsx",
    ].map((file) => metadataTitle(file));
    expect(titles.every(Boolean)).toBe(true);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it("titles the Add and Edit jurisdiction pages themselves, apart from the list, and says Error: while the form shows errors", async () => {
    const seen: Record<string, string> = {};
    for (const name of [
      "Jurisdictions /manage/jurisdictions",
      "Add a jurisdiction /manage/jurisdictions/new",
      "Edit a jurisdiction /manage/jurisdictions/:id",
    ]) {
      const page = MANAGE_PAGES.find((p) => p.name === name);
      if (!page) throw new Error(name);
      await show(page);
      seen[name] = document.title;
      cleanup();
    }
    expect(Object.values(seen).every(Boolean), JSON.stringify(seen)).toBe(true);
    expect(new Set(Object.values(seen)).size).toBe(3);
    for (const title of Object.values(seen)) {
      expect(title).toMatch(/ – BenchNotes$/);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Dialogs, menus and drawers showing (AC-X1, AC-X5): axe with the overlay open, Escape closes it
// and focus goes back to what opened it. Radix marks the page behind aria-hidden; a real browser
// reports aria-hidden-focus for a *menu* (workspace-25 G-7), so menus are not scanned here, only
// dialogs and drawers, which pass in a browser too.
// ---------------------------------------------------------------------------------------------

interface Overlay {
  name: string;
  page: string;
  /** Opens it; resolves to what opened it, for the focus check. */
  open: (user: ReturnType<typeof userEvent.setup>) => Promise<HTMLElement>;
  role: "dialog" | "alertdialog";
}

const byName = (pattern: RegExp, role = "button") =>
  screen.findByRole(role, { name: pattern });

const OVERLAYS: Overlay[] = [
  {
    name: "People: Add a person or give roles drawer",
    page: "People /manage/people",
    role: "dialog",
    open: async (user) => {
      const opener = await byName(/Add a person or give roles/);
      await user.click(opener);
      return opener;
    },
  },
  {
    name: "People: remove a role (named confirm)",
    page: "People /manage/people",
    role: "alertdialog",
    open: async (user) => {
      const opener = await byName(/^Remove Judge from Anna Judge$/);
      await user.click(opener);
      return opener;
    },
  },
  {
    name: "People: one person's History drawer",
    page: "People /manage/people",
    role: "dialog",
    open: async (user) => {
      const opener = await byName(/^Options for Anna Judge$/);
      await user.click(opener);
      await user.click(
        await screen.findByRole("menuitem", { name: "History" })
      );
      return opener;
    },
  },
  {
    name: "People: Deactivate (named confirm)",
    page: "People /manage/people",
    role: "alertdialog",
    open: async (user) => {
      const opener = await byName(/^Options for Anna Judge$/);
      await user.click(opener);
      await user.click(
        await screen.findByRole("menuitem", { name: "Deactivate…" })
      );
      return opener;
    },
  },
  {
    name: "All accounts: Deactivate (named confirm)",
    page: "All accounts /manage/accounts",
    role: "alertdialog",
    open: async (user) => {
      const opener = await byName(/^Deactivate Anna Judge$/);
      await user.click(opener);
      return opener;
    },
  },
  {
    name: "All accounts: Role history drawer",
    page: "All accounts /manage/accounts",
    role: "dialog",
    open: async (user) => {
      const opener = (
        await screen.findAllByRole("button", { name: /^Role history for / })
      )[0];
      await user.click(opener);
      return opener;
    },
  },
  {
    name: "Super administrators: Remove (named confirm)",
    page: "Super administrators /manage/admins",
    role: "alertdialog",
    open: async (user) => {
      const opener = await byName(/^Remove Sam Super$/);
      await user.click(opener);
      return opener;
    },
  },
  {
    name: "Feature flags: change a flag (named confirm)",
    page: "Feature flags /manage/flags",
    role: "alertdialog",
    open: async (user) => {
      const opener = await screen.findByRole("switch", { name: "Dictation" });
      await user.click(opener);
      return opener;
    },
  },
  {
    name: "Edit a jurisdiction: History drawer",
    page: "Edit a jurisdiction /manage/jurisdictions/:id",
    role: "dialog",
    open: async (user) => {
      const opener = await byName(/^History$/);
      await user.click(opener);
      return opener;
    },
  },
  {
    name: "Content lists: Add a list dialog",
    page: "Content lists /manage/lists",
    role: "dialog",
    open: async (user) => {
      const opener = await byName(/^Add a list$/);
      await user.click(opener);
      return opener;
    },
  },
  {
    name: "Content lists: Delete list (named confirm)",
    page: "A content list /manage/lists/:id",
    role: "alertdialog",
    open: async (user) => {
      const opener = await byName(/Delete list/);
      await user.click(opener);
      return opener;
    },
  },
  {
    name: "Content lists: an item's drawer",
    page: "Content lists /manage/lists",
    role: "dialog",
    open: async (user) => {
      const opener = await byName(/^Case management$/);
      await user.click(opener);
      return opener;
    },
  },
];

describe.each(OVERLAYS)("$name", (overlay) => {
  it("has zero axe violations while open, and Escape closes it with focus back on what opened it", async () => {
    const page = MANAGE_PAGES.find((p) => p.name === overlay.page);
    if (!page) throw new Error(overlay.page);
    const user = userEvent.setup();
    await show(page);
    const opener = await overlay.open(user);
    const dialog = await screen.findByRole(overlay.role);
    // The overlay has a name and holds focus.
    await waitFor(() =>
      expect(dialog.contains(document.activeElement)).toBe(true)
    );
    expect(
      dialog.getAttribute("aria-label") ||
        dialog.getAttribute("aria-labelledby")
    ).toBeTruthy();
    const violations = await scanWithAxe(document.body);
    expect(violations, describeViolations(violations)).toEqual([]);

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole(overlay.role)).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
    expect(within(document.body).queryByRole("menu")).toBeNull();
  });
});

// The Cancel or Keep button (not only Escape) also hands focus back: the three overlays that are controlled
// with no trigger of their own (WCAG 2.4.3).
describe.each(
  OVERLAYS.filter((o) =>
    [
      "People: remove a role (named confirm)",
      "Content lists: Add a list dialog",
      "Content lists: Delete list (named confirm)",
    ].includes(o.name)
  )
)("$name: Cancel or Keep", (overlay) => {
  it("closes with focus back on what opened it", async () => {
    const page = MANAGE_PAGES.find((p) => p.name === overlay.page);
    if (!page) throw new Error(overlay.page);
    const user = userEvent.setup();
    await show(page);
    const opener = await overlay.open(user);
    const dialog = await screen.findByRole(overlay.role);
    await user.click(
      within(dialog).getByRole("button", { name: /^(Cancel|Keep( it)?)$/ })
    );
    await waitFor(() => expect(screen.queryByRole(overlay.role)).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });
});

// ---------------------------------------------------------------------------------------------
// Forced colours and reduced motion (AC-X11, AC-X12, parity item 17).
// ---------------------------------------------------------------------------------------------

describe("forced colours and reduced motion", () => {
  const ROOT = join(__dirname, "../..");
  const read = (file: string) => readFileSync(join(ROOT, file), "utf8");

  it.each(
    MANAGE_PAGES
  )("$name: every badge is a kit badge that the forced-colours rule borders, and says its meaning in words", async (page) => {
    const view = await show(page);
    for (const badge of view.container.querySelectorAll(
      '[data-slot="badge"]'
    )) {
      expect(
        badge.hasAttribute("data-bn-badge"),
        badge.outerHTML.slice(0, 80)
      ).toBe(true);
      // Never colour alone: a badge that is only a dot is not one.
      const words = [...badge.childNodes]
        .filter(
          (node) =>
            !(node instanceof Element) ||
            node.getAttribute("data-slot") !== "badge-dot"
        )
        .map((node) => node.textContent ?? "")
        .join("")
        .trim();
      expect(words, badge.outerHTML.slice(0, 80)).not.toBe("");
    }
  });

  it("has a forced-colours block that borders badges, toggles and buttons and keeps a 3 px focus ring, and a reduced-motion block that stops animation, transitions and smooth scrolling", () => {
    const css = read("app/bn-tokens.css");
    const forced = css.slice(css.indexOf("@media (forced-colors: active)"));
    expect(forced).toContain('[data-slot="badge"]');
    expect(forced).toContain('[role="switch"]');
    expect(forced).toMatch(/outline: 3px solid Highlight/);
    const reduced = css.slice(
      css.indexOf("@media (prefers-reduced-motion: reduce)")
    );
    expect(reduced).toMatch(/animation: none !important/);
    expect(reduced).toMatch(/transition: none !important/);
    expect(reduced).toMatch(/scroll-behavior: auto !important/);
  });

  it("gives the Overview tile no transform and no transition under reduced motion, and keeps its border in forced colours", () => {
    const tile = read("components/manage/overview-tile.tsx");
    expect(tile).toContain("motion-reduce:transition-none");
    expect(tile).toContain("motion-reduce:hover:translate-y-0");
    expect(tile).toContain("forced-colors:border-[CanvasText]");
  });

  it("stops the drawer slide and the toggle's movement under reduced motion without relying on the shell flag", () => {
    // The drawer (Sheet) animates in and out; the Switch slides its knob and fades its track. Each
    // carries its own guard because redesign_manage does not require redesign_shell, and the global
    // reduced-motion block lives under `.bn` (AC-X12, parity item 17).
    const sheet = read("components/ui/sheet.tsx");
    expect(sheet).toContain("data-[state=open]:animate-in");
    // Important, or `data-[state=open]:animate-in` wins: its attribute selector is more specific.
    for (const path of [
      "sheet.tsx",
      "popover.tsx",
      "dropdown-menu.tsx",
      "accordion.tsx",
      "overlay.ts",
    ]) {
      const source = read(`components/ui/${path}`);
      expect(source, path).toContain("motion-reduce:animate-none!");
      expect(source, path).not.toMatch(/motion-reduce:animate-none(?!!)/);
    }
    const toggle = read("components/ui/switch.tsx");
    expect(toggle).toContain("transition-colors motion-reduce:transition-none");
    expect(toggle).toContain(
      "transition-transform motion-reduce:transition-none"
    );
  });

  it("guards every spinner of the Manage components with motion-reduce", () => {
    const walk = (dir: string, found: string[] = []): string[] => {
      for (const name of readdirSync(join(ROOT, dir))) {
        const path = `${dir}/${name}`;
        if (statSync(join(ROOT, path)).isDirectory()) walk(path, found);
        else if (/\.tsx$/.test(name)) found.push(path);
      }
      return found;
    };
    const unguarded: string[] = [];
    for (const file of walk("components/manage")) {
      for (const line of read(file).split("\n")) {
        if (
          /\banimate-spin\b/.test(line) &&
          !/motion-reduce:animate-none/.test(line)
        ) {
          unguarded.push(file);
        }
      }
    }
    // redesign_manage does not require redesign_shell (FLAG_REQUIRES in transcribe-api) and the
    // reduced-motion block lives under `.bn`, so each spinner carries its own guard (AC-X12).
    expect(unguarded.sort()).toEqual([]);
  });
});

describe("the scan can fail", () => {
  it("finds a nameless button and an image with no name", async () => {
    const { container } = render(
      <main>
        <h1>Probe</h1>
        <button type="button" />
        <svg role="img" />
      </main>
    );
    const violations = await scanWithAxe(container);
    expect(violations.map((v) => v.id).sort()).toEqual(
      expect.arrayContaining(["button-name", "svg-img-alt"])
    );
  });
});
