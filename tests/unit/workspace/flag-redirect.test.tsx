import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-556, SD-23: until the first flag read the workspace shows its loading status and
// redirects nothing; hearing_workspace off sends the address to the old page (replace); a flag
// that flips while the page is open moves nothing.

const h = vi.hoisted(() => ({
  replace: vi.fn(),
  segments: [] as string[],
  flags: {
    read: false,
    hearingWorkspace: false,
    decisionTab: false,
    dictationEnabled: true,
  },
  perms: new Set(["recording.own", "dictation.use"]),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: h.replace, push: vi.fn() }),
  useSelectedLayoutSegments: () => h.segments,
  usePathname: () => "/",
}));
vi.mock("@/providers/runtime-flags", () => ({
  useFlagsRead: () => h.flags.read,
  useHearingWorkspace: () => h.flags.hearingWorkspace,
  useHearingAssistant: () => false,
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
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => ({ hasHearingRecordings: true }),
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
vi.mock("@/components/workspace/transcript/transcript-tab", () => ({
  TranscriptTab: () => <p>the transcript</p>,
}));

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

import { HearingWorkspace } from "@/components/workspace/hearing-workspace";
import { oneDayHearing } from "../../recording/unit/hearing-fixtures";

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

beforeEach(() => {
  h.replace.mockReset();
  h.segments = ["transcript"];
  h.flags = {
    read: false,
    hearingWorkspace: false,
    decisionTab: false,
    dictationEnabled: true,
  };
  h.perms = new Set(["recording.own", "dictation.use"]);
  const fetchMock = vi.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ hearing: oneDayHearing(JOB) }),
  }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.title = "";
});

describe("the flag rules of the workspace route", () => {
  it("before the first read shows the loading status, redirects nothing and asks for nothing", () => {
    render(<HearingWorkspace hearingId={ID} />);
    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.queryByText("the transcript")).toBeNull();
    expect(h.replace).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("with the flag off after the first read, sends a hearing to its old page, by replace", async () => {
    const view = render(<HearingWorkspace hearingId={ID} />);
    h.flags = { ...h.flags, read: true, hearingWorkspace: false };
    view.rerender(<HearingWorkspace hearingId={ID} />);
    expect(h.replace).toHaveBeenCalledTimes(1);
    expect(h.replace).toHaveBeenCalledWith(`/recording/jobs/${ID}`);
    // Not the page, and no fetch: the old page loads its own.
    expect(screen.queryByText("the transcript")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("sends the live draft to /record", () => {
    h.flags = { ...h.flags, read: true, hearingWorkspace: false };
    render(<HearingWorkspace hearingId="current" />);
    expect(h.replace).toHaveBeenCalledWith("/record");
  });

  it("with the flag on after the first read, stays and shows the hearing", async () => {
    const view = render(<HearingWorkspace hearingId={ID} />);
    h.flags = { ...h.flags, read: true, hearingWorkspace: true };
    view.rerender(<HearingWorkspace hearingId={ID} />);
    expect(await screen.findByText("the transcript")).toBeTruthy();
    expect(h.replace).not.toHaveBeenCalled();
  });

  it("does nothing when the flag flips off after the page has loaded", async () => {
    h.flags = { ...h.flags, read: true, hearingWorkspace: true };
    const view = render(<HearingWorkspace hearingId={ID} />);
    expect(await screen.findByText("the transcript")).toBeTruthy();
    h.flags = { ...h.flags, hearingWorkspace: false };
    view.rerender(<HearingWorkspace hearingId={ID} />);
    expect(screen.getByText("the transcript")).toBeTruthy();
    expect(h.replace).not.toHaveBeenCalled();
  });

  it("does not put a page that was sent away back when the flag flips on", () => {
    h.flags = { ...h.flags, read: true, hearingWorkspace: false };
    const view = render(<HearingWorkspace hearingId={ID} />);
    expect(h.replace).toHaveBeenCalledTimes(1);
    h.flags = { ...h.flags, hearingWorkspace: true };
    view.rerender(<HearingWorkspace hearingId={ID} />);
    expect(screen.queryByText("the transcript")).toBeNull();
    expect(h.replace).toHaveBeenCalledTimes(1);
  });

  it("after a failed read the flag is the deploy default: off is the old page (the provider reports the read as finished)", () => {
    // flagsRead is true after a failed read too; hearingWorkspace is then the deploy default.
    h.flags = { ...h.flags, read: true, hearingWorkspace: false };
    render(<HearingWorkspace hearingId={ID} />);
    expect(h.replace).toHaveBeenCalledWith(`/recording/jobs/${ID}`);
  });

  it("does not move on when dictation is switched off after load: the tabs stay", async () => {
    h.flags = { ...h.flags, read: true, hearingWorkspace: true };
    h.segments = ["notes"];
    const view = render(<HearingWorkspace hearingId="current" />);
    expect(
      screen.getByRole("link", { name: "Notes" }).getAttribute("aria-current")
    ).toBe("page");
    h.flags = { ...h.flags, dictationEnabled: false };
    await act(async () =>
      view.rerender(<HearingWorkspace hearingId="current" />)
    );
    expect(
      screen.getByRole("link", { name: "Notes" }).getAttribute("aria-current")
    ).toBe("page");
    expect(screen.getByRole("link", { name: "Details" })).toBeTruthy();
    expect(h.replace).not.toHaveBeenCalled();
  });
});
