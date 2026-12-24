import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useMemo } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "./dom-matchers";
import {
  expectAccessibleNames,
  expectNoDuplicateIds,
} from "../../a11y/structure";

// DIAAT-556 (workspace-3): the header's landmarks, the one h1, names, summary, status, journey and
// primary action.

const h = vi.hoisted(() => ({
  push: vi.fn(),
  multiDay: false,
  exportOn: false,
  flags: {} as Record<string, boolean>,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: h.push, replace: vi.fn() }),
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
  useMultiDayHearings: () => h.multiDay,
  useTranscriptExport: () => h.exportOn,
  useRedesignFlag: (name: string) => h.flags[name] === true,
}));

import {
  useProvideWorkspaceExtras,
  type WorkspaceExtras,
  WorkspaceExtrasProvider,
} from "@/components/workspace/extras-context";
import {
  HearingWorkspaceProvider,
  useWorkspace,
} from "@/components/workspace/workspace-context";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import type { JobStatus, TranscriptionJob } from "@/lib/recording/types";
import type { WorkspaceTab } from "@/lib/workspace/tabs";
import { hearingOf } from "../../recording/unit/hearing-fixtures";

function job(id: string, status: JobStatus): TranscriptionJob {
  return {
    id,
    caseReference: "PA/05217/2025",
    tribunal: "First-tier Tribunal",
    audioFileName: `${id}.wav`,
    status,
    progressPercent: status === "COMPLETED" ? 100 : 20,
    uploadedAt: "2026-01-15T10:00:00Z",
  };
}

/** The status badge's words as a screen reader hears them: "Status: Draft". */
function statusText(): string | null {
  return document.querySelector("[data-status]")?.textContent ?? null;
}

function Extras({ extras }: { extras: WorkspaceExtras }) {
  const value = useMemo(() => extras, [extras]);
  useProvideWorkspaceExtras(value);
  return null;
}

function renderHeader({
  statuses = ["COMPLETED"],
  dates,
  subject = "recording",
  tab = "transcript",
  extras,
  decisionTab = false,
}: {
  statuses?: JobStatus[];
  dates?: string[];
  subject?: "recording" | "current";
  tab?: WorkspaceTab;
  extras?: WorkspaceExtras;
  decisionTab?: boolean;
} = {}) {
  const hearing =
    subject === "current"
      ? null
      : hearingOf(
          statuses.map((status, i) => job(`j${i + 1}`, status)),
          dates ??
            statuses.map((_, i) => `2026-11-${String(12 + i).padStart(2, "0")}`)
        );
  const id = subject === "current" ? "current" : "j1";
  return render(
    <HearingWorkspaceProvider hearingId={id} initialHearing={hearing}>
      <WorkspaceExtrasProvider>
        {extras ? <Extras extras={extras} /> : null}
        <WorkspaceHeader
          hearingId={id}
          subject={subject}
          tab={tab}
          decisionTab={decisionTab}
        />
      </WorkspaceExtrasProvider>
    </HearingWorkspaceProvider>
  );
}

describe("WorkspaceHeader", () => {
  beforeEach(() => {
    h.flags = {};
  });

  // DIAAT-547 (gate B11): the breadcrumb follows `redesign_hearings`, and a dictation-only judge
  // (no `recording.own`) on the live draft never lands on `/recording`.
  it.each([
    { flag: true, subject: "recording", href: "/hearings" },
    { flag: true, subject: "current", href: "/hearings" },
    { flag: false, subject: "recording", href: "/recording" },
    { flag: false, subject: "current", href: "/decisions" },
  ] as const)("breadcrumb Hearings goes to $href with redesign_hearings $flag on $subject", ({
    flag,
    subject,
    href,
  }) => {
    h.flags = { redesign_hearings: flag };
    renderHeader({ subject });
    const nav = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(nav).getByRole("link", { name: "Hearings" })).toHaveAttribute(
      "href",
      href
    );
  });

  it("has a Breadcrumb navigation: Hearings links to the hearing list, the reference is the current page", () => {
    renderHeader();
    const nav = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(nav).getByRole("link", { name: "Hearings" })).toHaveAttribute(
      "href",
      "/recording"
    );
    const current = nav.querySelector('[aria-current="page"]');
    expect(current).toHaveTextContent("PA/05217/2025");
    // The separator is not read.
    expect(nav.querySelector('li[aria-hidden="true"]')).not.toBeNull();
  });

  it("has one h1: the case reference", () => {
    renderHeader();
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent("PA/05217/2025");
  });

  it("names the live dictation draft when there is no reference", () => {
    renderHeader({ subject: "current", tab: "notes" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Current hearing"
    );
  });

  it("names the menu button after the reference and gives it no visible text", () => {
    renderHeader();
    const button = screen.getByRole("button", {
      name: "More actions for PA/05217/2025",
    });
    expect(button).toHaveAttribute("aria-haspopup");
    expect(button).toHaveAttribute("aria-expanded", "false");
  });

  it("lists the tribunal, the date and (for several days) the day count in the Hearing summary", () => {
    renderHeader({
      statuses: ["COMPLETED", "COMPLETED", "COMPLETED"],
      dates: ["2026-11-12", "2026-11-13", "2026-11-14"],
    });
    const list = screen.getByRole("list", { name: "Hearing summary" });
    const items = within(list)
      .getAllByRole("listitem")
      .map((li) => li.textContent);
    expect(items).toEqual([
      "First-tier Tribunal",
      "12 November 2026 to 14 November 2026 · 3 days",
    ]);
  });

  it("shows one date and no day count for one day, and no party names, venue or template for a recording", () => {
    renderHeader({ dates: ["2026-11-12"] });
    const list = screen.getByRole("list", { name: "Hearing summary" });
    expect(list).toHaveTextContent("12 November 2026");
    expect(list).not.toHaveTextContent(/days?\b/);
    expect(within(list).queryByText(/Template/)).toBeNull();
  });

  it("links the template of a live dictation to Details", () => {
    renderHeader({
      subject: "current",
      tab: "notes",
      extras: {
        templateName: "Decision and reasons",
        summaryExtra: "Saved just now",
      },
    });
    const list = screen.getByRole("list", { name: "Hearing summary" });
    expect(
      within(list).getByRole("link", { name: "Decision and reasons" })
    ).toHaveAttribute("href", "/hearing/current/details");
    expect(list).toHaveTextContent("Saved just now");
  });

  describe("status badge", () => {
    it.each([
      [["COMPLETED"], "Status: Draft"],
      [["PROCESSING"], "Status: Transcribing"],
      [["FAILED"], "Status: Needs attention"],
      [["COMPLETED", "FAILED"], "Status: Needs attention"],
    ] as [JobStatus[], string][])("%j says %s in words", (statuses, text) => {
      renderHeader({ statuses });
      expect(statusText()).toBe(text);
    });

    it("keeps the live roll-up notes beside the badge, a failure with an icon", () => {
      renderHeader({ statuses: ["COMPLETED", "FAILED"] });
      expect(screen.getByText("1 of 2 days complete")).toBeInTheDocument();
      const failed = screen.getByText("1 day failed");
      expect(failed.querySelector("svg")).not.toBeNull();
    });

    it("says Draft for the live dictation", () => {
      renderHeader({ subject: "current", tab: "notes" });
      expect(statusText()).toBe("Status: Draft");
    });
  });

  describe("journey", () => {
    it("is an ordered list named Progress; each step says done or not done", () => {
      renderHeader({ statuses: ["COMPLETED"] });
      const list = screen.getByRole("list", { name: "Progress" });
      expect(list.tagName).toBe("OL");
      const step = within(list).getByRole("listitem");
      expect(step).toHaveTextContent("Record of hearing (done)");
    });

    it("marks the first step not done as the current step", () => {
      renderHeader({
        subject: "current",
        tab: "notes",
        extras: { detailsDone: true },
      });
      const list = screen.getByRole("list", { name: "Progress" });
      const steps = within(list).getAllByRole("listitem");
      // The step's number is drawn for sighted users and hidden from a screen reader.
      expect(steps.map((s) => s.textContent?.replace(/^\d/, ""))).toEqual([
        "Details (done)",
        "Notes (not done)",
      ]);
      expect(steps[0]).not.toHaveAttribute("aria-current");
      expect(steps[1]).toHaveAttribute("aria-current", "step");
    });

    it("shows a check mark for a done step and a number for one not done (not colour alone)", () => {
      renderHeader({
        subject: "current",
        tab: "notes",
        extras: { detailsDone: true },
      });
      const steps = within(
        screen.getByRole("list", { name: "Progress" })
      ).getAllByRole("listitem");
      expect(steps[0].querySelector("svg")).not.toBeNull();
      expect(steps[1].querySelector("svg")).toBeNull();
      expect(steps[1]).toHaveTextContent("2");
    });

    it("leaves out Decision and Issued while decision_tab is off, and adds them when on", () => {
      const { unmount } = renderHeader({ statuses: ["COMPLETED"] });
      expect(screen.queryByText(/Decision/)).toBeNull();
      unmount();
      renderHeader({ statuses: ["COMPLETED"], decisionTab: true });
      expect(screen.getByText(/Decision/)).toBeInTheDocument();
      expect(screen.getByText(/Issued/)).toBeInTheDocument();
    });
  });

  describe("primary action", () => {
    it("is absent for a recording hearing", () => {
      renderHeader();
      expect(
        screen.queryByRole("button", { name: /Submit hearing/ })
      ).toBeNull();
    });

    it("is Submit hearing from the extras, and runs it", async () => {
      const onClick = vi.fn();
      renderHeader({
        subject: "current",
        tab: "details",
        extras: {
          primaryAction: {
            label: "Submit hearing",
            busyLabel: "Submitting...",
            busy: false,
            onClick,
          },
        },
      });
      await userEvent.click(
        screen.getByRole("button", { name: "Submit hearing" })
      );
      expect(onClick).toHaveBeenCalledOnce();
    });

    it("says Submitting... and ignores a click while busy", async () => {
      const onClick = vi.fn();
      renderHeader({
        subject: "current",
        tab: "details",
        extras: {
          primaryAction: {
            label: "Submit hearing",
            busyLabel: "Submitting...",
            busy: true,
            onClick,
          },
        },
      });
      const button = screen.getByRole("button", { name: "Submitting..." });
      expect(button).toHaveAttribute("aria-disabled", "true");
      await userEvent.click(button);
      expect(onClick).not.toHaveBeenCalled();
    });

    it("has secondary weight on the Notes tab, where the dock's Record is the primary control", () => {
      const extras = {
        primaryAction: {
          label: "Submit hearing",
          busyLabel: "Submitting...",
          busy: false,
          onClick: vi.fn(),
        },
      };
      const { unmount } = renderHeader({
        subject: "current",
        tab: "notes",
        extras,
      });
      const onNotes = screen.getByRole("button", {
        name: "Submit hearing",
      }).className;
      unmount();
      renderHeader({ subject: "current", tab: "details", extras });
      const onDetails = screen.getByRole("button", {
        name: "Submit hearing",
      }).className;
      expect(onNotes).toContain("border-input");
      expect(onDetails).toContain("bg-primary");
    });
  });

  it("puts the actions in their own group under the title on small screens (stacked layout classes)", () => {
    const { container } = renderHeader();
    const header = container.querySelector('[data-slot="workspace-header"]');
    expect(header?.innerHTML).toContain("max-[761px]:flex-col");
    expect(screen.getByRole("heading", { level: 1 }).className).toContain(
      "wrap-anywhere"
    );
  });

  it("has accessible names and no duplicate ids", () => {
    const { container } = renderHeader({
      statuses: ["COMPLETED", "FAILED"],
    });
    expectAccessibleNames(container);
    expectNoDuplicateIds(container);
  });

  it("follows the workspace's hearing when a day finishes (not a copy)", async () => {
    function Finish() {
      const state = useWorkspace()?.state;
      return (
        <button
          type="button"
          onClick={() => state?.applyJob(job("j1", "COMPLETED"))}
        >
          finish
        </button>
      );
    }
    const hearing = hearingOf([job("j1", "PROCESSING")], ["2026-11-12"]);
    render(
      <HearingWorkspaceProvider hearingId="j1" initialHearing={hearing}>
        <WorkspaceExtrasProvider>
          <Finish />
          <WorkspaceHeader
            hearingId="j1"
            subject="recording"
            tab="transcript"
            decisionTab={false}
          />
        </WorkspaceExtrasProvider>
      </HearingWorkspaceProvider>
    );
    expect(statusText()).toBe("Status: Transcribing");
    await userEvent.click(screen.getByRole("button", { name: "finish" }));
    expect(statusText()).toBe("Status: Draft");
  });
});
