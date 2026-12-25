import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-556: the tribunal a hearing's page names is the jurisdiction the hearing is in. Uploads used
// to save "First-tier Tribunal — Immigration and Asylum Chamber" in every jurisdiction, so what is
// stored cannot be shown as it is.

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/providers/runtime-flags", () => ({
  useMultiDayHearings: () => false,
  useTranscriptExport: () => false,
  useTranscriptAnnouncements: () => false,
  useRedesignFlag: () => false,
  useHearingAssistant: () => false,
}));
vi.mock("@/providers/feedback", () => ({ useFeedbackAbout: vi.fn() }));
vi.mock("@/providers/access", async () =>
  (await import("../../access-helpers")).mockAccessModule(() => ME.judge)
);
let code: "IAC" | "ET";
vi.mock("@/providers/jurisdiction", async () =>
  (await import("../../jurisdiction-helpers")).mockJurisdictionModule(
    () => code
  )
);

import { HearingDetailView } from "@/components/recording/transcript/hearing-detail-view";
import { WorkspaceExtrasProvider } from "@/components/workspace/extras-context";
import { HearingWorkspaceProvider } from "@/components/workspace/workspace-context";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import type { HearingRecord } from "@/lib/hearings/records-api";
import { IAC_TRIBUNAL, tribunalName } from "@/lib/recording/tribunal";
import type { TranscriptionJob } from "@/lib/recording/types";
import { ME } from "../../access-helpers";
import { oneDayHearing } from "../../recording/unit/hearing-fixtures";

const hearing = (tribunal: string) =>
  oneDayHearing({
    id: "day-1",
    caseReference: "2512345/2026",
    tribunal,
    audioFileName: "day-1.mp3",
    uploadedAt: "2026-11-10T09:00:00Z",
    status: "PROCESSING",
  } as TranscriptionJob);

const inWorkspace = (tribunal: string) => {
  render(
    <HearingWorkspaceProvider
      hearingId="day-1"
      initialHearing={hearing(tribunal)}
    >
      <WorkspaceExtrasProvider>
        <WorkspaceHeader
          hearingId="day-1"
          subject="recording"
          tab="transcript"
          decisionTab={false}
        />
      </WorkspaceExtrasProvider>
    </HearingWorkspaceProvider>
  );
  return within(screen.getByRole("list", { name: "Hearing summary" }));
};
const inOldPage = (tribunal: string) => {
  render(<HearingDetailView initialHearing={hearing(tribunal)} />);
  return screen;
};

beforeEach(() => {
  code = "ET";
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({}),
    })
  );
});

describe.each([
  ["the workspace header", inWorkspace],
  ["the hearing page of today's app", inOldPage],
])("the tribunal named by %s", (_name, open) => {
  it.each([
    ["the fixed name saved by an earlier upload", IAC_TRIBUNAL],
    ["no name saved", ""],
  ])("is the hearing's jurisdiction, with %s", (_what, stored) => {
    const page = open(stored);
    expect(page.getByText("Employment Tribunal")).toBeTruthy();
    expect(page.queryByText(/Immigration/)).toBeNull();
  });

  it.each([
    IAC_TRIBUNAL,
    "",
  ])("is the full name as before in the IAC (saved: %j)", (stored) => {
    code = "IAC";
    expect(open(stored).getByText(IAC_TRIBUNAL)).toBeTruthy();
  });
});

describe("a hearing with no recording yet", () => {
  const RECORD: HearingRecord = {
    hearing_id: "6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f",
    case_reference: "2512345/2026",
    hearing_date: "2026-12-09",
    template: null,
    template_state: null,
    durable: true,
    day_count: 0,
    dictation_ids: [],
    has_workspace: false,
  };
  const open = (record: HearingRecord | null) => {
    const id = record?.hearing_id ?? "current";
    render(
      <HearingWorkspaceProvider
        hearingId={id}
        initialHearing={null}
        initialRecord={record}
      >
        <WorkspaceExtrasProvider>
          <WorkspaceHeader
            hearingId={id}
            subject={record ? "hearing" : "current"}
            tab="notes"
            decisionTab={false}
          />
        </WorkspaceExtrasProvider>
      </HearingWorkspaceProvider>
    );
    return within(screen.getByRole("list", { name: "Hearing summary" }));
  };

  it.each([
    ["ET", "Employment Tribunal"],
    ["IAC", IAC_TRIBUNAL],
  ] as const)("made by New hearing in %s names its tribunal", (where, name) => {
    code = where;
    expect(open(RECORD).getByText(name)).toBeTruthy();
  });

  it("is named for the live dictation as well", () => {
    expect(open(null).getByText("Employment Tribunal")).toBeTruthy();
  });
});

describe("tribunalName", () => {
  it("keeps a name that is not the fixed one", () => {
    expect(
      tribunalName("Taylor House", { code: "ET", name: "Employment Tribunal" })
    ).toBe("Taylor House");
  });

  it("names nothing when nothing is saved and the jurisdiction is not known", () => {
    expect(tribunalName("", null)).toBeNull();
    expect(tribunalName(undefined, undefined)).toBeNull();
  });
});
