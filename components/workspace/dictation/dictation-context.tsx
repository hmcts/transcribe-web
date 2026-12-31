"use client";

import { createContext, useContext } from "react";
import type { SectionedTranscript } from "@/components/audio/dictation/types";
import type { DecisionInputs } from "@/lib/decision/types";
import type {
  AvailableTemplate,
  TemplateValue,
  TemplateValues,
} from "@/lib/templates-api";

/**
 * What the Decision tab reads of the dictation, read only (DIAAT-539, decision-11): the inputs a
 * preview of the document is made from, and the text a judge with no template can copy out.
 *
 *  - `loading`: the templates (or the draft's own template version) are still being read.
 *  - `ready`: `inputs` are the work as Submit would send it.
 *  - `no-template`: no template is chosen, or the judge chose "None": there is no document.
 *  - `template-unavailable`: the template the draft was started with could not be loaded.
 */
export interface DecisionInputsState {
  phase: "loading" | "ready" | "no-template" | "template-unavailable";
  inputs: DecisionInputs | null;
  /** Everything dictated, by section, as the dock's Copy text copies it. */
  transcript: SectionedTranscript;
  /** The typed notes (HTML), printed after the last dictated section. */
  notesHtml: string;
}

/**
 * `setAnswer` changed the answers on the page but did not write them: the draft is not being written
 * (an earlier draft is waiting to be restored or discarded, or is still being looked for, or saving
 * has stopped). The answer exists only on the page, so nothing may say it is stored.
 */
export class AnswerNotStoredError extends Error {
  constructor(readonly reason: "restore_pending" | "checking" | "stopped") {
    super(`The answer was not stored (${reason})`);
    this.name = "AnswerNotStoredError";
  }
}

/**
 * The Details answers, for the Decision tab's Add dialog (DIAAT-541, decision-13b, AC 3.2.3). The
 * dialog asks one question with the same control as Details and saves through `setAnswer`, which is
 * Details' own change of answers, so there is one save path: the live-draft autosave on
 * `/hearing/current`, the hearing's own store on a hearing.
 */
export interface DecisionAnswers {
  /** The template the answers are for; null with none. */
  template: AvailableTemplate | null;
  /**
   * The answers as Details shows them: the judge's name and the hearing's case reference stand in
   * the questions that start with them until the judge answers.
   */
  values: TemplateValues;
  /** Where the judge changes the name a question starts with (Your details). */
  yourDetailsHref?: string;
  /**
   * Answer one question. It changes the answers as Details' form does and writes the draft now:
   * resolves once the answer is stored, rejects with the store's failure (the answer stays on the
   * page and the autosave keeps trying) or with `AnswerNotStoredError` when nothing was written. `undefined` clears the answer.
   */
  setAnswer: (tag: string, value: TemplateValue | undefined) => Promise<void>;
  /**
   * Show answers the server has already stored (a decision restore, DIAAT-543 AC 5.1.3) as Details'
   * own change of answers: the draft is not written now (the case reference follows the first text
   * answer, as when the judge types it). `null` clears an answer. The hearing's store then finds the
   * workspace saved since and puts only this page's own changes on top, so the restored answers are
   * kept. Before Details has its template the answers wait for it.
   */
  applyStoredAnswers?: (
    changes: Record<string, unknown>
  ) => void | Promise<void>;
  /** Save what Details and Notes hold now; resolves whether nothing is left unsaved. */
  flush?: () => Promise<boolean>;
  /** Run an operation with Details' and Notes' saves held until it ends (a restore, DIAAT-543). */
  holdSaves?: <T>(operation: () => Promise<T>) => Promise<T>;
}

/**
 * What the dictation workspace (workspace-12) tells the tabs and the shell around it, on
 * `/hearing/current`. The Notes and Details tab bodies (workspace-13, 16) and the header read
 * it; the one dictation session is owned above them (SD-22), so none of them holds dictation
 * state of its own.
 */
export interface DictationContextValue {
  /** The chosen template's name; null with no template (a general dictation). */
  templateName: string | null;
  /** A hearing form is chosen, so there is a hearing to submit (otherwise copy the text out). */
  canSubmit: boolean;
  isSubmitting: boolean;
  /** Submit the hearing, as the Submit hearing button of `/record` does. */
  submitHearing: () => Promise<void>;
  /**
   * Throw away the dictation, notes, hearing answers and their saved draft. Asks nothing: the
   * caller confirms first. Refused (with a message) while recording.
   */
  discardDraft: () => Promise<void>;
  /** Required answers still empty (0 with no template). */
  missingCount: number;
  /** Words dictated, in all sections; the notes are not counted. */
  wordCount: number;
  /** Recording was started and not paused (intent; a speech alert says it is not healthy). */
  isRecordingActive: boolean;
  /** Something has been dictated. */
  hasDictation: boolean;
  /**
   * Copy the dictation and notes out (DIAAT-333). The dock's "Copy text" calls this; a hearing
   * with no template ends here.
   */
  copyText: () => Promise<void>;
  /**
   * Ask to clear the dictation after it was copied out (DIAAT-333): opens the named "Clear the
   * dictation?" dialog (workspace-27), whose confirm runs the live handler, which refuses while
   * recording and when words were added since the copy. The dock's "Clear dictation" calls this.
   */
  clearDictation: () => Promise<void>;
  /** The text has been copied out and not cleared since: the dock then offers "Clear dictation". */
  hasCopiedText: boolean;
  /** What the Decision tab reads (see `DecisionInputsState`). Absent from a context that predates it. */
  decisionInputs?: DecisionInputsState;
  /** The answers, for the Add dialog (decision-13b). Absent from a context that predates it. */
  answers?: DecisionAnswers;
  /**
   * Details and Notes as stored (DIAAT-539 AC 1.1.7): the Decision tab of a hearing is made from
   * what was saved, so it saves what is waiting before it reads, and reads again when a save lands.
   */
  workSaved?: WorkSaved;
}

export interface WorkSaved {
  /** Saves what is waiting now; resolves whether nothing is left unsaved. */
  flush: () => Promise<boolean>;
  /** When the last save landed (ms); null before the first. */
  savedAt: number | null;
  /** When the saved work was last deleted (ms); null before the first deletion. */
  deletedAt?: number | null;
  /**
   * The step (`lib/step`) at which what is stored last changed: a save landed or the work was
   * deleted. A read of the decision that started at a later step has it.
   */
  storedStep?: () => number;
  /**
   * How many times what is stored has changed (a save landed, the work was deleted): it changes on
   * each, so two in the same millisecond are two.
   */
  changes?: number;
}

const DictationContext = createContext<DictationContextValue | null>(null);

export const DictationContextProvider = DictationContext.Provider;

/** The dictation of the workspace around the caller; null outside one (and on `/record`). */
export function useDictationContext(): DictationContextValue | null {
  return useContext(DictationContext);
}

/**
 * The inputs the Decision tab builds its preview from, and the text it copies out (decision-11).
 * Read only: it changes nothing in the dictation. Null outside a workspace that holds a dictation.
 */
export function useDecisionInputs(): DecisionInputsState | null {
  return useContext(DictationContext)?.decisionInputs ?? null;
}

/**
 * The Details answers the Add dialog reads and writes (decision-13b). Null outside a workspace that
 * holds a dictation: the Add buttons then open the question in Details instead.
 */
export function useDecisionAnswers(): DecisionAnswers | null {
  return useContext(DictationContext)?.answers ?? null;
}

/** Details and Notes as stored (DIAAT-539 AC 1.1.7). Null outside a workspace that holds a dictation. */
export function useWorkSaved(): WorkSaved | null {
  return useContext(DictationContext)?.workSaved ?? null;
}
