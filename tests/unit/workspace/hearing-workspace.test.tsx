import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-556: the workspace loads like the old hearing page (loading, 404, failure with Try again,
// ready), chooses the tab from the address and stays mounted as the tab changes.

const h = vi.hoisted(() => ({
  replace: vi.fn(),
  segments: ["transcript"] as string[],
  flags: {
    read: true,
    hearingWorkspace: true,
    decisionTab: false,
    dictationEnabled: true,
    hearingAssistant: false,
  },
  perms: new Set<string>(["recording.own", "dictation.use"]),
  hasHearingRecordings: true,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: h.replace, push: vi.fn() }),
  useSelectedLayoutSegments: () => h.segments,
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("@/providers/runtime-flags", () => ({
  useFlagsRead: () => h.flags.read,
  useHearingWorkspace: () => h.flags.hearingWorkspace,
  useHearingAssistant: () => h.flags.hearingAssistant,
  useDecisionTab: () => h.flags.decisionTab,
  useDictationEnabled: () => h.flags.dictationEnabled,
  useMultiDayHearings: () => false,
  useTranscriptExport: () => false,
  useRedesignFlag: () => false,
}));
vi.mock("@/providers/access", () => ({
  useAccess: () => ({
    can: (permission: string) => h.perms.has(permission),
    active: null,
  }),
}));
vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({ isRecording: false }),
}));
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => ({ hasHearingRecordings: h.hasHearingRecordings }),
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
vi.mock("@/components/workspace/transcript/transcript-tab", async () => {
  const { useWorkspace } = await import(
    "@/components/workspace/workspace-context"
  );
  return {
    TranscriptTab: () => (
      <p>transcript of {useWorkspace()?.hearing?.caseReference}</p>
    ),
  };
});

// The live dictation is the next suite's concern (dictation-workspace.test.tsx): here it is a
// marker that records what the shell hands it, and draws its children as the real one does.
vi.mock("@/components/workspace/dictation/dictation-workspace", () => ({
  DictationWorkspace: (props: {
    layout: string;
    tab: string;
    section?: string;
    children?: React.ReactNode;
  }) => (
    <div
      data-slot="dictation"
      data-layout={props.layout}
      data-tab={props.tab}
      data-section={props.section}
    >
      {props.children}
    </div>
  ),
}));

import { AskProvider } from "@/components/workspace/ask/ask-provider";
import { HearingWorkspace } from "@/components/workspace/hearing-workspace";
import {
  hearingOf,
  oneDayHearing,
} from "../../recording/unit/hearing-fixtures";

const ID = "6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f";
const JOB = {
  id: ID,
  caseReference: "PA/05217/2025",
  tribunal: "First-tier Tribunal",
  audioFileName: "hearing.wav",
  status: "COMPLETED" as const,
  progressPercent: 100,
  uploadedAt: "2026-01-15T10:00:00Z",
  segments: [],
};

let fetchMock: ReturnType<typeof vi.fn>;
function serve(status: number, hearing?: unknown) {
  fetchMock.mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => ({ hearing }),
  });
}

beforeEach(() => {
  h.replace.mockReset();
  h.segments = ["transcript"];
  h.flags = {
    read: true,
    hearingWorkspace: true,
    decisionTab: false,
    dictationEnabled: true,
    hearingAssistant: false,
  };
  h.perms = new Set(["recording.own", "dictation.use"]);
  h.hasHearingRecordings = true;
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  serve(200, oneDayHearing(JOB));
  document.title = "Before";
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe("HearingWorkspace on a hearing", () => {
  it("says it is loading while the hearing is asked for, as the live page does", async () => {
    render(<HearingWorkspace hearingId={ID} />);
    expect(screen.getByRole("status").textContent).toBe(
      "Loading the recording..."
    );
    expect(await screen.findByText("transcript of PA/05217/2025")).toBeTruthy();
  });

  it("asks for the hearing without transcripts, by its id", async () => {
    render(<HearingWorkspace hearingId={ID} />);
    await screen.findByText("transcript of PA/05217/2025");
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain(`/api/hearings/${ID}?transcripts=false`);
  });

  it("shows the Transcript tab, marked as the current page, and the existing transcript view", async () => {
    render(<HearingWorkspace hearingId={ID} />);
    await screen.findByText("transcript of PA/05217/2025");
    const nav = screen.getByRole("navigation", {
      name: "Parts of this hearing",
    });
    const links = Array.from(nav.querySelectorAll("a"));
    expect(links.map((a) => a.textContent)).toEqual(["Transcript"]);
    expect(links[0].getAttribute("href")).toBe(`/hearing/${ID}/transcript`);
    expect(links[0].getAttribute("aria-current")).toBe("page");
  });

  it("mounts the header above the tabs: breadcrumb, the reference as the one h1, status, summary and the actions menu (DIAAT-556, workspace-3)", async () => {
    render(<HearingWorkspace hearingId={ID} />);
    await screen.findByText("transcript of PA/05217/2025");
    const header = document.querySelector('[data-slot="workspace-header"]');
    expect(header).not.toBeNull();
    expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toBeTruthy();
    const h1s = screen.getAllByRole("heading", { level: 1 });
    expect(h1s.map((el) => el.textContent)).toEqual(["PA/05217/2025"]);
    expect(screen.getByRole("list", { name: "Hearing summary" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "More actions for PA/05217/2025" })
    ).toBeTruthy();
    // Above the tabs.
    const nav = screen.getByRole("navigation", {
      name: "Parts of this hearing",
    });
    expect(
      header?.compareDocumentPosition(nav) === Node.DOCUMENT_POSITION_FOLLOWING
    ).toBe(true);
  });

  it("is the live not-found page for a hearing that is not there (404): never data", async () => {
    serve(404);
    render(<HearingWorkspace hearingId={ID} />);
    expect(
      await screen.findByRole("heading", { name: "Transcript not found" })
    ).toBeTruthy();
    expect(
      screen.getByText("This job may still be processing or does not exist.")
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Back to dashboard" })
    ).toBeTruthy();
    expect(
      screen.queryByRole("navigation", { name: "Parts of this hearing" })
    ).toBeNull();
    // The title is written in an effect, which can run a moment after the heading is drawn.
    await waitFor(() =>
      expect(document.title).toBe("Transcript not found – BenchNotes")
    );
  });

  it("is not found for a hearing with no days", async () => {
    serve(200, { ...oneDayHearing(JOB), days: [] });
    render(<HearingWorkspace hearingId={ID} />);
    expect(
      await screen.findByRole("heading", { name: "Transcript not found" })
    ).toBeTruthy();
  });

  it.each([
    ["a server error", () => serve(500)],
    ["no connection", () => fetchMock.mockRejectedValue(new Error("offline"))],
  ])("says the recording could not be loaded on %s, and Try again asks again", async (_name, fail) => {
    fail();
    render(<HearingWorkspace hearingId={ID} />);
    expect(
      await screen.findByRole("heading", {
        name: "This recording could not be loaded",
      })
    ).toBeTruthy();
    expect(
      screen.getByText("Check your connection, then try again.")
    ).toBeTruthy();
    serve(200, oneDayHearing(JOB));
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("transcript of PA/05217/2025")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("sets a generic title, Hearing – <Tab> – BenchNotes, with no case reference, and puts the old one back on leaving", async () => {
    const view = render(<HearingWorkspace hearingId={ID} />);
    await screen.findByText("transcript of PA/05217/2025");
    expect(document.title).toBe("Hearing – Transcript – BenchNotes");
    expect(document.title).not.toContain("PA/05217/2025");
    view.unmount();
    expect(document.title).toBe("Before");
  });

  it("goes to the default tab, by replace, when the address has no tab", async () => {
    h.segments = [];
    render(<HearingWorkspace hearingId={ID} />);
    await waitFor(() =>
      expect(h.replace).toHaveBeenCalledWith(`/hearing/${ID}/transcript`)
    );
    expect(h.replace).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["notes", ["notes"]],
    ["notes with a section", ["notes", "section-1"]],
    ["details", ["details"]],
    ["decision with decision_tab off", ["decision"]],
  ])("goes to the default tab, with no message, for a tab that does not apply: %s", async (_name, segments) => {
    h.segments = segments;
    render(<HearingWorkspace hearingId={ID} />);
    await waitFor(() =>
      expect(h.replace).toHaveBeenCalledWith(`/hearing/${ID}/transcript`)
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("has no Decision tab without hearing.own, even with decision_tab on (decision-11)", async () => {
    h.flags.decisionTab = true;
    h.segments = ["decision"];
    render(<HearingWorkspace hearingId={ID} />);
    await waitFor(() =>
      expect(h.replace).toHaveBeenCalledWith(`/hearing/${ID}/transcript`)
    );
    // The address is sent to the default tab with no message: the tab does not exist for this judge.
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("offers Decision, and stays on it, when decision_tab is on and the judge has hearing.own", async () => {
    h.flags.decisionTab = true;
    h.perms.add("hearing.own");
    h.segments = ["decision"];
    render(<HearingWorkspace hearingId={ID} />);
    await screen.findByRole("heading", { name: "Decision" });
    expect(h.replace).not.toHaveBeenCalled();
    const links = screen
      .getByRole("navigation", { name: "Parts of this hearing" })
      .querySelectorAll("a");
    expect(Array.from(links, (a) => a.textContent)).toEqual([
      "Transcript",
      "Decision",
    ]);
  });

  it("loads the hearing once, however the tab changes: the workspace owns it, not the tab", async () => {
    h.flags.decisionTab = true;
    h.perms.add("hearing.own");
    const view = render(<HearingWorkspace hearingId={ID} />);
    await screen.findByText("transcript of PA/05217/2025");
    h.segments = ["decision"];
    view.rerender(<HearingWorkspace hearingId={ID} />);
    await screen.findByRole("heading", { name: "Decision" });
    h.segments = ["transcript"];
    view.rerender(<HearingWorkspace hearingId={ID} />);
    expect(await screen.findByText("transcript of PA/05217/2025")).toBeTruthy();
    // The hearing was asked for once: the workspace, not the tab, owns it.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("opens a multi-day hearing on Transcript", async () => {
    serve(200, hearingOf([JOB, { ...JOB, id: "second" }]));
    render(<HearingWorkspace hearingId={ID} />);
    expect(await screen.findByText("transcript of PA/05217/2025")).toBeTruthy();
  });

  it("is 'not available in your role' for a role with no recordings, and asks for nothing", () => {
    h.perms = new Set(["dictation.use"]);
    render(<HearingWorkspace hearingId={ID} />);
    expect(
      screen.getByRole("heading", {
        name: "This is not available in your role",
      })
    ).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is the jurisdiction state for a jurisdiction with no hearing recordings (DIAAT-330), and asks for nothing", () => {
    h.hasHearingRecordings = false;
    render(<HearingWorkspace hearingId={ID} />);
    expect(
      screen.getByRole("heading", {
        name: "This is not available in your jurisdiction",
      })
    ).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("renders its children (the tab pages, which show nothing)", async () => {
    render(
      <HearingWorkspace hearingId={ID}>
        <p>child</p>
      </HearingWorkspace>
    );
    expect(await screen.findByText("child")).toBeTruthy();
  });
});

describe("HearingWorkspace on the live draft (current)", () => {
  it("asks for no hearing and lands on Notes", async () => {
    h.segments = [];
    render(<HearingWorkspace hearingId="current" />);
    await waitFor(() =>
      expect(h.replace).toHaveBeenCalledWith("/hearing/current/notes")
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows Notes and Details, no Transcript, and Notes as current", () => {
    h.segments = ["notes"];
    render(<HearingWorkspace hearingId="current" />);
    const links = screen
      .getByRole("navigation", { name: "Parts of this hearing" })
      .querySelectorAll("a");
    expect(Array.from(links, (a) => a.textContent)).toEqual([
      "Notes",
      "Details",
    ]);
    expect(links[0].getAttribute("aria-current")).toBe("page");
    expect(links[1].getAttribute("aria-current")).toBeNull();
    expect(document.title).toBe("Current hearing – Notes – BenchNotes");
  });

  it("keeps a section in the address: /notes/<section> opens Notes on it", () => {
    h.segments = ["notes", "section-2"];
    render(<HearingWorkspace hearingId="current" />);
    expect(h.replace).not.toHaveBeenCalled();
    expect(
      document.querySelector("[data-section]")?.getAttribute("data-section")
    ).toBe("section-2");
  });

  it("sends the Transcript address, which is not offered for a dictation, to Notes", async () => {
    h.segments = ["transcript"];
    render(<HearingWorkspace hearingId="current" />);
    await waitFor(() =>
      expect(h.replace).toHaveBeenCalledWith("/hearing/current/notes")
    );
  });

  it("is available to a judge in a jurisdiction with no hearing recordings", () => {
    h.hasHearingRecordings = false;
    h.segments = ["details"];
    render(<HearingWorkspace hearingId="current" />);
    expect(
      document.querySelector("[data-slot=dictation]")?.getAttribute("data-tab")
    ).toBe("details");
  });

  it("mounts the one dictation for current, in the workspace layout, with the tab and section", () => {
    h.segments = ["notes", "section-2"];
    render(<HearingWorkspace hearingId="current" />);
    const dictation = document.querySelector("[data-slot=dictation]");
    expect(dictation?.getAttribute("data-layout")).toBe("workspace");
    expect(dictation?.getAttribute("data-tab")).toBe("notes");
    expect(dictation?.getAttribute("data-section")).toBe("section-2");
  });

  it("keeps the same dictation element when the tab changes (a recording is not remounted)", () => {
    h.segments = ["notes"];
    const view = render(<HearingWorkspace hearingId="current" />);
    const before = document.querySelector("[data-slot=dictation]");
    h.segments = ["details"];
    view.rerender(<HearingWorkspace hearingId="current" />);
    const after = document.querySelector("[data-slot=dictation]");
    expect(after).toBe(before);
    expect(after?.getAttribute("data-tab")).toBe("details");
  });

  it("mounts no dictation for a recording hearing", async () => {
    render(<HearingWorkspace hearingId={ID} />);
    await screen.findByText("transcript of PA/05217/2025");
    expect(document.querySelector("[data-slot=dictation]")).toBeNull();
  });

  it("is 'not available in your role' for a judge who only records hearings", () => {
    h.perms = new Set(["recording.own"]);
    render(<HearingWorkspace hearingId="current" />);
    expect(
      screen.getByRole("heading", {
        name: "This is not available in your role",
      })
    ).toBeTruthy();
  });

  it("says dictation is switched off when it was off when the page opened", () => {
    h.flags.dictationEnabled = false;
    render(<HearingWorkspace hearingId="current" />);
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Dictation is switched off",
      })
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Go to your home page" })
        .getAttribute("href")
    ).toBe("/");
  });
});

// DIAAT-532 (ask-4): Ask mounted beside the workspace, behind hearing_assistant.
describe("HearingWorkspace with Ask", () => {
  let narrow = false;
  beforeEach(() => {
    narrow = false;
    // jsdom has none; the conversation scrolls its newest question into view.
    Element.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        get matches() {
          return query === "(max-width: 1100px)" ? narrow : false;
        },
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }))
    );
  });
  afterEach(() => {
    document.documentElement.style.removeProperty("--ask-w");
  });
  const frame = () =>
    document.querySelector('[data-slot="hearing-workspace"]') as HTMLElement;
  const renderWith = () =>
    render(
      <AskProvider hearingId={ID}>
        <HearingWorkspace hearingId={ID} />
      </AskProvider>
    );

  it("with the flag off adds nothing: no has-ask, no panel, no bar, no width, the slot hidden", async () => {
    renderWith();
    await screen.findByText("transcript of PA/05217/2025");
    expect(frame().classList.contains("has-ask")).toBe(false);
    expect(document.getElementById("ask-panel")).toBeNull();
    expect(document.getElementById("ask-pill")).toBeNull();
    expect(document.documentElement.style.getPropertyValue("--ask-w")).toBe("");
    expect(
      document.querySelector('[data-slot="ask-slot"]')?.hasAttribute("hidden")
    ).toBe(true);
    expect(
      frame().querySelector('[data-slot="workspace-main"]')
    ).not.toBeNull();
  });

  it("docked: has-ask on the workspace, the panel in the slot, 380px published", async () => {
    h.flags.hearingAssistant = true;
    renderWith();
    await screen.findByText("transcript of PA/05217/2025");
    expect(frame().classList.contains("has-ask")).toBe(true);
    expect(frame().contains(document.getElementById("ask-panel"))).toBe(true);
    expect(document.documentElement.style.getPropertyValue("--ask-w")).toBe(
      "380px"
    );
    // The workspace grid reads the variable and no longer sets its own.
    expect(frame().style.getPropertyValue("--ask-w")).toBe("");
    expect(frame().className).toContain("var(--ask-w,0px)");
  });

  it("at 1100px and below: the bar, no has-ask, no width", async () => {
    h.flags.hearingAssistant = true;
    narrow = true;
    renderWith();
    await screen.findByText("transcript of PA/05217/2025");
    expect(frame().classList.contains("has-ask")).toBe(false);
    expect(document.getElementById("ask-panel")).toBeNull();
    expect(document.getElementById("ask-pill")).not.toBeNull();
    expect(document.documentElement.style.getPropertyValue("--ask-w")).toBe("");
  });

  it("with hearing_workspace off the workspace is not drawn, so neither is Ask", () => {
    h.flags.hearingAssistant = true;
    h.flags.hearingWorkspace = false;
    renderWith();
    expect(document.getElementById("ask-panel")).toBeNull();
    expect(document.getElementById("ask-pill")).toBeNull();
  });
});
