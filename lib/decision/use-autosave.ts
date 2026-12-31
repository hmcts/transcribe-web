"use client";

import { useRouter } from "next/navigation";
import {
  type FocusEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { showsPlaceholder } from "@/components/workspace/decision/editable-block";
import { useLeaveGuard } from "@/hooks/use-leave-guard";
import { getDecision, resetBlock, saveBlock } from "./api";
import { DecisionError } from "./errors";
import type { Block, DecisionDocument } from "./types";

// DIAAT-539 AC 1.2.2, DIAAT-543, S-5.4, AC-X15, D24: saving what the judge types in the decision.
//
// WHEN: 2 s after the last input in a block, or when focus leaves the block, or when the page is
// hidden (`visibilitychange`), or when the tab is left (the save is awaited before an in-app
// navigation; if it fails the leave guard asks), or when the tab unmounts.
//
// HOW: one request in flight per decision. A later edit waits behind it and the latest text wins (a
// block's text is replaced, never queued). Every save sends the last known `version` (the concurrency
// token); a save's answer is the new document, which the page takes (`apply`), so the toolbar, the
// checklist and the next `version` follow.
//
// FAILURE (D24: never auto-dismiss, never lose): the text stays on screen and in `dirty`; `failure`
// says which block and how; Try again (`retry`) or the next edit tries again. A 401 says the judge was
// signed out.
//
// CONFLICT (409 `decision_changed`: the decision changed in another window): nothing is overwritten
// and nothing is discarded. The block keeps the judge's text and shows a notice with two choices:
// `keepMine` saves it again against the new version (so it becomes a newer version) and `takeLatest`
// drops the local text and shows the server's. A block that has a conflict is not saved until chosen.
//
// RESET (DA-11): a block the judge edited whose source has changed since shows "Details has changed
// since you edited this box" with "Use the filled-in text". `resetEdit` sends `DELETE .../edit` with
// the last known `version`, behind any save in flight (one request at a time), and the block's own
// waiting save is held while it is out so that it cannot write the old words back. Success: the
// document is applied, the box's words are drawn again, and any local words for the box are dropped
// (words typed while the request was out are kept and saved next). A 409 `decision_changed`: nothing
// was reset, the document it carries is applied, and the box says so (`resets`). Any other failure
// says so and keeps the judge's words; the judge presses the button again.
//
// No judge text goes to the console, telemetry or the audit trail from here (DIAAT-298).

/** The pause after the last input before a block is saved. */
export const AUTOSAVE_DELAY_MS = 2000;

/** What the leave guard says (the spec's words). */
export const LEAVE_MESSAGE =
  "You have changes that haven't been saved. Leave anyway?";

export type SaveFailureKind = "failed" | "signed_out" | "issued";

export interface SaveFailure {
  tag: string;
  /** The block's label, for the sentence "Your changes to “<label>”...". */
  label: string;
  kind: SaveFailureKind;
}

/** The sentence under the toolbar while a save has failed. Persistent: it never goes by itself (D24). */
export function failureMessage(failure: SaveFailure): string {
  const changes = `Your changes to “${failure.label}” haven't been saved.`;
  if (failure.kind === "signed_out") {
    return `You've been signed out. ${changes}`;
  }
  if (failure.kind === "issued") {
    return `This decision has been issued somewhere else. ${changes} Your text is still here.`;
  }
  return `${changes} Your text is still here.`;
}

/** Why a reset of a block's edit did not happen (`busy`: it is on its way). */
export type ResetStatus =
  | "busy"
  | "changed"
  | "failed"
  | "signed_out"
  | "issued";

export interface AutosaveConflict {
  tag: string;
  label: string;
}

export interface AutosaveView {
  /** True while a block holds words the server does not (typed, saving, failed or in conflict). */
  unsaved: boolean;
  /** The first block whose save failed, or null. */
  failure: SaveFailure | null;
  /** Blocks whose decision changed elsewhere, by tag. */
  conflicts: Record<string, AutosaveConflict>;
  /** A number per block that is bumped to make the block draw the server's words again (`takeLatest`). */
  redraw: Record<string, number>;
  /** Blocks with a reset in flight or one that did not happen, by tag. */
  resets: Record<string, ResetStatus>;
}

const EMPTY_VIEW: AutosaveView = {
  unsaved: false,
  failure: null,
  conflicts: {},
  redraw: {},
  resets: {},
};

export interface UseAutosaveOptions {
  /** The hearing the decision belongs to; null where nothing can be stored (`/hearing/current`). */
  hearingId: string | null;
  /** The decision the page holds now. */
  document: DecisionDocument | null;
  /** Takes a document a write answered with (`useDecision().apply`). */
  apply: (document: DecisionDocument) => void;
  /** Forces read only, as the page does for `/hearing/current`. */
  readOnly?: boolean;
}

export interface UseAutosave extends AutosaveView {
  /** A block's paragraphs, on every input and on blur. Nothing is sent for text that is not changed. */
  onParagraphs: (tag: string, paragraphs: string[]) => void;
  /** The server's words for a block that has local edits differ: a change somewhere else (or an echo of our own save). */
  onServerValueChange: (tag: string, serverParagraphs: string[]) => void;
  /** Focus left something in the document: the block it left is saved at once, unless focus stayed inside it. */
  onGroupBlur: (event: FocusEvent<HTMLElement>) => void;
  /** Try every unsaved block again now. */
  retry: () => Promise<void>;
  /**
   * Save everything unsaved now and resolve once it has been tried. True when nothing is left unsaved
   * (also none failed or in conflict). Call it before anything that leaves or changes the decision.
   */
  flush: () => Promise<boolean>;
  /** Run an operation with no save starting until it ends (a save already out is waited for first). */
  hold: <T>(operation: () => Promise<T>) => Promise<T>;
  /** Conflict: save the judge's text again against the decision as it is now. */
  keepMine: (tag: string) => Promise<void>;
  /** Conflict: drop the judge's text for the block and show the server's. */
  takeLatest: (tag: string) => Promise<void>;
  /**
   * DA-11: take the block's edit away so that it follows the filled-in text again (a new version).
   * True when it did; false when it did not (`resets[tag]` says why), and the judge's words stay.
   */
  resetEdit: (tag: string) => Promise<boolean>;
}

interface Entry {
  hearingId: string;
  paragraphs: string[];
}

const same = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((text, i) => text === b[i]);

/** What the block's textbox holds when it is as the server has it (a marker is a placeholder, not words). */
function baselineOf(block: Block | undefined): string[] {
  if (!block || showsPlaceholder(block, false)) return [];
  return block.paragraphs.map((paragraph) => paragraph.text);
}

function textsOf(block: Block | undefined): string[] | null {
  return block ? block.paragraphs.map((paragraph) => paragraph.text) : null;
}

/**
 * A save's answer can come after a newer one the page took (a quote from Ask, DIAAT-545): the page
 * keeps the newer document, and the next save goes on from its version, not from the older answer's.
 */
function newerVersion(
  answered: number | null,
  held: DecisionDocument | null | undefined
): number | null {
  return typeof answered === "number" && typeof held?.version === "number"
    ? Math.max(answered, held.version)
    : answered;
}

/**
 * Whether a failed request may still have been done on the server: no answer at all (a timeout, a
 * dropped connection: the client's status 0) or a gateway's 502, 503 or 504. The API's own refusals
 * and 500s rolled back, and an error that is not the client's was never sent.
 */
export function mayHaveCommitted(error: unknown): boolean {
  if (!(error instanceof DecisionError)) return false;
  return (
    error.status === 0 ||
    error.status === 502 ||
    error.status === 503 ||
    error.status === 504
  );
}

export function useAutosave({
  hearingId,
  document,
  apply,
  readOnly = false,
}: UseAutosaveOptions): UseAutosave {
  const router = useRouter();
  const [view, setView] = useState<AutosaveView>(EMPTY_VIEW);

  // The machine lives in refs: timers and requests outlive a render and must read the latest.
  const dirty = useRef(new Map<string, Entry>());
  const due = useRef(new Set<string>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  // The words of a block as the server had them when it first became dirty.
  const bases = useRef(new Map<string, string[]>());
  // The words the server answered with for our last save of a block, to tell our own echo from a change elsewhere.
  const acks = useRef(new Map<string, string[]>());
  const conflicts = useRef(new Map<string, { fresh: boolean }>());
  const failures = useRef(new Map<string, SaveFailureKind>());
  const redraw = useRef(new Map<string, number>());
  const resets = useRef(new Map<string, ResetStatus>());
  const running = useRef<Promise<void> | null>(null);
  const alive = useRef(true);
  const published = useRef(JSON.stringify(EMPTY_VIEW));

  const documentRef = useRef(document);
  documentRef.current = document;
  const hearingRef = useRef(hearingId);
  hearingRef.current = hearingId;
  const applyRef = useRef(apply);
  applyRef.current = apply;
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;
  const routerRef = useRef(router);
  routerRef.current = router;
  const versionRef = useRef<number | null>(document?.version ?? null);

  // The machine: every function below reads refs only, so it is made once and stays the same.
  const machine = useMemo(() => {
    const labelOf = (tag: string) =>
      documentRef.current?.blocks[tag]?.label ?? tag;

    const publish = () => {
      if (!alive.current) return;
      const firstFailure = [...failures.current.entries()][0];
      const next: AutosaveView = {
        unsaved: dirty.current.size > 0 || conflicts.current.size > 0,
        failure: firstFailure
          ? {
              tag: firstFailure[0],
              label: labelOf(firstFailure[0]),
              kind: firstFailure[1],
            }
          : null,
        conflicts: Object.fromEntries(
          [...conflicts.current.keys()].map((tag) => [
            tag,
            { tag, label: labelOf(tag) },
          ])
        ),
        redraw: Object.fromEntries(redraw.current),
        resets: Object.fromEntries(resets.current),
      };
      const key = JSON.stringify(next);
      if (key === published.current) return;
      published.current = key;
      setView(next);
    };

    const canSave = () => {
      const doc = documentRef.current;
      return (
        !readOnlyRef.current &&
        hearingRef.current !== null &&
        doc !== null &&
        doc.state !== "issued" &&
        doc.view === undefined
      );
    };

    const clearTimer = (tag: string) => {
      const timer = timers.current.get(tag);
      if (timer) clearTimeout(timer);
      timers.current.delete(tag);
    };

    const forget = (tag: string) => {
      clearTimer(tag);
      due.current.delete(tag);
      dirty.current.delete(tag);
      bases.current.delete(tag);
      acks.current.delete(tag);
      conflicts.current.delete(tag);
      failures.current.delete(tag);
    };

    const flagConflict = (tag: string, fresh: boolean) => {
      clearTimer(tag);
      due.current.delete(tag);
      conflicts.current.set(tag, { fresh });
    };

    /** One block's text to the server. Never throws: a failure becomes `failures` or `conflicts`. */
    const saveOne = async (tag: string) => {
      const entry = dirty.current.get(tag);
      due.current.delete(tag);
      if (!entry) return;
      if (!canSave()) {
        // Issued (or an old version) while text was waiting: it cannot be saved, and it is not dropped.
        if (documentRef.current?.state === "issued") {
          failures.current.set(tag, "issued");
          publish();
        }
        return;
      }
      try {
        const answer = await saveBlock(
          entry.hearingId,
          tag,
          entry.paragraphs,
          versionRef.current
        );
        // The tab moved to another hearing while this was out: its answer is not this page's.
        if (entry.hearingId !== hearingRef.current) return;
        versionRef.current = newerVersion(answer.version, documentRef.current);
        // A newer decision came in meanwhile (a quote, another tab's save) with other words in this box:
        // this answer is not what the box now holds on the server, so the words are not taken as saved.
        // They stay waiting, in conflict with the newer words, for the judge to choose.
        const held = documentRef.current;
        const theirs =
          held &&
          typeof held.version === "number" &&
          typeof answer.version === "number" &&
          held.version > answer.version
            ? textsOf(held.blocks[tag])
            : undefined;
        const answered = textsOf(answer.blocks[tag]);
        if (theirs && answered && !same(theirs, answered)) {
          const latest = dirty.current.get(tag) ?? entry;
          if (same(latest.paragraphs, theirs)) {
            // The words waiting are what the newer decision already holds: nothing to save, nothing to choose.
            forget(tag);
            acks.current.set(tag, theirs);
            publish();
            return;
          }
          bases.current.set(tag, theirs);
          failures.current.delete(tag);
          flagConflict(tag, true);
          publish();
          return;
        }
        acks.current.set(tag, textsOf(answer.blocks[tag]) ?? entry.paragraphs);
        failures.current.delete(tag);
        conflicts.current.delete(tag);
        // Words typed while the request was out stay dirty and are saved next.
        if (dirty.current.get(tag) === entry) {
          dirty.current.delete(tag);
          bases.current.delete(tag);
        } else {
          bases.current.set(tag, textsOf(answer.blocks[tag]) ?? []);
        }
        applyRef.current(answer);
      } catch (caught) {
        if (entry.hearingId !== hearingRef.current) return;
        const error = caught instanceof DecisionError ? caught : null;
        if (error?.code === "decision_changed") {
          const server = error.document;
          if (server) {
            versionRef.current = server.version;
            // A different block the judge has typed in may have changed there too: never overwrite it.
            for (const other of dirty.current.keys()) {
              if (other === tag || conflicts.current.has(other)) continue;
              const theirs = textsOf(server.blocks[other]);
              const known = bases.current.get(other);
              if (theirs && known && !same(theirs, known)) {
                flagConflict(other, true);
              }
            }
            applyRef.current(server);
          }
          flagConflict(tag, server !== undefined);
        } else if (error?.status === 401) {
          failures.current.set(tag, "signed_out");
        } else if (error?.code === "decision_issued") {
          failures.current.set(tag, "issued");
        } else {
          failures.current.set(tag, "failed");
        }
      }
      publish();
    };

    /** Save whatever is due, one request at a time, until nothing is. */
    const pump = (): Promise<void> => {
      if (running.current) return running.current;
      // Nothing due: nothing to start. (A loop that ends before it is stored in `running` would
      // leave a finished promise there, and every later pump would return it and never save.)
      if (due.current.size === 0) return Promise.resolve();
      // From here the loop awaits `saveOne` at least once, so it cannot end before it is stored.
      const loop = (async () => {
        try {
          for (;;) {
            const next = due.current.values().next();
            if (next.done) break;
            await saveOne(next.value);
          }
        } finally {
          running.current = null;
        }
      })();
      running.current = loop;
      return loop;
    };

    const markDue = (tag: string, force = false) => {
      if (!dirty.current.has(tag)) return;
      if (conflicts.current.has(tag) && !force) return;
      clearTimer(tag);
      due.current.add(tag);
      void pump();
    };

    const schedule = (tag: string) => {
      clearTimer(tag);
      timers.current.set(
        tag,
        setTimeout(() => {
          timers.current.delete(tag);
          markDue(tag);
        }, AUTOSAVE_DELAY_MS)
      );
    };

    const onParagraphs = (tag: string, paragraphs: string[]) => {
      const doc = documentRef.current;
      const id = hearingRef.current;
      if (!canSave() || !doc || id === null) return;
      const held = dirty.current.get(tag);
      // Blur reports the words again: the same words are not a new edit (a new entry would make a
      // save in flight look out of date, and the same text would be stored twice).
      if (held && same(held.paragraphs, paragraphs)) return;
      if (!held) {
        // Focus and blur, or an input that changed nothing, is not an edit: no save, no version (DA-12).
        const baseline = baselineOf(doc.blocks[tag]);
        if (same(paragraphs, baseline)) return;
        bases.current.set(tag, baseline);
      }
      dirty.current.set(tag, { hearingId: id, paragraphs });
      // A block in conflict keeps the text and waits for the judge's choice; so does one the server
      // refused as issued (a retry cannot work).
      if (
        !conflicts.current.has(tag) &&
        failures.current.get(tag) !== "issued"
      ) {
        schedule(tag);
      }
      publish();
    };

    const onServerValueChange = (tag: string, serverParagraphs: string[]) => {
      const entry = dirty.current.get(tag);
      if (!entry || conflicts.current.has(tag)) return;
      const echo = acks.current.get(tag);
      // Our own save coming back, or the same words: nothing changed elsewhere.
      if (echo && same(echo, serverParagraphs)) return;
      // The words the server had when the block went dirty: only labels or marks changed elsewhere.
      const base = bases.current.get(tag);
      if (base && same(base, serverParagraphs)) return;
      if (same(entry.paragraphs, serverParagraphs)) return;
      // The decision changed elsewhere under words the judge has not saved: ask, never overwrite.
      flagConflict(tag, true);
      publish();
    };

    const onGroupBlur = (event: FocusEvent<HTMLElement>) => {
      const target = event.target;
      const group =
        target instanceof Element
          ? target.closest('[data-slot="decision-block"]')
          : null;
      if (!(group instanceof HTMLElement)) return;
      const next = event.relatedTarget;
      // Focus moved inside the same block (its chip, a notice): it has not left.
      if (next instanceof Node && group.contains(next)) return;
      const tag = group.dataset.tag;
      if (tag) markDue(tag);
    };

    const flushAll = () => {
      for (const tag of [...dirty.current.keys()]) markDue(tag);
    };

    const flush = async () => {
      flushAll();
      await pump();
      // Another request had the turn (a quote, a reset): the saves it held back go after it.
      while (running.current) await running.current;
      return (
        dirty.current.size === 0 &&
        conflicts.current.size === 0 &&
        failures.current.size === 0
      );
    };

    const retry = async () => {
      await flush();
    };

    /**
     * Run `operation` with no save starting until it ends (a save already out is waited for first).
     * Words typed meanwhile wait and are saved when it ends, against the document it left (DIAAT-545:
     * a quote from Ask is not answered over by a save that was sent before it).
     */
    /** Go on from a decision an operation answered with (or read after one): its token, and the words waiting measured against it. */
    const goOnFrom = (answered: Partial<DecisionDocument> | null) => {
      if (typeof answered?.version !== "number") return;
      // The newest of the answer and what the page holds: its token goes on, and the words waiting are
      // measured against its boxes (as the box would hold them), not against an older answer.
      const held = documentRef.current;
      const newest =
        held &&
        typeof held.version === "number" &&
        held.version > answered.version
          ? held
          : (answered as DecisionDocument);
      versionRef.current = newest.version ?? versionRef.current;
      for (const tag of [...dirty.current.keys()]) {
        const block = newest.blocks?.[tag];
        if (!block) continue;
        // The last save's words are not this answer's: a quote taken out can bring them back.
        acks.current.delete(tag);
        onServerValueChange(tag, baselineOf(block));
      }
    };

    const hold = async <T>(operation: () => Promise<T>): Promise<T> => {
      // One request at a time, as a reset takes it: wait for the saves in flight, then take the turn.
      while (running.current) await running.current;
      let result: T | undefined;
      let failure: { error: unknown } | null = null;
      const job: Promise<void> = (async () => {
        try {
          // Called after the turn is taken, so one that throws at once still lets the turn go.
          result = await Promise.resolve().then(operation);
          // The operation's answer is the decision now (a quote): saves after it go on from its version,
          // and a box it changed under words not saved yet is a conflict (the judge chooses), never saved over.
          goOnFrom(result as Partial<DecisionDocument> | null);
        } catch (error) {
          failure = { error };
        }
        let resume = true;
        if (
          failure &&
          mayHaveCommitted((failure as { error: unknown }).error)
        ) {
          // No answer came (a timeout, a gateway's 502 to 504): the operation may have been done, and its
          // version is not known. The decision is read before the saves go on, so they are not sent with a
          // token it has moved past (a refusal, and a conflict where nobody else changed anything).
          const id = hearingRef.current;
          try {
            if (id === null) throw new Error("no hearing");
            const latest = await getDecision(id);
            applyRef.current(latest);
            goOnFrom(latest);
          } catch {
            // Not read either: the words waiting are kept, not sent; Try again sends them once it can.
            resume = false;
            for (const tag of dirty.current.keys()) {
              due.current.delete(tag);
              clearTimer(tag);
              failures.current.set(tag, "failed");
            }
          }
        }
        running.current = null;
        publish();
        // The saves it held back go now; the caller does not wait for them.
        if (resume) void pump();
      })();
      running.current = job;
      await job;
      if (failure) throw (failure as { error: unknown }).error;
      return result as T;
    };

    /**
     * The hearing changed within this hook: what was typed for the old one is saved against the old
     * one's own version (best effort, in order, outside the page's state: nothing of it is applied
     * to the new hearing's document), and the page starts with nothing unsaved.
     */
    const leaveHearing = (version: number | null) => {
      const leaving = [...dirty.current.entries()].filter(
        ([tag]) => !conflicts.current.has(tag)
      );
      for (const tag of [...timers.current.keys()]) clearTimer(tag);
      due.current.clear();
      dirty.current.clear();
      bases.current.clear();
      acks.current.clear();
      conflicts.current.clear();
      failures.current.clear();
      redraw.current.clear();
      resets.current.clear();
      versionRef.current = null;
      publish();
      if (readOnlyRef.current || leaving.length === 0) return;
      void (async () => {
        let known = version;
        for (const [tag, entry] of leaving) {
          try {
            const answer = await saveBlock(
              entry.hearingId,
              tag,
              entry.paragraphs,
              known
            );
            known = answer.version;
          } catch {
            return;
          }
        }
      })();
    };

    /** The decision as it is now, taken by the page, for its `version`. False when it could not be read. */
    const readLatest = async (tag: string): Promise<boolean> => {
      const id = hearingRef.current;
      if (id === null) return false;
      try {
        const latest = await getDecision(id);
        versionRef.current = latest.version;
        applyRef.current(latest);
        return true;
      } catch {
        failures.current.set(tag, "failed");
        publish();
        return false;
      }
    };

    const keepMine = async (tag: string) => {
      const conflict = conflicts.current.get(tag);
      if (!conflict) return;
      // The refusal did not bring the decision as it is now: read it for its `version`.
      if (!conflict.fresh) {
        if (!(await readLatest(tag))) return;
        conflict.fresh = true;
      }
      markDue(tag, true);
      await pump();
      publish();
    };

    const takeLatest = async (tag: string) => {
      const conflict = conflicts.current.get(tag);
      if (conflict && !conflict.fresh && !(await readLatest(tag))) return;
      forget(tag);
      redraw.current.set(tag, (redraw.current.get(tag) ?? 0) + 1);
      publish();
    };

    /** The reset's request, once it is this one's turn. Never throws: a failure becomes `resets`. */
    const sendReset = async (tag: string, held: Entry | undefined) => {
      const id = hearingRef.current;
      if (id === null || !canSave()) {
        resets.current.set(
          tag,
          documentRef.current?.state === "issued" ? "issued" : "failed"
        );
        return false;
      }
      try {
        const answer = await resetBlock(id, tag, versionRef.current);
        if (id !== hearingRef.current) return false;
        versionRef.current = newerVersion(answer.version, documentRef.current);
        const texts = textsOf(answer.blocks[tag]) ?? [];
        resets.current.delete(tag);
        const typedSince = dirty.current.get(tag);
        // A newer decision came in meanwhile with other words in this box: what was typed during the
        // reset is not saved over them unasked; it stays waiting, in conflict with the newer words.
        const newest = documentRef.current;
        const theirs =
          newest &&
          typeof newest.version === "number" &&
          typeof answer.version === "number" &&
          newest.version > answer.version
            ? textsOf(newest.blocks[tag])
            : undefined;
        if (
          typedSince &&
          typedSince !== held &&
          theirs &&
          !same(theirs, texts)
        ) {
          if (same(typedSince.paragraphs, theirs)) {
            // What was typed is what the newer decision already holds: nothing to save, nothing to choose.
            forget(tag);
            acks.current.set(tag, theirs);
            return true;
          }
          bases.current.set(tag, theirs);
          failures.current.delete(tag);
          flagConflict(tag, true);
          return true;
        }
        if (typedSince && typedSince !== held) {
          // Typed while the request was out: kept, and saved next against the reset decision.
          acks.current.set(tag, texts);
          bases.current.set(tag, baselineOf(answer.blocks[tag]));
          conflicts.current.delete(tag);
          failures.current.delete(tag);
          schedule(tag);
        } else {
          forget(tag);
          redraw.current.set(tag, (redraw.current.get(tag) ?? 0) + 1);
        }
        applyRef.current(answer);
        return true;
      } catch (caught) {
        if (id !== hearingRef.current) return false;
        const error = caught instanceof DecisionError ? caught : null;
        if (error?.code === "decision_changed") {
          if (error.document) {
            versionRef.current = error.document.version;
            applyRef.current(error.document);
          }
          resets.current.set(tag, "changed");
        } else if (error?.status === 401) {
          resets.current.set(tag, "signed_out");
        } else if (error?.code === "decision_issued") {
          resets.current.set(tag, "issued");
        } else {
          resets.current.set(tag, "failed");
        }
        return false;
      }
    };

    const resetEdit = async (tag: string): Promise<boolean> => {
      if (resets.current.get(tag) === "busy") return false;
      resets.current.set(tag, "busy");
      // The block's own waiting save must not write the old words back after the reset.
      clearTimer(tag);
      due.current.delete(tag);
      publish();
      // One request at a time: wait for the saves in flight, then take the turn.
      while (running.current) await running.current;
      const held = dirty.current.get(tag);
      let ok = false;
      const job: Promise<void> = (async () => {
        try {
          ok = await sendReset(tag, held);
        } finally {
          running.current = null;
        }
        // The words of other blocks (or this one, when the reset did not happen) waiting behind it.
        if (!ok && dirty.current.has(tag) && !conflicts.current.has(tag)) {
          schedule(tag);
        }
        publish();
        await pump();
      })();
      running.current = job;
      await job;
      return ok;
    };

    /** A refused reset is only said while its notice is: the block follows its sources again, or was never edited. */
    const settleResets = () => {
      let changed = false;
      for (const [tag, status] of [...resets.current]) {
        if (status === "busy") continue;
        if (documentRef.current?.blocks[tag]?.source_changed) continue;
        resets.current.delete(tag);
        changed = true;
      }
      if (changed) publish();
    };

    return {
      settleResets,
      onParagraphs,
      onServerValueChange,
      onGroupBlur,
      flushAll,
      leaveHearing,
      flush,
      retry,
      hold,
      keepMine,
      takeLatest,
      resetEdit,
    };
  }, []);
  const { flushAll, flush, leaveHearing, settleResets } = machine;

  // The hearing changed within this hook (a new decision): save the old one's words against the old
  // one's version and start clean. Declared before the version effect, which would replace the
  // version first. (The first run is the hearing the hook started with: nothing to leave.)
  const hearingSeen = useRef(hearingId);
  useEffect(() => {
    if (hearingSeen.current === hearingId) return;
    hearingSeen.current = hearingId;
    leaveHearing(versionRef.current);
  }, [hearingId, leaveHearing]);

  // A reset that was refused is not said once the block no longer carries the notice.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs for every new document
  useEffect(() => {
    settleResets();
  }, [document, settleResets]);

  // The page's document is the freshest word on the version, except while our own save is out.
  useEffect(() => {
    versionRef.current = document?.version ?? null;
  }, [document?.version]);

  // The page is hidden (another tab, a minimised window, a phone locked): save now.
  useEffect(() => {
    const onVisibility = () => {
      if (globalThis.document.visibilityState === "hidden") flushAll();
    };
    globalThis.document.addEventListener("visibilitychange", onVisibility);
    return () =>
      globalThis.document.removeEventListener("visibilitychange", onVisibility);
  }, [flushAll]);

  // Leaving the Decision tab saves what is waiting. The answer cannot be waited for here. (A change
  // of hearing within the hook is `leaveHearing`, above.)
  useEffect(() => {
    alive.current = true;
    return () => {
      flushAll();
      alive.current = false;
    };
  }, [flushAll]);

  // In-app links: the save is awaited first; a save that fails asks.
  const ask = useCallback(
    (href: string) => {
      void (async () => {
        const saved = await flush();
        if (saved || window.confirm(LEAVE_MESSAGE)) {
          routerRef.current.push(href);
        }
      })();
    },
    [flush]
  );
  // Closing the tab asks while anything is unsaved. Back and Forward are asked only while a save has
  // failed or is in conflict: the guard's history entry would otherwise outlive the two seconds a
  // typed edit waits (DIAAT-414), and an unmount saves what is waiting.
  useLeaveGuard(view.unsaved, LEAVE_MESSAGE, {
    beforeUnload: true,
    history: view.failure !== null || Object.keys(view.conflicts).length > 0,
    ask,
  });

  return {
    ...view,
    onParagraphs: machine.onParagraphs,
    onServerValueChange: machine.onServerValueChange,
    onGroupBlur: machine.onGroupBlur,
    retry: machine.retry,
    flush,
    hold: machine.hold,
    keepMine: machine.keepMine,
    takeLatest: machine.takeLatest,
    resetEdit: machine.resetEdit,
  };
}
