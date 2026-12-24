import { act, render, renderHook, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  useProvideWorkspaceExtras,
  useWorkspaceExtras,
  WorkspaceExtrasProvider,
} from "@/components/workspace/extras-context";
import {
  HearingWorkspaceProvider,
  useSharedOrOwnHearingState,
  useWorkspace,
} from "@/components/workspace/workspace-context";
import type { TranscriptionJob } from "@/lib/recording/types";
import { hearingOf } from "../../recording/unit/hearing-fixtures";

const JOB: TranscriptionJob = {
  id: "job-1",
  caseReference: "PA/05217/2025",
  tribunal: "First-tier Tribunal",
  audioFileName: "hearing.wav",
  status: "PROCESSING",
  progressPercent: 10,
  uploadedAt: "2026-01-15T10:00:00Z",
};

describe("HearingWorkspaceProvider", () => {
  it("holds the hearing as first loaded, and applyJob updates the day and marks a finished one loaded", () => {
    const initial = hearingOf([JOB]);
    const { result } = renderHook(() => useWorkspace(), {
      wrapper: ({ children }) => (
        <HearingWorkspaceProvider hearingId="job-1" initialHearing={initial}>
          {children}
        </HearingWorkspaceProvider>
      ),
    });
    expect(result.current?.hearingId).toBe("job-1");
    expect(result.current?.hearing).toBe(initial);
    expect(result.current?.state?.loadedDayIds.size).toBe(0);

    act(() => result.current?.state?.applyJob({ ...JOB, progressPercent: 60 }));
    expect(result.current?.hearing?.days[0].progressPercent).toBe(60);
    expect(result.current?.state?.loadedDayIds.size).toBe(0);

    act(() =>
      result.current?.state?.applyJob({
        ...JOB,
        status: "COMPLETED",
        progressPercent: 100,
        segments: [],
      })
    );
    expect(result.current?.hearing?.days[0].status).toBe("COMPLETED");
    expect([...(result.current?.state?.loadedDayIds ?? [])]).toEqual(["job-1"]);
    expect(result.current?.state?.hearingRef.current).toBe(
      result.current?.hearing
    );
  });

  it("gives consumers the same context value while nothing has changed (the state is memoised)", () => {
    const initial = hearingOf([JOB]);
    const seen: unknown[] = [];
    function Probe() {
      seen.push(useWorkspace());
      return null;
    }
    const view = render(
      <HearingWorkspaceProvider hearingId="job-1" initialHearing={initial}>
        <Probe />
      </HearingWorkspaceProvider>
    );
    view.rerender(
      <HearingWorkspaceProvider hearingId="job-1" initialHearing={initial}>
        <Probe />
      </HearingWorkspaceProvider>
    );
    expect(seen.length).toBeGreaterThanOrEqual(2);
    expect(new Set(seen).size).toBe(1);
  });

  it("applyHearing replaces the hearing, and failed days can be marked", () => {
    const { result } = renderHook(() => useWorkspace(), {
      wrapper: ({ children }) => (
        <HearingWorkspaceProvider
          hearingId="job-1"
          initialHearing={hearingOf([JOB])}
        >
          {children}
        </HearingWorkspaceProvider>
      ),
    });
    const next = hearingOf([{ ...JOB, caseReference: "NEW/1" }]);
    act(() => result.current?.state?.applyHearing(next));
    expect(result.current?.hearing?.caseReference).toBe("NEW/1");
    act(() => result.current?.state?.setFailedDayIds(new Set(["job-1"])));
    expect(result.current?.state?.failedDayIds.has("job-1")).toBe(true);
  });

  it("has no hearing and no state for the live draft", () => {
    const { result } = renderHook(() => useWorkspace(), {
      wrapper: ({ children }) => (
        <HearingWorkspaceProvider hearingId="current" initialHearing={null}>
          {children}
        </HearingWorkspaceProvider>
      ),
    });
    expect(result.current).toMatchObject({
      hearingId: "current",
      hearing: null,
      state: null,
      historyRevision: 0,
      noteHistoryChange: expect.any(Function),
      // No recording, so nothing for the drawers to be about (workspace-8).
      drawer: null,
    });
    expect(result.current?.openAbout).toBeUndefined();
    expect(result.current?.openHistory).toBeUndefined();
  });

  it("opens one drawer at a time and remembers what had focus when the first opened", () => {
    const initial = hearingOf([JOB]);
    const { result } = renderHook(() => useWorkspace(), {
      wrapper: ({ children }) => (
        <HearingWorkspaceProvider hearingId="job-1" initialHearing={initial}>
          {children}
        </HearingWorkspaceProvider>
      ),
    });
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    act(() => result.current?.openAbout?.());
    expect(result.current?.drawer).toBe("about");
    expect(result.current?.drawerOpener.current).toBe(opener);

    // History replaces About; the opener stays the first one.
    document.body.focus();
    act(() => result.current?.openHistory?.());
    expect(result.current?.drawer).toBe("history");
    expect(result.current?.drawerOpener.current).toBe(opener);

    const after = vi.fn();
    act(() => result.current?.closeDrawer(after));
    expect(result.current?.drawer).toBeNull();
    expect(result.current?.takeAfterClose()).toBe(after);
    // Taken once.
    expect(result.current?.takeAfterClose()).toBeNull();
    opener.remove();
  });

  it("is null outside a workspace", () => {
    const { result } = renderHook(() => useWorkspace());
    expect(result.current).toBeNull();
  });
});

describe("useSharedOrOwnHearingState (what HearingDetailView reads)", () => {
  it("is the workspace's state inside one: the view and the badges share one hearing", () => {
    const initial = hearingOf([JOB]);
    const { result } = renderHook(
      () => ({
        shared: useSharedOrOwnHearingState(
          hearingOf([{ ...JOB, caseReference: "IGNORED" }])
        ),
        workspace: useWorkspace(),
      }),
      {
        wrapper: ({ children }) => (
          <HearingWorkspaceProvider hearingId="job-1" initialHearing={initial}>
            {children}
          </HearingWorkspaceProvider>
        ),
      }
    );
    expect(result.current.shared.hearing).toBe(initial);
    act(() => result.current.shared.applyJob({ ...JOB, progressPercent: 55 }));
    expect(result.current.workspace?.hearing?.days[0].progressPercent).toBe(55);
    expect(result.current.shared.hearing.days[0].progressPercent).toBe(55);
  });

  it("is its own state on the old page, which has no workspace (flag off: unchanged)", () => {
    const initial = hearingOf([JOB]);
    const { result } = renderHook(() => useSharedOrOwnHearingState(initial));
    expect(result.current.hearing).toBe(initial);
    act(() => result.current.applyJob({ ...JOB, progressPercent: 70 }));
    expect(result.current.hearing.days[0].progressPercent).toBe(70);
  });

  it("is its own state inside a workspace for the live draft, which has no hearing", () => {
    const initial = hearingOf([JOB]);
    const { result } = renderHook(() => useSharedOrOwnHearingState(initial), {
      wrapper: ({ children }) => (
        <HearingWorkspaceProvider hearingId="current" initialHearing={null}>
          {children}
        </HearingWorkspaceProvider>
      ),
    });
    expect(result.current.hearing).toBe(initial);
  });
});

describe("the extras", () => {
  function Reader() {
    const extras = useWorkspaceExtras();
    return <p>{JSON.stringify(extras)}</p>;
  }
  const PUBLISHED = { detailsMissing: 2, hasDictatedWords: true };
  function Publisher() {
    useProvideWorkspaceExtras(PUBLISHED);
    return null;
  }

  it("is empty with no provider and by default", () => {
    render(<Reader />);
    expect(screen.getByText("{}")).toBeTruthy();
    render(
      <WorkspaceExtrasProvider>
        <Reader />
      </WorkspaceExtrasProvider>
    );
    expect(screen.getAllByText("{}")).toHaveLength(2);
  });

  it("shows what the content publishes, and empties again when the content goes", () => {
    const view = render(
      <WorkspaceExtrasProvider>
        <Reader />
        <Publisher />
      </WorkspaceExtrasProvider>
    );
    expect(screen.getByText(JSON.stringify(PUBLISHED))).toBeTruthy();
    view.rerender(
      <WorkspaceExtrasProvider>
        <Reader />
      </WorkspaceExtrasProvider>
    );
    expect(screen.getByText("{}")).toBeTruthy();
  });

  it("publishing with no provider is harmless", () => {
    expect(() => render(<Publisher />)).not.toThrow();
  });
});
