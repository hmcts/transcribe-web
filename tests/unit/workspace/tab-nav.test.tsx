import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useMemo } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: { href: string; children: React.ReactNode } & Record<string, unknown>) => (
    // A link that does not navigate, so focus stays where the test put it.
    <a href={href} onClick={(event) => event.preventDefault()} {...props}>
      {children}
    </a>
  ),
}));

import {
  useProvideWorkspaceExtras,
  WorkspaceExtrasProvider,
} from "@/components/workspace/extras-context";
import { TabNav } from "@/components/workspace/tab-nav";
import {
  HearingWorkspaceProvider,
  useWorkspace,
} from "@/components/workspace/workspace-context";
import { barPercentAt } from "@/lib/recording/progress";
import type { Hearing, TranscriptionJob } from "@/lib/recording/types";
import type { WorkspaceTab } from "@/lib/workspace/tabs";
import { hearingOf } from "../../recording/unit/hearing-fixtures";

const ID = "job-1";
const JOB: TranscriptionJob = {
  id: ID,
  caseReference: "PA/05217/2025",
  tribunal: "First-tier Tribunal",
  audioFileName: "hearing.wav",
  status: "COMPLETED",
  progressPercent: 100,
  uploadedAt: "2026-01-15T10:00:00Z",
};
/** A day whose progress bar is at `percent`: an hour of audio is expected to take 12 minutes. */
function running(percent: number): TranscriptionJob {
  const elapsed = (percent / 100) * (3600 / 5) * 1000;
  return {
    ...JOB,
    status: "PROCESSING",
    audioDurationSeconds: 3600,
    uploadedAt: new Date(Date.now() - elapsed).toISOString(),
  };
}
const LOW = {
  speaker: "Judge",
  speakerColor: "#000",
  confidence: 0.4,
  startTime: 1,
};

function Extras({ missing }: { missing?: number }) {
  const extras = useMemo(() => ({ detailsMissing: missing }), [missing]);
  useProvideWorkspaceExtras(extras);
  return null;
}

let applyJobOf: ((job: TranscriptionJob) => void) | undefined;
function Spy() {
  applyJobOf = useWorkspace()?.state?.applyJob;
  return null;
}

function renderNav({
  hearing,
  tabs = ["transcript", "notes", "decision", "details"],
  current = "transcript",
  missing,
  id = ID,
}: {
  hearing: Hearing | null;
  tabs?: WorkspaceTab[];
  current?: WorkspaceTab;
  missing?: number;
  id?: string;
}) {
  return render(
    <HearingWorkspaceProvider hearingId={id} initialHearing={hearing}>
      <WorkspaceExtrasProvider>
        <Extras missing={missing} />
        <Spy />
        <TabNav hearingId={id} tabs={tabs} current={current} />
      </WorkspaceExtrasProvider>
    </HearingWorkspaceProvider>
  );
}

describe("TabNav", () => {
  it("is a navigation named 'Parts of this hearing' with a real link for each tab", () => {
    renderNav({ hearing: hearingOf([JOB]) });
    const nav = screen.getByRole("navigation", {
      name: "Parts of this hearing",
    });
    const links = within(nav).getAllByRole("link");
    expect(links.map((a) => a.textContent)).toEqual([
      "Transcript",
      "Notes",
      "Decision",
      "Details",
    ]);
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "/hearing/job-1/transcript",
      "/hearing/job-1/notes",
      "/hearing/job-1/decision",
      "/hearing/job-1/details",
    ]);
  });

  it("is not ARIA tabs: no tablist, no roving tabindex", () => {
    renderNav({ hearing: hearingOf([JOB]) });
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByRole("tab")).toBeNull();
    for (const link of screen.getAllByRole("link")) {
      expect(link.getAttribute("tabindex")).toBeNull();
    }
  });

  it.each([
    "transcript",
    "notes",
    "decision",
    "details",
  ] as const)("marks only %s as the current page", (current) => {
    renderNav({ hearing: hearingOf([JOB]), current });
    const marked = screen
      .getAllByRole("link")
      .filter((a) => a.getAttribute("aria-current") === "page");
    expect(marked).toHaveLength(1);
    expect(marked[0].getAttribute("data-tab")).toBe(current);
  });

  it("shows only the tabs it is given, and none for a tab that does not apply", () => {
    renderNav({
      hearing: null,
      tabs: ["notes", "details"],
      current: "notes",
      id: "current",
    });
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual([
      "Notes",
      "Details",
    ]);
    expect(screen.getAllByRole("link")[0].getAttribute("href")).toBe(
      "/hearing/current/notes"
    );
  });

  it("is reached in reading order by the Tab key, and Enter follows the focused link", async () => {
    const user = userEvent.setup();
    const click = vi.fn();
    renderNav({ hearing: hearingOf([JOB]) });
    for (const link of screen.getAllByRole("link"))
      link.addEventListener("click", click);
    await user.tab();
    expect(document.activeElement?.textContent).toBe("Transcript");
    await user.tab();
    expect(document.activeElement?.textContent).toBe("Notes");
    await user.keyboard("{Enter}");
    expect(click).toHaveBeenCalledTimes(1);
    await user.tab();
    await user.tab();
    expect(document.activeElement?.textContent).toBe("Details");
  });

  it("marks itself so the route focus leaves focus on the activated link", () => {
    renderNav({ hearing: hearingOf([JOB]) });
    expect(
      screen
        .getByRole("navigation", { name: "Parts of this hearing" })
        .hasAttribute("data-keep-focus")
    ).toBe(true);
  });
});

describe("tab badges", () => {
  const badgeOf = (tab: string) =>
    screen
      .getByRole("link", { name: new RegExp(`^${tab}`) })
      .querySelector('[data-slot="tab-badge"]');

  it("says how far the transcription is, with its words and not colour alone", () => {
    renderNav({ hearing: hearingOf([running(40)]) });
    const badge = screen.getByRole("img", { name: "40% transcribed" });
    expect(badge.textContent).toBe("40%");
    expect(
      screen.getByRole("link", { name: "Transcript 40% transcribed" })
    ).toBeTruthy();
  });

  it("says what the page's progress bar shows, not the API's own number for the stage", () => {
    const day = { ...running(60), progressPercent: 25 };
    expect(barPercentAt(day, new Date())).toBe(60);
    renderNav({ hearing: hearingOf([day]) });
    expect(screen.getByRole("img", { name: "60% transcribed" })).toBeTruthy();
  });

  it("counts a hearing of several days across them, a finished day as done", () => {
    renderNav({
      hearing: hearingOf([
        { ...JOB, id: "a", status: "COMPLETED" },
        { ...running(50), id: "b" },
      ]),
    });
    expect(screen.getByRole("img", { name: "75% transcribed" })).toBeTruthy();
  });

  it("never says 100% while a day is still running, and 0% while it waits to start", () => {
    renderNav({
      hearing: hearingOf([
        { ...running(0), progress: { stage: "assembling", partsDone: 0 } },
      ]),
    });
    expect(screen.getByRole("img", { name: "99% transcribed" })).toBeTruthy();
    cleanup();
    renderNav({
      hearing: hearingOf([
        {
          ...running(50),
          status: "PENDING",
          progress: { stage: "queued", partsDone: 0 },
        },
      ]),
    });
    expect(screen.getByRole("img", { name: "0% transcribed" })).toBeTruthy();
  });

  it("says Needs attention in words (the redesigned vocabulary, not Failed), not colour alone", () => {
    renderNav({
      hearing: hearingOf([{ ...JOB, status: "FAILED", progressPercent: 0 }]),
    });
    const badge = screen.getByRole("img", {
      name: "Needs attention, transcription did not finish",
    });
    expect(badge.textContent).toBe("Needs attention");
  });

  // WCAG 2.5.3 Label in Name: what a link shows is the start of its name, so a voice user who
  // says what they see ("Transcript 40%") reaches it.
  it("keeps each link's visible text inside its accessible name", () => {
    const cases = [
      {
        hearing: hearingOf([running(40)]),
      },
      {
        hearing: hearingOf([{ ...JOB, status: "FAILED", progressPercent: 0 }]),
      },
      {
        hearing: hearingOf([
          { ...JOB, lowConfidenceSegments: [LOW, LOW, LOW] },
        ]),
      },
    ];
    for (const props of cases) {
      const view = renderNav(props);
      const link = view.container.querySelector('a[data-tab="transcript"]');
      const visible = (link?.textContent ?? "").replace(/\s+/g, " ").trim();
      expect(visible).toMatch(/^Transcript \S/);
      // The accessible name (computed by Testing Library) starts with the visible text.
      const escaped = visible.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      expect(
        screen.getByRole("link", { name: new RegExp(`^${escaped}`, "i") })
      ).toBe(link);
      view.unmount();
    }
  });

  it("says how many words are to check, and 'word' for one", () => {
    renderNav({
      hearing: hearingOf([{ ...JOB, lowConfidenceSegments: [LOW, LOW, LOW] }]),
    });
    expect(
      screen.getByRole("img", { name: "3 words to check" }).textContent
    ).toBe("3");
  });

  it("uses the singular for one word", () => {
    renderNav({
      hearing: hearingOf([{ ...JOB, lowConfidenceSegments: [LOW] }]),
    });
    expect(screen.getByRole("img", { name: "1 word to check" })).toBeTruthy();
  });

  it("has no badge when there is nothing to say", () => {
    renderNav({ hearing: hearingOf([JOB]) });
    expect(badgeOf("Transcript")).toBeNull();
    expect(badgeOf("Notes")).toBeNull();
    expect(badgeOf("Decision")).toBeNull();
    expect(badgeOf("Details")).toBeNull();
  });

  it("puts the number of missing required answers on Details, from the extras", () => {
    renderNav({
      hearing: null,
      tabs: ["notes", "details"],
      current: "notes",
      id: "current",
      missing: 2,
    });
    expect(screen.getByRole("img", { name: "2 missing" }).textContent).toBe(
      "2"
    );
    expect(
      screen.getByRole("link", { name: "Details 2 missing" })
    ).toBeTruthy();
  });

  it("has none on Details when nothing is missing", () => {
    renderNav({
      hearing: null,
      tabs: ["notes", "details"],
      current: "notes",
      id: "current",
      missing: 0,
    });
    expect(badgeOf("Details")).toBeNull();
  });

  it("updates when a poll brings in a day, without moving focus", async () => {
    const user = userEvent.setup();
    renderNav({
      hearing: hearingOf([running(40)]),
    });
    await user.tab();
    const focused = document.activeElement;
    expect(focused?.textContent).toContain("Transcript");
    act(() => applyJobOf?.(running(80)));
    expect(screen.getByRole("img", { name: "80% transcribed" })).toBeTruthy();
    expect(document.activeElement).toBe(focused);
    act(() => applyJobOf?.({ ...JOB, lowConfidenceSegments: [LOW, LOW] }));
    expect(screen.getByRole("img", { name: "2 words to check" })).toBeTruthy();
    expect(document.activeElement).toBe(focused);
  });
});
