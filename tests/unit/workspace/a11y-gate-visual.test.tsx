import { readFileSync } from "node:fs";
import path from "node:path";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlayerBar } from "@/components/workspace/transcript/player";
import { toast } from "@/lib/toast";
import { parseRules } from "../../a11y/token-css";
import { waitForToastsToGo } from "../../toast-helpers";
import {
  GATE_PAGES,
  type GatePage,
  mountPage,
  serveHearing,
  stubBrowserApis,
  TEMPLATES,
} from "./a11y-gate-harness";

// DIAAT-547, workspace-25-a11y-gate (AC-X3, AC-X11, AC-X12): what jsdom can say about how the
// pages look and move, with the real pages and the real app/bn-tokens.css:
//  - forced colours: every badge and the dock keep a border, every button gets one from the
//    forced-colours block, a search highlight has an underline as well as a fill;
//  - reduced motion: nothing in the three pages animates except under `motion-safe:`, and the
//    reduced-motion block of bn-tokens.css switches animation and transitions off;
//  - focus never hidden (WCAG 2.4.11): the page scroll padding counts the header and the dock, the
//    dock publishes its height while it is there and takes it away when it goes.
// jsdom has no layout and no media queries, so the measuring itself (outline widths, what is under
// a focused control) is the browser script described in decisions/workspace-25-a11y-gate.md.

const h = vi.hoisted(() => ({
  segments: ["transcript"] as string[],
  push: vi.fn(),
  getLiveDraft: vi.fn(),
  putLiveDraft: vi.fn(),
  deleteLiveDraft: vi.fn(),
  fetchTemplates: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: h.push }),
  useSearchParams: () => new URLSearchParams(""),
  useSelectedLayoutSegments: () => h.segments,
  usePathname: () => `/hearing/x/${h.segments.join("/")}`,
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: { href: string; children: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/providers/jurisdiction", async () =>
  (await import("../../jurisdiction-helpers")).mockJurisdictionModule("IAC")
);
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useFlagsRead: () => true,
  useHearingWorkspace: () => true,
  useHearingAssistant: () => false,
  useDecisionTab: () => false,
  useDictationEnabled: () => true,
  useMultiDayHearings: () => true,
  useTranscriptExport: () => true,
  useRedesignFlag: () => false,
}));
vi.mock("@/providers/access", () => ({
  useAccess: () => ({
    can: (permission: string) =>
      ["recording.own", "dictation.use"].includes(permission),
    active: null,
  }),
}));
vi.mock("@/providers/user-settings", () => ({
  useUserSettings: () => ({
    user: null,
    loading: false,
    updateUserSettings: vi.fn(),
  }),
}));
vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({ setIsRecording: vi.fn() }),
}));
vi.mock("@/hooks/use-media-query", () => ({
  useMediaQuery: () => true,
  default: () => true,
}));
vi.mock("@/lib/templates-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/templates-api")>()),
  fetchAvailableTemplates: h.fetchTemplates,
}));
vi.mock("@/lib/auth-utils", () => ({
  getAuthToken: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/live-draft-telemetry", () => ({
  liveDraftTelemetry: {
    saveFailed: vi.fn(),
    autosaveStalled: vi.fn(),
    saveRecovered: vi.fn(),
    restoreSucceeded: vi.fn(),
    restoreFailed: vi.fn(),
  },
}));
vi.mock("@/lib/live-draft-api", () => ({
  getLiveDraft: h.getLiveDraft,
  putLiveDraft: h.putLiveDraft,
  deleteLiveDraft: h.deleteLiveDraft,
}));

waitForToastsToGo();

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  stubBrowserApis();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  serveHearing(fetchMock);
  h.getLiveDraft.mockReset().mockResolvedValue(null);
  h.putLiveDraft.mockReset().mockResolvedValue(undefined);
  h.deleteLiveDraft.mockReset().mockResolvedValue(undefined);
  h.fetchTemplates.mockReset().mockResolvedValue(TEMPLATES);
  h.push.mockClear();
  document.title = "Before";
  document.documentElement.classList.add("bn");
});
afterEach(() => {
  toast.dismiss();
  document.documentElement.classList.remove("bn");
  document.documentElement.removeAttribute("style");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function open(page: GatePage) {
  h.segments = [...page.segments];
  return mountPage(page);
}

const root = process.cwd();
const tokens = parseRules(
  readFileSync(path.join(root, "app", "bn-tokens.css"), "utf8")
);
const inBlock = (rule: { context: string[] }, block: string) =>
  rule.context.some((c) => c.includes(block));
const forced = tokens.filter((r) => inBlock(r, "forced-colors: active"));
const reduced = tokens.filter((r) => inBlock(r, "prefers-reduced-motion"));

/** Whether the forced-colours block puts a border on `element` (html has `bn`, as the layout puts it). */
function borderedByForcedColours(element: Element) {
  return forced.some(
    (rule) =>
      /^\d+px solid CanvasText$/.test(rule.declarations.border ?? "") &&
      rule.selectors.some((selector) => element.matches(selector))
  );
}
const ownBorder = (element: Element) =>
  /(^|\s)border(-[a-z0-9[\]#:(),_/.-]+)?(\s|$)/.test(
    element.getAttribute("class") ?? ""
  ) &&
  !/(^|\s)border-(transparent|0)(\s|$)/.test(
    element.getAttribute("class") ?? ""
  );

describe("forced colours (AC-X11): badges, highlights and the dock keep a border", () => {
  it("the forced-colours block of bn-tokens.css exists and gives badges, tags, toggles and every button a border, and focus 3 px Highlight", () => {
    expect(forced.length).toBeGreaterThan(0);
    const bordered = forced
      .filter((r) =>
        /^\d+px solid CanvasText$/.test(r.declarations.border ?? "")
      )
      .flatMap((r) => r.selectors);
    for (const selector of [
      '.bn [data-slot="badge"]',
      ".bn [data-bn-badge]",
      ".bn button",
    ]) {
      expect(bordered, selector).toContain(selector);
    }
    const focus = forced.find((r) =>
      r.selectors.includes(".bn :focus-visible")
    );
    expect(focus?.declarations.outline).toBe("3px solid Highlight");
  });

  it.each(
    GATE_PAGES
  )("$name: every badge is bordered in forced colours", async (page) => {
    const view = await open(page);
    const badges = [
      ...view.container.querySelectorAll(
        "[data-bn-badge], [data-slot=badge], [data-slot=tab-badge], [data-status]"
      ),
    ];
    expect(badges.length, "the page has badges to check").toBeGreaterThan(0);
    for (const badge of badges) {
      expect(
        borderedByForcedColours(badge) || ownBorder(badge),
        `no border in forced colours: ${badge.outerHTML.slice(0, 120)}`
      ).toBe(true);
    }
  });

  it("the dock has its own border, and its buttons get theirs from the block", async () => {
    const view = await open(GATE_PAGES[1]);
    const dock = view.container.querySelector("[data-slot=dictation-dock]");
    expect(dock).not.toBeNull();
    expect(ownBorder(dock as Element)).toBe(true);
    for (const button of (dock as Element).querySelectorAll("button")) {
      expect(borderedByForcedColours(button)).toBe(true);
    }
  });

  it("the header's menu button and the tab links are not left without one either", async () => {
    const view = await open(GATE_PAGES[0]);
    for (const button of view.container.querySelectorAll("button")) {
      expect(
        borderedByForcedColours(button) || ownBorder(button),
        button.outerHTML.slice(0, 100)
      ).toBe(true);
    }
  });

  it("the player's slider track, fill and thumb are drawn in system colours (a background colour alone is dropped)", () => {
    const { container: bar } = render(
      <PlayerBar
        duration={200}
        position={50}
        playing={false}
        onTogglePlay={() => undefined}
        onSeek={() => undefined}
        onSpeedChange={() => undefined}
        syncHighlight={true}
        onToggleSyncHighlight={() => undefined}
      />
    );
    const slider = bar.querySelector("[data-slot=player-slider]") as Element;
    const [track, thumb] = [slider.children[0], slider.children[1]];
    const fill = track.children[0];
    expect(track.className).toContain("forced-colors:border-[CanvasText]");
    expect(fill.className).toContain("forced-colors:bg-[Highlight]");
    expect(thumb.className).toContain("forced-colors:border-[CanvasText]");
    expect(thumb.className).toContain("forced-colors:bg-[Highlight]");
  });

  it("a search highlight is a <mark> with an underline, not a fill alone (a fill is dropped in forced colours)", async () => {
    const user = userEvent.setup();
    const view = await open(GATE_PAGES[0]);
    await user.type(
      screen.getByRole("searchbox", { name: /search/i }),
      "morning{Enter}"
    );
    await waitFor(() =>
      expect(view.container.querySelectorAll("mark").length).toBeGreaterThan(0)
    );
    for (const mark of view.container.querySelectorAll("mark")) {
      const classes = mark.getAttribute("class") ?? "";
      expect(classes).toContain("[[data-slot=transcript-tab]_&]:underline");
      expect(classes).toContain("decoration-2");
    }
    expect(
      view.container.querySelector("mark[data-search-current]")
    ).not.toBeNull();
  });
});

describe("reduced motion (AC-X12)", () => {
  it("the reduced-motion block turns off every animation and transition, and smooth scrolling", () => {
    expect(reduced.length).toBeGreaterThan(0);
    const all = reduced.find((r) => r.selectors.includes(".bn *"));
    expect(all?.declarations.animation).toBe("none !important");
    expect(all?.declarations.transition).toBe("none !important");
    const html = reduced.find((r) => r.selectors.includes("html.bn"));
    expect(html?.declarations["scroll-behavior"]).toBe("auto !important");
    // With the redesign off there is no `bn`: the layout's own class does it.
    const layout = readFileSync(path.join(root, "app", "layout.tsx"), "utf8");
    expect(layout).toContain("scroll-smooth motion-reduce:scroll-auto");
  });

  /** A class that starts an animation or moves something, without a reduced-motion guard. */
  function unguardedMotion(element: Element) {
    const all = element.getAttribute("class") ?? "";
    // `motion-reduce:animate-none` on the element is as good as `motion-safe:` in front.
    const stopsWhenReduced = all.includes("motion-reduce:animate-none");
    return all
      .split(/\s+/)
      .filter(
        (name) =>
          (/(^|:)animate-(?!none)/.test(name) &&
            !name.includes("motion-safe:") &&
            !stopsWhenReduced) ||
          (/(^|:)transition-(all|transform|\[(height|width|transform|border-radius|opacity)[^\]]*\])/.test(
            name
          ) &&
            !name.includes("motion-safe:") &&
            !name.includes("motion-reduce:"))
      );
  }

  it.each(
    GATE_PAGES
  )("$name: nothing moves unless motion is welcome", async (page) => {
    const view = await open(page);
    const offenders = [...view.container.querySelectorAll("*")]
      .map((el) => ({ el, found: unguardedMotion(el) }))
      .filter((x) => x.found.length > 0)
      .map((x) => `${x.found.join(" ")} on ${x.el.outerHTML.slice(0, 80)}`);
    expect(offenders).toEqual([]);
  });

  it("G-3: the editor's empty-state text stops shining under reduced motion (motion-reduce:animate-none)", async () => {
    const view = await open(GATE_PAGES[1]);
    const shiny = view.container.querySelectorAll(".animate-shiny-text");
    expect(shiny.length).toBe(1);
    expect(shiny[0].getAttribute("class")).toContain(
      "motion-reduce:animate-none"
    );
  });

  it("while recording, every element that pulses stops under reduced motion", async () => {
    const user = userEvent.setup();
    const view = await open(GATE_PAGES[1]);
    await user.click(screen.getByRole("button", { name: /^Record dictation/ }));
    await act(async () => {
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    const pulsing = [...view.container.querySelectorAll("*")].filter((el) =>
      /(^|\s|:)animate-pulse/.test(el.getAttribute("class") ?? "")
    );
    // Every pulse stops under reduced motion. (AC-X12 says the live-recording indicator is the
    // only pulsing element: the failed-recording banner's icon pulses too, with
    // `motion-reduce:animate-none`; recorded as a question for the accessibility lead, BD-25-4.)
    expect(pulsing.length).toBeGreaterThan(0);
    for (const el of pulsing) {
      const classes = el.getAttribute("class") ?? "";
      expect(
        classes.includes("motion-safe:animate-pulse") ||
          classes.includes("motion-reduce:animate-none"),
        classes
      ).toBe(true);
    }
  });
});

describe("focus is never hidden behind the header or the dock (2.4.11)", () => {
  it("the page's scroll padding counts the sticky header and the dock, with or without `bn`", () => {
    const layout = readFileSync(path.join(root, "app", "layout.tsx"), "utf8");
    expect(layout).toContain("scroll-pt-[calc(var(--chrome-top)_+_1.5rem)]");
    expect(layout).toContain(
      "scroll-pb-[calc(140px_+_var(--dock-h,0px)_+_var(--banner-bottom-h,0px))]"
    );
    const html = tokens.find((r) => r.selectors.includes("html.bn"));
    expect(html?.declarations["scroll-padding-top"]).toContain(
      "var(--chrome-top)"
    );
    expect(html?.declarations["scroll-padding-bottom"]).toContain(
      "var(--dock-h"
    );
  });

  it("the sticky player and search block sticks under the app header (--chrome-top), and its scroll padding counts the header as well as its own height (G-6 fixed)", () => {
    // The browser run measured the fault: stuck at top: 0 under the header (z-40 over z-10), the
    // player row was hidden. jsdom has no layout; this holds the cause in the source, and
    // transcript-tab.test.tsx holds the padding it sets on the page.
    const tab = readFileSync(
      path.join(
        root,
        "components",
        "workspace",
        "transcript",
        "transcript-tab.tsx"
      ),
      "utf8"
    );
    expect(tab).toContain('className="sticky top-[var(--chrome-top)] z-10"');
    expect(tab).toMatch(
      /scrollPaddingTop = `calc\(.*\+ var\(--chrome-top\)\)`/
    );
    expect(tab).not.toContain("--pinned-top)");
    // --chrome-top is the header, the cookie banner and the feedback bar; --pinned-top is not.
    const globals = readFileSync(path.join(root, "app", "globals.css"), "utf8");
    expect(globals).toContain(
      "--chrome-top: calc(var(--banner-h, 0px) + var(--header-h));"
    );
  });

  it("the dock publishes its height as --dock-h while it is on the page, and takes it away when it goes", async () => {
    const view = await open(GATE_PAGES[1]);
    expect(document.documentElement.style.getPropertyValue("--dock-h")).toMatch(
      /^\d+px$/
    );
    view.unmount();
    expect(document.documentElement.style.getPropertyValue("--dock-h")).toBe(
      ""
    );
  });

  it("the dock is fixed to the bottom and never over the footer's reading: it has a z-index below dialogs", async () => {
    const view = await open(GATE_PAGES[1]);
    const dock = view.container.querySelector("[data-slot=dictation-dock]");
    const classes = dock?.getAttribute("class") ?? "";
    expect(classes).toContain("fixed");
    expect(classes).toContain("z-30");
  });
});

// Defects the browser run found that jsdom cannot measure (no colours, no geometry). Each is held
// at its fix in the source, so a change that removes the fix fails here (BD-workspace-25-3).
describe("gaps found in the browser run, now fixed (G-9)", () => {
  const source = (...parts: string[]) =>
    readFileSync(path.join(root, ...parts), "utf8");

  it("G-9 (2.5.8, AC-X4): 'Change date of day 1' is at least 24 px high, not the 20 px its text gave it", () => {
    const dayActions = source(
      "components",
      "workspace",
      "transcript",
      "day-actions.tsx"
    );
    expect(dayActions).toContain('className="h-auto min-h-6 p-0 text-sm"');
    expect(dayActions).not.toContain('className="h-auto p-0 text-sm"');
  });
});
