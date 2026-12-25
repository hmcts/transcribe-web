"use client";

import Link from "next/link";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { useAddAnswer } from "@/lib/decision/add-answer-context";
import {
  type ChipKind,
  chipHiddenText,
  chipKindOf,
  gapsByTag,
} from "@/lib/decision/checklist";
import type { Block, Gap } from "@/lib/decision/types";
import { ROUTES } from "@/lib/routes";

// DIAAT-541, DA-17, DA-18: what stands in the text where a box has nothing to print. On screen only:
// the Word file prints the marker (`[label]`), and the brackets here say the same without colour.
//
//  - a required question with no answer, or an answer that does not fit: a button, `[label]`, which adds it;
//  - a dictated box with no words: a link, "Dictate “label”", to that section of Notes;
//  - an optional question with no answer, or a BenchNotes box with nothing yet: muted, not focusable
//    (`EmptyChip` in `document-block.tsx`).
// A chip is never inside a `role="textbox"` (DA-18): none of these blocks is one.

interface GapChipsValue {
  gaps: ReadonlyMap<string, Gap>;
  hearingId: string;
  /** Issued, or any read only view: the text keeps its markers and nothing opens an editor. */
  readOnly: boolean;
}

const GapChipsContext = createContext<GapChipsValue | null>(null);

/** What `DocumentView` wraps the page in so that every block can find its gap. */
export function GapChipsProvider({
  gaps,
  hearingId,
  readOnly,
  children,
}: {
  gaps: readonly Gap[];
  hearingId: string;
  readOnly: boolean;
  children: ReactNode;
}) {
  const value = useMemo(
    () => ({ gaps: gapsByTag(gaps), hearingId, readOnly }),
    [gaps, hearingId, readOnly]
  );
  return (
    <GapChipsContext.Provider value={value}>
      {children}
    </GapChipsContext.Provider>
  );
}

/** The chip kind of a block on this page, or null (no provider, nothing missing, or read only). */
function useChip(block: Block): { kind: ChipKind; gap?: Gap } | null {
  const ctx = useContext(GapChipsContext);
  if (!ctx) return null;
  const gap = ctx.gaps.get(block.tag);
  const kind = chipKindOf(block, gap);
  return kind ? { kind, gap } : null;
}

function QuestionChip({
  block,
  kind,
  gap,
}: {
  block: Block;
  kind: "question" | "invalid";
  gap: Gap | undefined;
}) {
  const { open } = useAddAnswer();
  return (
    <button
      type="button"
      className="decision-slot"
      data-tag={block.tag}
      data-add-answer="chip"
      data-chip={kind}
      data-state={block.state}
      onClick={() => open(block.tag)}
    >
      {`[${block.label}]`}{" "}
      <span className="sr-only">{chipHiddenText(kind, gap)}</span>
    </button>
  );
}

function DictateChip({
  block,
  hearingId,
}: {
  block: Block;
  hearingId: string;
}) {
  return (
    <Link
      href={ROUTES.workspace(hearingId, "notes", block.tag)}
      className="decision-slot"
      data-tag={block.tag}
      data-chip="dictated"
      data-state={block.state}
    >
      {`Dictate “${block.label}”`}
    </Link>
  );
}

/**
 * The button or link that stands where a block prints its marker, or null when the block prints
 * something, is not interactive (an optional box), or the page is read only. The caller then prints
 * the block as it is.
 */
export function usePlaceholderChip(block: Block): ReactNode | null {
  const ctx = useContext(GapChipsContext);
  const chip = useChip(block);
  if (!ctx || ctx.readOnly || !chip) return null;
  if (chip.kind === "question" || chip.kind === "invalid") {
    return <QuestionChip block={block} kind={chip.kind} gap={chip.gap} />;
  }
  if (chip.kind === "dictated") {
    return <DictateChip block={block} hearingId={ctx.hearingId} />;
  }
  return null;
}
