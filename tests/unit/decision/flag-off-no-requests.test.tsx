import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveRegions } from "@/components/shell/live-regions";
import { HearingWorkspace } from "@/components/workspace/hearing-workspace";
import { toast } from "@/lib/toast";
import { waitForToastsToGo } from "../../toast-helpers";
import {
  GATE_PAGES,
  type GatePage,
  HEARING_ID,
  mountPage,
  serveHearing,
  stubBrowserApis,
  TEMPLATES,
} from "../workspace/a11y-gate-harness";

// decision-21 (D18, D33, DA-4, parity risk 17): with `decision_tab` off the web makes no request to
// `/api/decisions`, from any page of the workspace: not from the tab (which is not there), not from the
// header (which keeps Submit hearing's old path) and not from a transcript passage (no Quote button).
// The judge here HAS `hearing.own`: only the flag keeps the tab away. The real shell is mounted, with
// every network call recorded by name.

const h = vi.hoisted(() => ({
  segments: ["transcript"] as string[],
  push: vi.fn(),
  replace: vi.fn(),
  getLiveDraft: vi.fn(),
  putLiveDraft: vi.fn(),
  deleteLiveDraft: vi.fn(),
  fetchTemplates: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: h.replace, push: h.push }),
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
      ["recording.own", "dictation.use", "hearing.own"].includes(permission),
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
  h.replace.mockClear();
});
afterEach(() => {
  toast.dismiss();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const DECISION_PAGE: GatePage = {
  name: "/hearing/<id>/decision",
  hearingId: HEARING_ID,
  segments: ["decision"],
} as unknown as GatePage;
const CURRENT_DECISION_PAGE: GatePage = {
  name: "/hearing/current/decision",
  hearingId: "current",
  segments: ["decision"],
} as unknown as GatePage;

/** The workspace on a Decision address with the flag off: it redirects, so it never reaches a "drawn" state. */
async function visit(page: GatePage) {
  h.segments = [...page.segments];
  const view = render(
    <>
      <LiveRegions />
      <main id="main-content">
        <HearingWorkspace hearingId={page.hearingId} />
      </main>
    </>
  );
  await act(async () => {
    for (let i = 0; i < 12; i += 1) await Promise.resolve();
  });
  return view;
}

/** Every URL anything asked for since the test began, from `fetch` and from the Next router. */
function requested(): string[] {
  return [
    ...fetchMock.mock.calls.map((call) => String(call[0])),
    ...h.push.mock.calls.map((call) => String(call[0])),
    ...h.replace.mock.calls.map((call) => String(call[0])),
  ];
}

function noDecisionRequests() {
  expect(
    requested().filter((url) => url.includes("/api/decisions")),
    "a request to /api/decisions was made with decision_tab off"
  ).toEqual([]);
}

describe("decision_tab off: nothing asks the decision routes", () => {
  it("the recorder sees a decision call when one is made (so silence means something)", async () => {
    const { getDecision } = await import("@/lib/decision/api");
    await getDecision(HEARING_ID).catch(() => undefined);
    expect(
      requested().some((url) => url.includes(`/api/decisions/${HEARING_ID}`))
    ).toBe(true);
  });

  it.each(
    GATE_PAGES.map((page) => [page.name, page] as const)
  )("%s", async (_name, page) => {
    h.segments = [...page.segments];
    await mountPage(page);
    noDecisionRequests();
    // The tab is not in the navigation and the button is not on a passage.
    expect(screen.queryByRole("link", { name: /^Decision$/ })).toBeNull();
    expect(document.querySelector("[data-slot=quote-button]")).toBeNull();
    expect(document.querySelector("[data-slot=decision-grid]")).toBeNull();
  });

  it("/hearing/<id>/decision is sent to another tab, and asks nothing", async () => {
    await visit(DECISION_PAGE);
    expect(h.replace).toHaveBeenCalled();
    noDecisionRequests();
    expect(document.querySelector("[data-slot=decision-grid]")).toBeNull();
    expect(
      screen.queryByRole("article", { name: /Decision and reasons/ })
    ).toBeNull();
  });

  it("/hearing/current/decision is sent to another tab, and asks nothing", async () => {
    await visit(CURRENT_DECISION_PAGE);
    expect(h.replace).toHaveBeenCalled();
    noDecisionRequests();
    expect(document.querySelector("[data-slot=decision-grid]")).toBeNull();
  });

  it("keeps the old way to submit in the header of the live draft", async () => {
    h.segments = ["notes"];
    await mountPage(GATE_PAGES[1]);
    noDecisionRequests();
    // No decision action: not Open or Continue decision, not Mark as issued, not Download decision.
    for (const name of [
      /open decision/i,
      /continue decision/i,
      /mark as issued/i,
      /download decision/i,
    ]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
      expect(screen.queryByRole("link", { name })).toBeNull();
    }
  });
});
