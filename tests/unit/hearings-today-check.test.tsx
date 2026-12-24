import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectAccessibleNames, expectNoDuplicateIds } from "../a11y/structure";

// DIAAT-552b, D29: the "Check the transcript" card of Today (one row for each
// hearing with passages to check, from the summary API's passages_to_check) and
// the resume card's decision-draft variant.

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

let permissions = new Set<string>(["dictation.use", "recording.own"]);
vi.mock("@/providers/access", () => ({
  useAccess: () => ({ can: (p: string) => permissions.has(p) }),
}));
vi.mock("@/providers/runtime-flags", () => ({
  useDictationEnabled: () => true,
}));
const getLiveDraft = vi.fn();
vi.mock("@/lib/live-draft-api", () => ({
  getLiveDraft: (...args: unknown[]) => getLiveDraft(...args),
}));
vi.mock("@/lib/recording/browser-fetch", () => ({
  recordingFetch: vi.fn(),
}));

import { CheckTranscriptCard } from "@/components/hearings/today/check-transcript-card";
import { ResumeCard } from "@/components/hearings/today/resume-card";
import { TodayCards } from "@/components/hearings/today/today-cards";
import { decisionDraftItem } from "@/lib/hearings/today";
import { reviewItems } from "@/lib/hearings/today-cards";
import type { HearingListItem } from "@/lib/hearings/types";

// ─── fixtures ─────────────────────────────────────────────────────────────────

function item(
  key: string,
  over: Partial<HearingListItem> = {}
): HearingListItem {
  const [source, id] = key.split(":") as [HearingListItem["source"], string];
  return {
    key,
    source,
    id,
    reference: `Ref ${id}`,
    hearingTypes: [],
    date: "2026-12-01",
    dateLabel: "1 Dec 2026",
    updatedAt: "2026-12-16T10:00:00Z",
    recording: { state: "ready", reviewCount: 0 },
    notes: { words: 0, present: false },
    decision: { state: "none", hasDocument: false },
    status: "draft",
    open: { kind: "href", href: `/recording/jobs/${id}` },
    can: { rename: false, download: false, markIssued: false, delete: true },
    ...over,
  };
}

const toCheck = (
  id: string,
  count: number,
  over: Partial<HearingListItem> = {}
) =>
  item(`recording:${id}`, {
    recording: { state: "ready", reviewCount: count },
    status: "review",
    ...over,
  });

const hrefOf = (it: HearingListItem) => `/hearing/${it.id}/transcript`;

beforeEach(() => {
  permissions = new Set(["dictation.use", "recording.own"]);
  getLiveDraft.mockResolvedValue(null);
});

afterEach(() => {
  getLiveDraft.mockReset();
});

// ─── which hearings are listed ────────────────────────────────────────────────

describe("reviewItems", () => {
  it("lists a ready recording with passages to check, in the list's order", () => {
    const rows = [toCheck("b", 2), toCheck("a", 5)];
    expect(reviewItems(rows).map((r) => r.id)).toEqual(["b", "a"]);
  });

  it("lists a ready transcript whose count the API has not worked out yet, but not a Phase 1 row that never knows one", () => {
    const pending = item("recording:pending", {
      recording: { state: "ready", reviewCount: null, passagesPending: true },
    });
    const phase1 = item("recording:phase1", {
      recording: { state: "ready", reviewCount: null },
    });
    const issued = item("recording:issued", {
      status: "issued",
      recording: { state: "ready", reviewCount: null, passagesPending: true },
    });
    expect(reviewItems([phase1, pending, issued]).map((r) => r.id)).toEqual([
      "pending",
    ]);
  });

  it("leaves out none, zero, not known, still transcribing, failed, a dictation and an issued hearing", () => {
    const rows = [
      item("recording:none"),
      toCheck("zero", 0),
      item("recording:unknown", {
        recording: { state: "ready", reviewCount: null },
      }),
      toCheck("busy", 3, {
        recording: { state: "processing", reviewCount: 3 },
      }),
      toCheck("failed", 3, { recording: { state: "failed", reviewCount: 3 } }),
      item("dictation:d", { recording: { state: "none", reviewCount: 3 } }),
      toCheck("issued", 3, { status: "issued" }),
      toCheck("yes", 1),
    ];
    expect(reviewItems(rows).map((r) => r.id)).toEqual(["yes"]);
  });
});

// ─── the card ─────────────────────────────────────────────────────────────────

describe("CheckTranscriptCard", () => {
  it("is an h3 'Check the transcript' with one row for each hearing, counting passages", () => {
    render(
      <CheckTranscriptCard
        items={[toCheck("a", 1), toCheck("b", 4)]}
        hearingHref={hrefOf}
      />
    );
    expect(
      screen.getByRole("heading", { level: 3, name: "Check the transcript" })
    ).toBeTruthy();
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("Ref a");
    expect(rows[0].textContent).toContain("· 1 passage to check");
    expect(rows[1].textContent).toContain("· 4 passages to check");
    expect(rows[1].textContent).not.toMatch(/words?/);
  });

  it("links Review to the transcript, named by the hearing for a screen reader", () => {
    render(
      <CheckTranscriptCard items={[toCheck("a", 2)]} hearingHref={hrefOf} />
    );
    const link = screen.getByRole("link", { name: "Review Ref a" });
    expect(link.getAttribute("href")).toBe("/hearing/a/transcript");
    expect(link.querySelector(".sr-only")?.textContent).toBe("Ref a");
  });

  it("says 'Checking passages' in text, not a count, for a transcript whose count is not known yet", () => {
    render(
      <CheckTranscriptCard
        items={[
          item("recording:p", {
            recording: {
              state: "ready",
              reviewCount: null,
              passagesPending: true,
            },
          }),
          toCheck("a", 2),
        ]}
        hearingHref={hrefOf}
      />
    );
    const rows = screen.getAllByRole("listitem");
    expect(rows[0].textContent).toContain("Ref p");
    expect(rows[0].textContent).toContain("· Checking passages");
    expect(rows[0].textContent).not.toMatch(/\d+ passages? to check/);
    expect(rows[1].textContent).toContain("· 2 passages to check");
  });

  it("names two hearings with no case reference by their dates, and keeps the visible text", () => {
    render(
      <CheckTranscriptCard
        items={[
          toCheck("a", 2, {
            reference: "No case reference",
            dateLabel: "1 Dec 2026",
          }),
          toCheck("b", 1, {
            reference: "No case reference",
            dateLabel: "2 Dec 2026",
          }),
        ]}
        hearingHref={hrefOf}
      />
    );
    expect(
      screen.getByRole("link", { name: "Review No case reference, 1 Dec 2026" })
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Review No case reference, 2 Dec 2026" })
    ).toBeTruthy();
    expect(screen.getAllByText("No case reference")).toHaveLength(2);
  });

  it("has accessible names and no repeated id", () => {
    const { container } = render(
      <CheckTranscriptCard
        items={[toCheck("a", 2), toCheck("b", 1)]}
        hearingHref={hrefOf}
      />
    );
    expectAccessibleNames(container);
    expectNoDuplicateIds(container);
  });
});

describe("the right-hand column of Today", () => {
  it("shows no Check the transcript card when nobody has passages to check", () => {
    render(
      <TodayCards
        items={[item("recording:a"), toCheck("zero", 0)]}
        hearingHref={hrefOf}
      />
    );
    expect(screen.queryByText("Check the transcript")).toBeNull();
    expect(screen.queryByText("Needs your attention")).toBeNull();
  });

  it("shows the card under the column's h2, once, with every hearing in it", () => {
    render(
      <TodayCards
        items={[toCheck("a", 3), toCheck("b", 1)]}
        hearingHref={hrefOf}
      />
    );
    expect(
      screen.getByRole("heading", { level: 2, name: "Needs your attention" })
    ).toBeTruthy();
    expect(
      screen.getAllByRole("heading", { name: "Check the transcript" })
    ).toHaveLength(1);
    expect(screen.getAllByRole("link", { name: /^Review / })).toHaveLength(2);
  });

  it("puts it between a transcribing card and a failure notice", () => {
    render(
      <TodayCards
        items={[
          item("recording:t", {
            status: "transcribing",
            recording: { state: "processing", progress: 10 },
          }),
          toCheck("a", 2),
          item("recording:f", {
            status: "attention",
            recording: { state: "failed" },
          }),
        ]}
        hearingHref={hrefOf}
      />
    );
    const headings = screen
      .getAllByRole("heading", { level: 3 })
      .map((h) => h.textContent);
    expect(headings.indexOf("Check the transcript")).toBe(1);
  });
});

// ─── the resume card ──────────────────────────────────────────────────────────

const draft = (id: string, over: Partial<HearingListItem> = {}) =>
  item(`recording:${id}`, {
    decision: {
      state: "draft",
      missing: 3,
      hasDocument: false,
      source: "decision",
    },
    status: "drafting",
    updatedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    ...over,
  });
const decisionHref = (it: HearingListItem) => `/hearing/${it.id}/decision`;

describe("decisionDraftItem", () => {
  it("is the most recently moved decision of its own in draft", () => {
    const older = draft("old", { updatedAt: "2026-12-01T10:00:00Z" });
    const newer = draft("new", { updatedAt: "2026-12-10T10:00:00Z" });
    expect(decisionDraftItem([older, newer])?.id).toBe("new");
  });

  it("ignores a submitted dictation (its 'draft' has nothing to resume), an issued one and none at all", () => {
    expect(
      decisionDraftItem([
        item("dictation:d", {
          decision: { state: "draft", hasDocument: false, source: "dictation" },
        }),
        draft("done", { status: "issued" }),
        item("recording:x"),
      ])
    ).toBeNull();
  });
});

describe("ResumeCard with a decision in draft", () => {
  it("says the reference, how many things are left and when it was saved, and continues to the decision", () => {
    render(
      <ResumeCard decisionDraft={draft("a")} decisionHref={decisionHref} />
    );
    const section = screen.getByRole("region", {
      name: "Pick up where you left off",
    });
    expect(section.textContent).toContain(
      "Ref a — decision draft, 3 things to finish · saved 5 minutes ago"
    );
    const link = within(section).getByRole("link", { name: /Continue/ });
    expect(link.getAttribute("href")).toBe("/hearing/a/decision");
    expect(link.querySelector(".sr-only")?.textContent).toContain("Ref a");
  });

  it("says nothing is left, never 0 things", () => {
    const done = draft("a");
    done.decision.missing = 0;
    render(<ResumeCard decisionDraft={done} decisionHref={decisionHref} />);
    expect(
      screen.getByText(/decision draft, nothing left to finish/)
    ).toBeTruthy();
    expect(screen.queryByText(/0 things/)).toBeNull();
  });

  it("names the Continue link with the date when the hearing has no case reference", () => {
    render(
      <ResumeCard
        decisionDraft={draft("a", {
          reference: "No case reference",
          dateLabel: "1 Dec 2026",
        })}
        decisionHref={decisionHref}
      />
    );
    expect(
      screen.getByRole("link", {
        name: "Continue decision for No case reference, 1 Dec 2026",
      })
    ).toBeTruthy();
    // The visible sentence is unchanged.
    expect(screen.getByRole("region").textContent).toContain(
      "No case reference — decision draft"
    );
  });

  it("says '1 thing', and says nothing about a count the API does not give", () => {
    const { rerender } = render(
      <ResumeCard
        decisionDraft={draft("a", {
          decision: {
            state: "draft",
            missing: 1,
            hasDocument: false,
            source: "decision",
          },
        })}
        decisionHref={decisionHref}
      />
    );
    expect(screen.getByText(/decision draft, 1 thing to finish/)).toBeTruthy();
    rerender(
      <ResumeCard
        decisionDraft={draft("a", {
          decision: {
            state: "draft",
            missing: null,
            hasDocument: false,
            source: "decision",
          },
        })}
        decisionHref={decisionHref}
      />
    );
    const text = screen.getByRole("region").textContent ?? "";
    expect(text).toContain("Ref a — decision draft · saved");
    expect(text).not.toMatch(/to finish/);
  });

  it("shows the party only when the API gave one", () => {
    render(
      <ResumeCard
        decisionDraft={draft("a", { party: "Mr A" })}
        decisionHref={decisionHref}
      />
    );
    expect(screen.getByRole("region").textContent).toContain(
      "Ref a · Mr A — decision draft"
    );
  });

  it("replaces the dictation draft: the live draft is not even asked for", async () => {
    getLiveDraft.mockResolvedValue({
      transcript: { background: [{ speaker: "J", text: "x", timestamp: "1" }] },
      form_data: {},
      saved_at: "2026-12-17T08:50:00Z",
    });
    render(
      <ResumeCard decisionDraft={draft("a")} decisionHref={decisionHref} />
    );
    await Promise.resolve();
    expect(getLiveDraft).not.toHaveBeenCalled();
    expect(screen.queryByText(/Dictation draft/)).toBeNull();
  });

  it("is the dictation draft again when there is no decision draft", async () => {
    getLiveDraft.mockResolvedValue({
      transcript: { background: [{ speaker: "J", text: "x", timestamp: "1" }] },
      form_data: {},
      saved_at: "2026-12-17T08:50:00Z",
    });
    render(<ResumeCard decisionDraft={null} decisionHref={decisionHref} />);
    expect(await screen.findByText(/Dictation draft/)).toBeTruthy();
    expect(getLiveDraft).toHaveBeenCalledTimes(1);
  });
});
