import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "./dom-matchers";

// DIAAT-556 (workspace-4, S-3.2, D41): "Change case reference" under the header's title. The
// parity cases are those of tests/recording/unit/components/hearing-detail-view-case-reference
// .test.tsx, retargeted to the header; Escape and the History read are new.

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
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
vi.mock("@/providers/runtime-flags", () => ({
  useMultiDayHearings: () => false,
  useTranscriptExport: () => false,
  useRedesignFlag: () => false,
}));
const feedbackAbout = vi.hoisted(() => vi.fn());
vi.mock("@/providers/feedback", () => ({ useFeedbackAbout: feedbackAbout }));
let persona: MeResponse;
vi.mock("@/providers/access", async () =>
  (await import("../../access-helpers")).mockAccessModule(() => persona)
);

import { RecordingHistory } from "@/components/recording/transcript/recording-history";
import { WorkspaceExtrasProvider } from "@/components/workspace/extras-context";
import {
  HearingWorkspaceProvider,
  useWorkspace,
} from "@/components/workspace/workspace-context";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import type { MeResponse } from "@/lib/access/types";
import type { JobStatus, TranscriptionJob } from "@/lib/recording/types";
import { ME } from "../../access-helpers";
import {
  hearingOf,
  oneDayHearing,
} from "../../recording/unit/hearing-fixtures";

function job(id: string, status: JobStatus = "COMPLETED"): TranscriptionJob {
  return {
    id,
    caseReference: "PA/00001/2026",
    tribunal: "First-tier Tribunal",
    audioFileName: `${id}.mp3`,
    uploadedAt: "2026-11-10T09:00:00Z",
    status,
  };
}

const answer = (caseReference: string) => ({
  ok: true,
  status: 200,
  json: () => Promise.resolve({ hearing: { id: "day-1", caseReference } }),
});

const refused = {
  ok: false,
  status: 502,
  json: () =>
    Promise.resolve({
      error: "The case reference could not be changed. Try again.",
    }),
};

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  persona = ME.judge;
  feedbackAbout.mockReset();
  fetchMock = vi.fn().mockResolvedValue(answer("PA/12345/2026"));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A stand-in for the History drawer (workspace-8): the live audit table, read again on each change. */
function HistoryStandIn() {
  const workspace = useWorkspace();
  return (
    <RecordingHistory
      hearingId={workspace?.hearingId ?? ""}
      revision={workspace?.historyRevision}
    />
  );
}

function renderHeader(
  hearing = oneDayHearing(job("day-1")),
  { subject = "recording" as "recording" | "current" } = {}
) {
  const onKeyDown = vi.fn();
  const view = render(
    <div onKeyDown={onKeyDown}>
      <HearingWorkspaceProvider
        hearingId={subject === "current" ? "current" : hearing.id}
        initialHearing={subject === "current" ? null : hearing}
      >
        <WorkspaceExtrasProvider>
          <WorkspaceHeader
            hearingId={subject === "current" ? "current" : hearing.id}
            subject={subject}
            tab="transcript"
            decisionTab={false}
          />
          <button type="button">Elsewhere</button>
          <HistoryStandIn />
        </WorkspaceExtrasProvider>
      </HearingWorkspaceProvider>
    </div>
  );
  return { ...view, onKeyDown };
}

const title = () => screen.getByRole("heading", { level: 1 });
const opener = () =>
  screen.getByRole("button", { name: "Change case reference" });
const field = () => screen.getByLabelText("Case reference") as HTMLInputElement;
const patches = () =>
  fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH");

describe("Change case reference in the workspace header", () => {
  it("sits in the header under the title, before the hearing summary", () => {
    renderHeader();
    const header = document.querySelector('[data-slot="workspace-header"]');
    expect(header).not.toBeNull();
    const control = within(header as HTMLElement).getByRole("button", {
      name: "Change case reference",
    });
    expect(
      title().compareDocumentPosition(control) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    const summary = screen.getByRole("list", { name: "Hearing summary" });
    expect(
      control.compareDocumentPosition(summary) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("is not offered for the live dictation, which has no stored case reference in 2a", () => {
    renderHeader(undefined, { subject: "current" });
    expect(
      screen.queryByRole("button", { name: "Change case reference" })
    ).toBeNull();
  });

  it.each([
    ["a recording with a transcript", oneDayHearing(job("day-1"))],
    [
      "a recording still being transcribed",
      oneDayHearing(job("day-1", "PROCESSING")),
    ],
    ["a hearing of several days", hearingOf([job("day-1"), job("day-2")])],
  ])("changes it for %s, then gives the cursor back to the button", async (_label, hearing) => {
    const user = userEvent.setup();
    renderHeader(hearing);

    expect(title().textContent).toBe("PA/00001/2026");
    await user.click(opener());
    expect(document.activeElement).toBe(field());
    expect(field().value).toBe("PA/00001/2026");
    await user.clear(field());
    await user.type(field(), " PA/12345/2026 ");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(title().textContent).toBe("PA/12345/2026"));
    const [[url, init]] = patches() as [
      [string, RequestInit & { body: string }],
    ];
    expect(url).toBe("/api/hearings/day-1/case-reference");
    expect(JSON.parse(init.body)).toEqual({ caseReference: "PA/12345/2026" });
    expect(document.activeElement).toBe(opener());
  });

  it("updates the breadcrumb and the feedback form's label with the title", async () => {
    const user = userEvent.setup();
    renderHeader();

    await user.click(opener());
    await user.clear(field());
    await user.type(field(), "PA/12345/2026");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(title().textContent).toBe("PA/12345/2026"));
    const breadcrumb = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(breadcrumb.querySelector('[aria-current="page"]')).toHaveTextContent(
      "PA/12345/2026"
    );
    expect(feedbackAbout).toHaveBeenLastCalledWith({
      hearingId: "day-1",
      dayId: "day-1",
      label: "PA/12345/2026, 10 November 2026",
    });
  });

  it("names the field and the buttons as the old page does", async () => {
    const user = userEvent.setup();
    renderHeader();
    await user.click(opener());
    expect(field().type).toBe("text");
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
  });

  it("checks the reference before sending it", async () => {
    const user = userEvent.setup();
    renderHeader();

    await user.click(opener());
    await user.clear(field());
    await user.click(screen.getByRole("button", { name: "Save" }));

    const error = screen.getByRole("alert");
    expect(error.textContent).toBe("Enter a case reference");
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(field().getAttribute("aria-describedby")).toBe(error.id);
    expect(document.activeElement).toBe(field());
    expect(patches()).toHaveLength(0);
  });

  it.each([
    [
      "too long",
      "x".repeat(201),
      "Case reference must be 200 characters or fewer",
    ],
    [
      "not on one line",
      "PA/1\t/2026",
      "Case reference must be one line of text, without tabs or hidden characters",
    ],
  ])("says why a reference that is %s is refused", async (_label, typed, message) => {
    const user = userEvent.setup();
    renderHeader();

    await user.click(opener());
    await user.clear(field());
    await user.click(field());
    await user.paste(typed);
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(screen.getByRole("alert").textContent).toBe(message);
    expect(patches()).toHaveLength(0);
  });

  it("puts the same message up again as a new alert, so that it is read out again", async () => {
    const user = userEvent.setup();
    renderHeader();

    await user.click(opener());
    await user.clear(field());
    await user.keyboard("{Enter}");
    const first = screen.getByRole("alert");
    await user.keyboard("{Enter}");

    const again = screen.getByRole("alert");
    expect(again.textContent).toBe("Enter a case reference");
    expect(again).not.toBe(first);
  });

  it("disables the field and says Saving… while it saves", async () => {
    let answerNow: ((value: unknown) => void) | undefined;
    fetchMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          answerNow = resolve;
        })
    );
    const user = userEvent.setup();
    renderHeader();

    await user.click(opener());
    await user.clear(field());
    await user.type(field(), "PA/22222/2026");
    await user.keyboard("{Enter}");

    expect(field().disabled).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Saving…" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    await act(async () => answerNow?.(answer("PA/22222/2026")));
    await waitFor(() => expect(title().textContent).toBe("PA/22222/2026"));
  });

  it.each([
    ["changed", answer("PA/22222/2026")],
    ["not changed", refused],
  ])("leaves the cursor where the judge moved it while it was being %s", async (_label, reply) => {
    let answerNow: ((value: unknown) => void) | undefined;
    fetchMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          answerNow = resolve;
        })
    );
    const user = userEvent.setup();
    renderHeader();

    await user.click(opener());
    await user.clear(field());
    await user.type(field(), "PA/22222/2026");
    await user.keyboard("{Enter}");
    const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
    await user.click(elsewhere);
    await act(async () => answerNow?.(reply));

    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Saving…" })).toBeNull()
    );
    expect(document.activeElement).toBe(elsewhere);
  });

  it("says why it was not changed, and keeps what was typed", async () => {
    fetchMock.mockResolvedValue(refused);
    const user = userEvent.setup();
    renderHeader();

    await user.click(opener());
    await user.clear(field());
    await user.type(field(), "PA/12345/2026");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "The case reference could not be changed. Try again."
    );
    expect(field().value).toBe("PA/12345/2026");
    await waitFor(() => expect(document.activeElement).toBe(field()));
    expect(title().textContent).toBe("PA/00001/2026");
  });

  it("says it could not be changed when the network fails", async () => {
    fetchMock.mockRejectedValue(new TypeError("offline"));
    const user = userEvent.setup();
    renderHeader();

    await user.click(opener());
    await user.clear(field());
    await user.type(field(), "PA/12345/2026");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(title().textContent).toBe("PA/00001/2026");
  });

  it("puts nothing back and sends nothing on Cancel", async () => {
    const user = userEvent.setup();
    renderHeader();

    await user.click(opener());
    await user.type(field(), " more");
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(title().textContent).toBe("PA/00001/2026");
    expect(document.activeElement).toBe(opener());
    expect(patches()).toHaveLength(0);
    await user.click(opener());
    expect(field().value).toBe("PA/00001/2026");
  });

  it("saves on Enter", async () => {
    const user = userEvent.setup();
    renderHeader();

    await user.click(opener());
    await user.clear(field());
    await user.type(field(), "PA/12345/2026{Enter}");

    await waitFor(() => expect(title().textContent).toBe("PA/12345/2026"));
    expect(patches()).toHaveLength(1);
  });
});

describe("Escape in the workspace's Change case reference", () => {
  it("cancels, sends nothing, drops what was typed and returns focus to the Change button", async () => {
    const user = userEvent.setup();
    renderHeader();

    await user.click(opener());
    await user.type(field(), " more");
    await user.keyboard("{Escape}");

    expect(screen.queryByLabelText("Case reference")).toBeNull();
    expect(document.activeElement).toBe(opener());
    expect(patches()).toHaveLength(0);
    expect(title().textContent).toBe("PA/00001/2026");
    await user.click(opener());
    expect(field().value).toBe("PA/00001/2026");
  });

  it("cancels from the Save button too, and clears an error", async () => {
    const user = userEvent.setup();
    renderHeader();

    await user.click(opener());
    await user.clear(field());
    await user.keyboard("{Enter}");
    expect(screen.getByRole("alert")).toBeTruthy();
    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Save" })
    );
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(opener());
  });

  it("is kept from the page around the header, so an open drawer or menu does not also close", async () => {
    const user = userEvent.setup();
    const { onKeyDown } = renderHeader();

    await user.click(opener());
    onKeyDown.mockClear();
    await user.keyboard("{Escape}");

    expect(onKeyDown).not.toHaveBeenCalled();
  });

  it("does nothing while the reference is being saved", async () => {
    let answerNow: ((value: unknown) => void) | undefined;
    fetchMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          answerNow = resolve;
        })
    );
    const user = userEvent.setup();
    renderHeader();

    await user.click(opener());
    await user.clear(field());
    await user.type(field(), "PA/22222/2026{Enter}");
    await user.keyboard("{Escape}");

    expect(field().disabled).toBe(true);
    await act(async () => answerNow?.(answer("PA/22222/2026")));
    await waitFor(() => expect(title().textContent).toBe("PA/22222/2026"));
    expect(document.activeElement).toBe(opener());
  });

  it("gives the opener a target of at least 24 px (class check; jsdom has no layout)", () => {
    renderHeader();
    expect(opener().className).toContain("min-h-6");
  });
});

describe("the change is recorded in the hearing's history", () => {
  function historyPage(items: Record<string, unknown>[]) {
    return {
      ok: true,
      status: 200,
      json: () => Promise.resolve({ items, total: items.length }),
    };
  }
  const row = (id: string, action: string, kind?: string) => ({
    id,
    timestamp: "2026-11-05T10:30:00Z",
    action,
    kind,
    actor_label: "A. Judge",
    actor_role: "Judge",
    outcome: "success",
    job_id: "day-1",
  });

  it("shows 'Case reference changed' in the audit table after a save, without reopening it", async () => {
    let rows = [row("a1", "transcript.view")];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        rows = [row("a2", "hearing.edit", "case_reference"), ...rows];
        return Promise.resolve(answer("PA/12345/2026"));
      }
      if (String(url).includes("/api/hearings/day-1/history")) {
        return Promise.resolve(historyPage(rows));
      }
      return Promise.resolve({ ok: true, status: 200, json: () => ({}) });
    });
    const user = userEvent.setup();
    renderHeader();

    await user.click(screen.getByRole("button", { name: /History/ }));
    await screen.findByRole("table");
    expect(screen.queryByText("Case reference changed")).toBeNull();

    await user.click(opener());
    await user.clear(field());
    await user.type(field(), "PA/12345/2026");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Case reference changed")).toBeTruthy();
    expect(
      fetchMock.mock.calls.filter(([url]) =>
        String(url).includes("/api/hearings/day-1/history")
      ).length
    ).toBeGreaterThanOrEqual(2);
  });

  it("reads the history again when the API refused the change too, as it records that", async () => {
    let rows = [row("a1", "transcript.view")];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        rows = [row("a2", "hearing.edit", "case_reference"), ...rows];
        return Promise.resolve(refused);
      }
      if (String(url).includes("/history")) {
        return Promise.resolve(historyPage(rows));
      }
      return Promise.resolve({ ok: true, status: 200, json: () => ({}) });
    });
    const user = userEvent.setup();
    renderHeader();

    await user.click(screen.getByRole("button", { name: /History/ }));
    await screen.findByRole("table");
    await user.click(opener());
    await user.clear(field());
    await user.type(field(), "PA/12345/2026");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Case reference changed")).toBeTruthy();
    expect(title().textContent).toBe("PA/00001/2026");
  });
});
