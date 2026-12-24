import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// Gate phase-2b B8: a hearing with no case reference (every one reads "No case reference"), or one
// whose reference another has, still has a name of its own in "Select ...", "Actions for ...",
// "Review ..." and "Continue decision for ...". The visible text stays as it is.

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
    [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/database", () => ({
  addTagToTranscriptionStrict: vi.fn(),
  removeTagFromTranscription: vi.fn(),
}));
vi.mock("@/lib/download", () => ({
  downloadTranscriptDocument: vi.fn(),
  saveBlob: vi.fn(),
}));
vi.mock("@/providers/runtime-flags", () => ({
  useTranscriptExport: () => false,
}));
vi.mock("@/providers/access", () => ({
  useAccess: () => ({ can: () => true }),
}));
vi.mock("@/lib/recording/transcript-export-api", () => ({
  exportTranscript: vi.fn(),
  TranscriptExportError: class TranscriptExportError extends Error {},
}));
vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({
    renameTranscription: vi.fn(),
    refreshMetadata: vi.fn(),
  }),
}));

import { HearingsTable } from "@/components/hearings/hearings-table";
import { HearingRowActions } from "@/components/hearings/row-actions";
import { accessibleNameOf, withAccessibleNames } from "@/lib/hearings/names";
import { NO_REFERENCE_LABEL } from "@/lib/hearings/summary-adapter";
import type { HearingListItem } from "@/lib/hearings/types";

function item(
  id: string,
  reference: string,
  dateLabel: string,
  over: Partial<HearingListItem> = {}
): HearingListItem {
  return {
    key: `recording:${id}`,
    source: "recording",
    id,
    reference,
    hearingTypes: [],
    date: "2026-12-01",
    dateLabel,
    updatedAt: null,
    recording: { state: "ready", reviewCount: 0 },
    notes: { words: null, present: false },
    decision: { state: "none", hasDocument: false },
    status: "draft",
    open: { kind: "href", href: `/recording/jobs/${id}` },
    can: { rename: false, download: false, markIssued: false, delete: true },
    ...over,
  };
}

describe("withAccessibleNames", () => {
  it("leaves a unique reference as it is, and sets nothing on it", () => {
    const rows = [
      item("a", "PA/1", "1 Dec 2026"),
      item("b", "PA/2", "2 Dec 2026"),
    ];
    const named = withAccessibleNames(rows);
    expect(named).toEqual(rows);
    expect(named.map(accessibleNameOf)).toEqual(["PA/1", "PA/2"]);
  });

  it("adds the date to every hearing with no case reference, even when there is one", () => {
    const named = withAccessibleNames([
      item("a", NO_REFERENCE_LABEL, "1 Dec 2026"),
      item("b", "PA/2", "2 Dec 2026"),
    ]);
    expect(named.map(accessibleNameOf)).toEqual([
      "No case reference, 1 Dec 2026",
      "PA/2",
    ]);
  });

  it("adds the date to a reference more than one hearing has", () => {
    const named = withAccessibleNames([
      item("a", "PA/1", "1 Dec 2026"),
      item("b", "pa/1 ", "2 Dec 2026"),
      item("c", "PA/3", "3 Dec 2026"),
    ]);
    expect(named.map(accessibleNameOf)).toEqual([
      "PA/1, 1 Dec 2026",
      "pa/1 , 2 Dec 2026",
      "PA/3",
    ]);
  });

  it("numbers hearings still alike after the date, so no two share a name", () => {
    const named = withAccessibleNames([
      item("a", NO_REFERENCE_LABEL, "1 Dec 2026"),
      item("b", NO_REFERENCE_LABEL, "1 Dec 2026"),
      item("c", NO_REFERENCE_LABEL, "2 Dec 2026"),
    ]);
    const names = named.map(accessibleNameOf);
    expect(names).toEqual([
      "No case reference, 1 Dec 2026 (1 of 2)",
      "No case reference, 1 Dec 2026 (2 of 2)",
      "No case reference, 2 Dec 2026",
    ]);
    expect(new Set(names).size).toBe(names.length);
  });

  it("does not change the visible reference", () => {
    const [row] = withAccessibleNames([
      item("a", NO_REFERENCE_LABEL, "1 Dec 2026"),
    ]);
    expect(row.reference).toBe(NO_REFERENCE_LABEL);
  });
});

describe("accessibleNameOf without a list", () => {
  it("adds the date to the placeholder only", () => {
    expect(accessibleNameOf(item("a", NO_REFERENCE_LABEL, "1 Dec 2026"))).toBe(
      "No case reference, 1 Dec 2026"
    );
    expect(accessibleNameOf(item("a", "PA/1", "1 Dec 2026"))).toBe("PA/1");
  });
});

describe("the Hearings list's names", () => {
  const rows = withAccessibleNames([
    item("a", NO_REFERENCE_LABEL, "1 Dec 2026"),
    item("b", NO_REFERENCE_LABEL, "2 Dec 2026"),
  ]);

  it("gives each row's checkbox and menu button a name of its own, and shows the placeholder as before", () => {
    render(
      <HearingsTable
        items={rows}
        caption="Your hearings"
        referenceLabel="Case reference"
        sort="date"
        dir="desc"
        onSort={vi.fn()}
        selected={new Set()}
        pageSelection="none"
        onToggle={vi.fn()}
        onTogglePage={vi.fn()}
        onOpenSheet={vi.fn()}
        now={new Date("2026-12-09T12:00:00Z")}
        renderActions={(it) => (
          <HearingRowActions
            item={it}
            onOpenSheet={vi.fn()}
            onDelete={vi.fn()}
            onAnnounce={vi.fn()}
          />
        )}
      />
    );
    for (const date of ["1 Dec 2026", "2 Dec 2026"]) {
      expect(
        screen.getAllByRole("checkbox", {
          name: `Select No case reference, ${date}`,
        })
      ).toHaveLength(1);
      expect(
        screen.getAllByRole("button", {
          name: `Actions for No case reference, ${date}`,
        })
      ).toHaveLength(1);
    }
    // The visible cell text is the placeholder, unchanged.
    const links = screen.getAllByRole("link", { name: NO_REFERENCE_LABEL });
    expect(links).toHaveLength(2);
    expect(links.every((link) => link.textContent === NO_REFERENCE_LABEL)).toBe(
      true
    );
  });
});

describe("the Hearings list's status cell", () => {
  it("says 'Checking passages' in text for a ready transcript whose count is not known yet", () => {
    render(
      <HearingsTable
        items={[
          item("a", "PA/1", "1 Dec 2026", {
            recording: {
              state: "ready",
              reviewCount: null,
              passagesPending: true,
            },
          }),
          item("b", "PA/2", "2 Dec 2026"),
        ]}
        caption="Your hearings"
        referenceLabel="Case reference"
        sort="date"
        dir="desc"
        onSort={vi.fn()}
        selected={new Set()}
        pageSelection="none"
        onToggle={vi.fn()}
        onTogglePage={vi.fn()}
        onOpenSheet={vi.fn()}
        now={new Date("2026-12-09T12:00:00Z")}
      />
    );
    expect(screen.getAllByText("Checking passages")).toHaveLength(1);
  });
});
