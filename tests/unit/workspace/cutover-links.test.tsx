import { render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { JobsTable } from "@/components/recording/jobs-table/jobs-table";
import {
  dictationHrefFor,
  hearingHrefFor,
  useDictationHref,
  useHearingHref,
} from "@/hooks/use-hearing-href";
import {
  DICTATION_HREF,
  isDictationPathActive,
  isHearingRecordingsPathActive,
} from "@/lib/navigation";
import { MOCK_JOBS } from "@/lib/recording/mock-data";
import { hearingPath, jobPath } from "@/lib/recording/routes";
import { navItemsFor } from "@/lib/shell/nav";

// DIAAT-556, 556 deep links, D18 (workspace-23-cutover-links): the link helper, the hook that
// follows `hearing_workspace`, the single place the dictation address changes, and the nav's
// current-item test on the workspace's addresses (AC-X9).

const h = vi.hoisted(() => ({ workspace: false, push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: h.push }) }));
vi.mock("@/providers/runtime-flags", () => ({
  useHearingWorkspace: () => h.workspace,
  useFlagsRead: () => true,
}));

beforeEach(() => {
  h.workspace = false;
  h.push.mockClear();
});

describe("hearingPath and jobPath", () => {
  it("hearingPath is the workspace address, the transcript unless a tab is named", () => {
    expect(hearingPath("abc-1")).toBe("/hearing/abc-1/transcript");
    expect(hearingPath("abc-1", "details")).toBe("/hearing/abc-1/details");
    expect(hearingPath("abc-1", "notes")).toBe("/hearing/abc-1/notes");
  });

  it("encodes the id once", () => {
    expect(hearingPath("a b")).toBe("/hearing/a%20b/transcript");
  });

  it("jobPath stays the old page whatever the flag says (it is where the workspace sends a visitor with the flag off)", () => {
    h.workspace = true;
    expect(jobPath("abc-1")).toBe("/recording/jobs/abc-1");
  });
});

describe("hearingHrefFor and dictationHrefFor", () => {
  it("are the old addresses with the flag off", () => {
    expect(hearingHrefFor(false, "abc-1")).toBe("/recording/jobs/abc-1");
    expect(hearingHrefFor(false, "abc-1", "details")).toBe(
      "/recording/jobs/abc-1"
    );
    expect(dictationHrefFor(false)).toBe(DICTATION_HREF);
    expect(dictationHrefFor(false)).toBe("/record?mode=mic");
  });

  it("are the workspace's with it on", () => {
    expect(hearingHrefFor(true, "abc-1")).toBe("/hearing/abc-1/transcript");
    expect(hearingHrefFor(true, "abc-1", "details")).toBe(
      "/hearing/abc-1/details"
    );
    expect(dictationHrefFor(true)).toBe("/hearing/current/notes");
  });
});

describe("useHearingHref and useDictationHref", () => {
  it("follow the flag", () => {
    const { result, rerender } = renderHook(() => ({
      href: useHearingHref(),
      dictate: useDictationHref(),
    }));
    expect(result.current.href("x")).toBe("/recording/jobs/x");
    expect(result.current.dictate).toBe("/record?mode=mic");

    h.workspace = true;
    rerender();
    expect(result.current.href("x")).toBe("/hearing/x/transcript");
    expect(result.current.dictate).toBe("/hearing/current/notes");
  });
});

describe("the links that use them", () => {
  it("the upload message's link to an arrived recording", async () => {
    const { UploadMessage } = await import(
      "@/components/recording/audio-upload/upload-message"
    );
    const outcome = {
      state: "arrived",
      job: { id: "job-9" },
    } as unknown as Parameters<typeof UploadMessage>[0]["outcome"];
    const draw = () =>
      render(
        <UploadMessage
          outcome={outcome}
          headingRef={{ current: null }}
          onRetry={() => undefined}
          onDismiss={() => undefined}
        />
      );

    const off = draw();
    expect(
      screen
        .getByRole("link", { name: "Open the recording" })
        .getAttribute("href")
    ).toBe("/recording/jobs/job-9");
    off.unmount();

    h.workspace = true;
    draw();
    expect(
      screen
        .getByRole("link", { name: "Open the recording" })
        .getAttribute("href")
    ).toBe("/hearing/job-9/transcript");
  });
});

describe("the jobs table's links", () => {
  const job = { ...MOCK_JOBS[0], status: "COMPLETED" as const };

  it("with the flag off: the link and the row click go to the old page", async () => {
    render(<JobsTable jobs={[job]} />);
    expect(
      screen
        .getByRole("link", { name: /view transcript/i })
        .getAttribute("href")
    ).toBe(`/recording/jobs/${job.id}`);
    await userEvent.click(screen.getByText(job.caseReference));
    expect(h.push).toHaveBeenCalledTimes(1);
    expect(h.push).toHaveBeenCalledWith(`/recording/jobs/${job.id}`);
  });

  it("with the flag on: the link and the row click go to the workspace's transcript", async () => {
    h.workspace = true;
    render(<JobsTable jobs={[job]} />);
    expect(
      screen
        .getByRole("link", { name: /view transcript/i })
        .getAttribute("href")
    ).toBe(`/hearing/${job.id}/transcript`);
    await userEvent.click(screen.getByText(job.caseReference));
    expect(h.push).toHaveBeenCalledTimes(1);
    expect(h.push).toHaveBeenCalledWith(`/hearing/${job.id}/transcript`);
  });
});

describe("the nav marks the workspace's addresses as current (AC-X9)", () => {
  it("Dictation: /record and /hearing/current/..., not a recording's workspace", () => {
    expect(isDictationPathActive("/record")).toBe(true);
    expect(isDictationPathActive("/hearing/current")).toBe(true);
    expect(isDictationPathActive("/hearing/current/notes")).toBe(true);
    expect(isDictationPathActive("/hearing/current/notes/Facts")).toBe(true);
    expect(isDictationPathActive("/hearing/abc-1/transcript")).toBe(false);
    expect(isDictationPathActive("/hearing/currently/notes")).toBe(false);
    expect(isDictationPathActive("/recording")).toBe(false);
    expect(isDictationPathActive(null)).toBe(false);
  });

  it("Hearing recordings: /recording and any /hearing/<id>/..., not current", () => {
    expect(isHearingRecordingsPathActive("/recording")).toBe(true);
    expect(isHearingRecordingsPathActive("/recording/jobs/abc")).toBe(true);
    expect(isHearingRecordingsPathActive("/hearing/abc-1/transcript")).toBe(
      true
    );
    expect(isHearingRecordingsPathActive("/hearing/abc-1")).toBe(true);
    expect(isHearingRecordingsPathActive("/hearing/current/notes")).toBe(false);
    // `/hearings` (the list) is another area's page, and `/record` is Dictation's.
    expect(isHearingRecordingsPathActive("/hearings")).toBe(false);
    expect(isHearingRecordingsPathActive("/record")).toBe(false);
    expect(isHearingRecordingsPathActive(null)).toBe(false);
  });

  it("the shell's nav model (redesign_hearings off) uses them", () => {
    const items = navItemsFor({
      can: () => true,
      dictationEnabled: true,
      hasHearingRecordings: true,
      recordingsLabel: "Hearing recordings",
      flag: () => false,
    });
    const decisions = items.find((item) => item.id === "decisions");
    const recordings = items.find((item) => item.id === "recordings");
    expect(decisions?.matches("/hearing/current/notes")).toBe(true);
    expect(decisions?.matches("/hearing/abc-1/transcript")).toBe(false);
    expect(recordings?.matches("/hearing/abc-1/transcript")).toBe(true);
    expect(recordings?.matches("/hearing/current/notes")).toBe(false);
  });
});
