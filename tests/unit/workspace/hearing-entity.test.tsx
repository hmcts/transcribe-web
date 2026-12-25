import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-554, DIAAT-556, D30, D41 (workspace-26): the workspace opens a hearing entity from
// `hearing_records`: its record, then its recording when it has one. Transcript, Notes and Details
// always show; the Notes and Details data source is the hearing's; the case reference is the
// stored one. Without `hearing_records` it is the Phase 2a workspace (tabs.test.ts holds the table
// of both; hearing-workspace.test.tsx the 2a screens).

const h = vi.hoisted(() => ({
  replace: vi.fn(),
  segments: ["notes"] as string[],
  flags: {
    read: true,
    hearingWorkspace: true,
    hearingRecords: true,
    decisionTab: false,
    dictationEnabled: true,
  },
  perms: new Set<string>(["recording.own", "dictation.use"]),
  hasHearingRecordings: true,
}));

vi.mock("@/lib/environment", () => ({
  isLocalDevelopment: () => true,
  isLocalhostRuntime: () => true,
  shouldPrepopulateLocalDemoData: () => false,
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
  useHearingAssistant: () => false,
  useDecisionTab: () => h.flags.decisionTab,
  useDictationEnabled: () => h.flags.dictationEnabled,
  useMultiDayHearings: () => false,
  useTranscriptExport: () => false,
  useRedesignFlag: (name: string) =>
    name === "hearing_records" ? h.flags.hearingRecords : false,
}));
vi.mock("@/providers/access", () => ({
  useAccess: () => ({
    can: (permission: string) => h.perms.has(permission),
    active: null,
  }),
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
// The live dictation is the next suites' concern: here it is a marker that records what the shell
// hands it, and draws its children as the real one does.
vi.mock("@/components/workspace/dictation/dictation-workspace", () => ({
  DictationWorkspace: (props: {
    layout: string;
    tab: string;
    children?: React.ReactNode;
  }) => (
    <div data-slot="dictation" data-tab={props.tab}>
      {props.children}
    </div>
  ),
}));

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
const RECORD = {
  hearing_id: ID,
  case_reference: "PA/05217/2025",
  hearing_date: "2026-12-09",
  template: null,
  template_state: null,
  durable: true,
  day_count: 0,
  dictation_ids: [],
  has_workspace: false,
};

let fetchMock: ReturnType<typeof vi.fn>;
let record: Record<string, unknown>;
let recordStatus: number;
let hearing: unknown;
let patchReply: { status: number; body: unknown };

function respond(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => "application/json" },
    json: async () => body,
  };
}

beforeEach(() => {
  h.replace.mockReset();
  h.segments = ["notes"];
  h.flags = {
    read: true,
    hearingWorkspace: true,
    hearingRecords: true,
    decisionTab: false,
    dictationEnabled: true,
  };
  h.perms = new Set(["recording.own", "dictation.use"]);
  h.hasHearingRecordings = true;
  record = { ...RECORD };
  recordStatus = 200;
  hearing = oneDayHearing(JOB);
  patchReply = { status: 200, body: null };
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/history")) {
      return respond(200, {
        items: [
          {
            id: "a1",
            timestamp: "2026-12-09T10:00:00Z",
            actor_label: "Judge Example",
            actor_role: "judge",
            action: "hearing.edit",
            kind: "case_reference",
            outcome: "success",
            job_id: null,
          },
        ],
        total: 1,
      });
    }
    if (url.includes("/api/hearings/")) {
      return respond(200, { hearing });
    }
    if (url.includes("/hearing-records/")) {
      if (init?.method === "PATCH") {
        return respond(
          patchReply.status,
          patchReply.body ?? {
            ...record,
            case_reference: JSON.parse(String(init.body)).case_reference,
          }
        );
      }
      return recordStatus === 200
        ? respond(200, record)
        : respond(recordStatus, { detail: "Hearing not found" });
    }
    throw new Error(`unexpected ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  document.title = "Before";
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

const tabNames = () =>
  Array.from(
    screen
      .getByRole("navigation", { name: "Parts of this hearing" })
      .querySelectorAll("a"),
    (a) => a.textContent
  );

describe("HearingWorkspace on a hearing entity (hearing_records on)", () => {
  it("shows Transcript, Notes and Details for a hearing with no recording", async () => {
    render(<HearingWorkspace hearingId={ID} />);
    await screen.findByRole("navigation", { name: "Parts of this hearing" });
    expect(tabNames()).toEqual(["Transcript", "Notes", "Details"]);
  });

  it("opens a hearing with no recording on Notes, by replace, when the address names no tab", async () => {
    h.segments = [];
    render(<HearingWorkspace hearingId={ID} />);
    await waitFor(() =>
      expect(h.replace).toHaveBeenCalledWith(`/hearing/${ID}/notes`)
    );
    expect(h.replace).toHaveBeenCalledTimes(1);
  });

  it("opens a hearing whose recording is transcribed on Transcript", async () => {
    record = { ...RECORD, day_count: 1 };
    h.segments = [];
    render(<HearingWorkspace hearingId={ID} />);
    await waitFor(() =>
      expect(h.replace).toHaveBeenCalledWith(`/hearing/${ID}/transcript`)
    );
  });

  it("reads the hearing's record, then no recording when it has no days", async () => {
    render(<HearingWorkspace hearingId={ID} />);
    await screen.findByRole("navigation", { name: "Parts of this hearing" });
    const urls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(urls).toHaveLength(1);
    expect(urls[0]).toMatch(new RegExp(`/hearing-records/${ID}$`));
    expect(urls.some((url) => url.includes("/api/hearings/"))).toBe(false);
  });

  it("draws Notes and Details through the one dictation above the tabs, which is also on Transcript", async () => {
    render(<HearingWorkspace hearingId={ID} />);
    const dictation = await screen.findByText(
      (_, el) => el?.getAttribute("data-slot") === "dictation"
    );
    expect(dictation.getAttribute("data-tab")).toBe("notes");
  });

  it("says there is no recording on Transcript, and offers to add one to this hearing", async () => {
    h.segments = ["transcript"];
    render(<HearingWorkspace hearingId={ID} />);
    expect(
      await screen.findByRole("heading", {
        name: "No recording for this hearing",
      })
    ).toBeTruthy();
    const add = screen.getByRole("link", { name: "Add a recording" });
    expect(add.getAttribute("href")).toContain(`hearing=${ID}`);
  });

  it("reads the recording too when the hearing has days, and shows its transcript", async () => {
    record = { ...RECORD, day_count: 1 };
    h.segments = ["transcript"];
    render(<HearingWorkspace hearingId={ID} />);
    expect(await screen.findByText("transcript of PA/05217/2025")).toBeTruthy();
    expect(tabNames()).toEqual(["Transcript", "Notes", "Details"]);
    expect(
      fetchMock.mock.calls.some((call) =>
        String(call[0]).includes(`/api/hearings/${ID}?transcripts=false`)
      )
    ).toBe(true);
  });

  it("reads the recording on a several-day hearing, and the notes beside it", async () => {
    record = { ...RECORD, day_count: 2 };
    hearing = hearingOf([JOB, { ...JOB, id: "second" }]);
    render(<HearingWorkspace hearingId={ID} />);
    await screen.findByRole("navigation", { name: "Parts of this hearing" });
    expect(tabNames()).toEqual(["Transcript", "Notes", "Details"]);
  });

  it("shows only the tabs a role has: no Notes or Details without dictation", async () => {
    h.perms = new Set(["recording.own"]);
    h.segments = ["transcript"];
    render(<HearingWorkspace hearingId={ID} />);
    await screen.findByRole("heading", {
      name: "No recording for this hearing",
    });
    expect(tabNames()).toEqual(["Transcript"]);
    expect(document.querySelector('[data-slot="dictation"]')).toBeNull();
  });

  it("shows no Notes or Details with dictation switched off", async () => {
    h.flags.dictationEnabled = false;
    h.segments = ["transcript"];
    render(<HearingWorkspace hearingId={ID} />);
    await screen.findByRole("heading", {
      name: "No recording for this hearing",
    });
    expect(tabNames()).toEqual(["Transcript"]);
  });

  it("is not available in your role for a role with neither", () => {
    h.perms = new Set();
    render(<HearingWorkspace hearingId={ID} />);
    expect(
      screen.getByRole("heading", {
        name: "This is not available in your role",
      })
    ).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is not found for a hearing that is not the user's, is in another jurisdiction, or is not there (404): never data", async () => {
    recordStatus = 404;
    render(<HearingWorkspace hearingId={ID} />);
    expect(
      await screen.findByRole("heading", { name: "Hearing not found" })
    ).toBeTruthy();
    expect(
      screen.queryByRole("navigation", { name: "Parts of this hearing" })
    ).toBeNull();
    await waitFor(() =>
      expect(document.title).toBe("Hearing not found – BenchNotes")
    );
  });

  it("says the hearing could not be loaded on a failure, and Try again asks again", async () => {
    recordStatus = 500;
    render(<HearingWorkspace hearingId={ID} />);
    expect(
      await screen.findByRole("heading", {
        name: "This hearing could not be loaded",
      })
    ).toBeTruthy();
    recordStatus = 200;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("navigation", { name: "Parts of this hearing" });
  });

  it("says it could not be loaded when the hearing's recording cannot be read", async () => {
    record = { ...RECORD, day_count: 1 };
    fetchMock.mockImplementation(async (input: RequestInfo | URL) =>
      String(input).includes("/api/hearings/")
        ? respond(500, {})
        : respond(200, record)
    );
    render(<HearingWorkspace hearingId={ID} />);
    expect(
      await screen.findByRole("heading", {
        name: "This hearing could not be loaded",
      })
    ).toBeTruthy();
  });

  it("sets a generic title that never holds the case reference", async () => {
    render(<HearingWorkspace hearingId={ID} />);
    await screen.findByRole("navigation", { name: "Parts of this hearing" });
    await waitFor(() =>
      expect(document.title).toBe("Hearing – Notes – BenchNotes")
    );
    expect(document.title).not.toContain("PA/05217/2025");
  });

  it("is keyed by the hearing: another id asks for its own record", async () => {
    const view = render(<HearingWorkspace hearingId={ID} />);
    await screen.findByRole("navigation", { name: "Parts of this hearing" });
    const other = "7a1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f";
    view.rerender(<HearingWorkspace hearingId={other} />);
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some((call) =>
          String(call[0]).endsWith(`/hearing-records/${other}`)
        )
      ).toBe(true)
    );
  });
});

describe("the header of a hearing entity: one stored case reference (D41)", () => {
  it("is the stored case reference, the date, and Change case reference is offered with no recording", async () => {
    render(<HearingWorkspace hearingId={ID} />);
    await screen.findByRole("navigation", { name: "Parts of this hearing" });
    expect(
      screen.getAllByRole("heading", { level: 1 }).map((el) => el.textContent)
    ).toEqual(["PA/05217/2025"]);
    const summary = screen.getByRole("list", { name: "Hearing summary" });
    expect(within(summary).getByText(/9 December 2026/)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Change case reference" })
    ).toBeTruthy();
  });

  it("saves a changed reference on the hearing record (PATCH), and the title, breadcrumb and page follow", async () => {
    render(<HearingWorkspace hearingId={ID} />);
    await screen.findByRole("navigation", { name: "Parts of this hearing" });
    await userEvent.click(
      screen.getByRole("button", { name: "Change case reference" })
    );
    const input = screen.getByRole("textbox");
    await userEvent.clear(input);
    await userEvent.type(input, "PA/00001/2026");
    await userEvent.click(screen.getByRole("button", { name: /^Save/ }));

    await waitFor(() =>
      expect(
        screen.getAllByRole("heading", { level: 1 }).map((el) => el.textContent)
      ).toEqual(["PA/00001/2026"])
    );
    const patch = fetchMock.mock.calls.find(
      (call) => (call[1] as RequestInit | undefined)?.method === "PATCH"
    );
    expect(String(patch?.[0])).toMatch(new RegExp(`/hearing-records/${ID}$`));
    expect(
      (patch?.[1] as RequestInit).headers as Record<string, string>
    ).toMatchObject({ "Content-Type": "application/octet-stream" });
    expect(JSON.parse(String((patch?.[1] as RequestInit).body))).toEqual({
      case_reference: "PA/00001/2026",
    });
    // The recording-hearing route is not used: the record is the one stored field.
    expect(
      fetchMock.mock.calls.some((call) =>
        String(call[0]).includes("/case-reference")
      )
    ).toBe(false);
  });

  it("says why when the API refuses the change, and keeps the stored reference", async () => {
    patchReply = {
      status: 422,
      body: {
        detail: { code: "x", message: "That case reference is not allowed." },
      },
    };
    render(<HearingWorkspace hearingId={ID} />);
    await screen.findByRole("navigation", { name: "Parts of this hearing" });
    await userEvent.click(
      screen.getByRole("button", { name: "Change case reference" })
    );
    const input = screen.getByRole("textbox");
    await userEvent.clear(input);
    await userEvent.type(input, "bad");
    await userEvent.click(screen.getByRole("button", { name: /^Save/ }));
    expect(
      await screen.findByText("That case reference is not allowed.")
    ).toBeTruthy();
    expect(
      screen.getAllByRole("heading", { level: 1 }).map((el) => el.textContent)
    ).toEqual(["PA/05217/2025"]);
  });

  it("shows the change in History for a hearing with no recording (D41): the history is keyed on the hearing's id", async () => {
    h.perms.add("recording.audit.read");
    render(<HearingWorkspace hearingId={ID} />);
    await screen.findByRole("navigation", { name: "Parts of this hearing" });
    await userEvent.click(
      screen.getByRole("button", { name: "More actions for PA/05217/2025" })
    );
    const menu = await screen.findByRole("menu");
    // No recording: no About, Export or Delete; History is there.
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((el) => el.textContent?.trim())
    ).toEqual(["History"]);
    await userEvent.click(
      within(menu).getByRole("menuitem", { name: "History" })
    );
    const drawer = await screen.findByRole("dialog");
    expect(
      within(drawer).getByRole("heading", { name: "History of this hearing" })
    ).toBeTruthy();
    // No transcript to show changes to; the audit rows are.
    expect(
      within(drawer).queryByRole("heading", {
        name: /Changes to the transcript/,
      })
    ).toBeNull();
    expect(
      await within(drawer).findByRole("heading", { name: "Who did what" })
    ).toBeTruthy();
    expect(await within(drawer).findByText("Judge Example")).toBeTruthy();
    expect(
      fetchMock.mock.calls.some((call) =>
        String(call[0]).includes(`/api/hearings/${ID}/history`)
      )
    ).toBe(true);
  });

  it("offers no History for a hearing with no recording to a role that may not read the audit rows", async () => {
    render(<HearingWorkspace hearingId={ID} />);
    await screen.findByRole("navigation", { name: "Parts of this hearing" });
    expect(
      screen.queryByRole("button", { name: "More actions for PA/05217/2025" })
    ).toBeNull();
  });

  it("shows the Record of hearing step; Details and Notes steps wait for the dictation's own extras (the dictation is a marker here)", async () => {
    render(<HearingWorkspace hearingId={ID} />);
    await screen.findByRole("navigation", { name: "Parts of this hearing" });
    expect(screen.getByText("Record of hearing")).toBeTruthy();
    expect(screen.queryByText("Details (not done)")).toBeNull();
  });
});

describe("HearingWorkspace on a recording hearing (hearing_records off)", () => {
  it("is the Phase 2a workspace: it reads the recording, not a record, and shows Transcript only", async () => {
    h.flags.hearingRecords = false;
    h.segments = ["transcript"];
    render(<HearingWorkspace hearingId={ID} />);
    expect(await screen.findByText("transcript of PA/05217/2025")).toBeTruthy();
    expect(tabNames()).toEqual(["Transcript"]);
    expect(
      fetchMock.mock.calls.some((call) =>
        String(call[0]).includes("/hearing-records")
      )
    ).toBe(false);
  });
});
