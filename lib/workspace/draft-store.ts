import type { SectionedTranscript } from "@/components/audio/dictation/types";
import {
  deleteHearingWorkspace,
  getHearingWorkspace,
  isWorkspaceChanged,
  putHearingWorkspace,
} from "@/lib/hearing-workspace-api";
import {
  deleteLiveDraft,
  getLiveDraft,
  type LiveDraftApiResponse,
  putLiveDraft,
} from "@/lib/live-draft-api";
import type { DraftFormData } from "@/lib/record-draft";
import { hasAnswers } from "@/lib/templates-api";
import {
  combineWork,
  contentOf,
  type SavedWork,
} from "@/lib/workspace/combine-work";

// DIAAT-554, D30, DIAAT-558, DIAAT-559 (workspace-26): where the dictation workspace keeps the
// judge's work. One seam with two sources, so the dictation code (autosave, restore, the leave
// guards, the alerts) is the same for both and only what it reads and writes changes:
//  - `live`: the user's one live draft in this jurisdiction (`/api/live-draft`; 24 hours; the
//    page of `/hearing/current` and of `/record`). The default, and what every existing page uses.
//  - `hearing`: the hearing entity's own copy (`/api/hearing-records/<id>/workspace`; no expiry,
//    behind `hearing_records`, which the API holds off in production until D38).

export interface DraftStore {
  kind: "live" | "hearing";
  /** The saved work, or null when there is none (a failure is thrown, never a null). */
  get: () => Promise<LiveDraftApiResponse | null>;
  put: (
    transcript: SectionedTranscript,
    formData: DraftFormData
  ) => Promise<void>;
  delete: () => Promise<void>;
  /**
   * Answers the server has stored already (a decision restore put them back): taken as what this
   * page held at the last save, so they are not written again as this page's own changes, and an
   * answer another window has changed since is not overwritten with them. Tag to answer; `null` is
   * an answer cleared. The live draft has no other window to combine with: absent.
   */
  adoptAnswers?: (answers: Record<string, unknown>) => void;
}

/** The functions are looked up when called, so a test that replaces the module's exports is followed. */
export const liveDraftStore: DraftStore = {
  kind: "live",
  get: () => getLiveDraft(),
  put: (transcript, formData) => putLiveDraft(transcript, formData),
  delete: () => deleteLiveDraft(),
};

/** The form data without a template that has no answers: the page starts one by itself where there is one to use. */
function withoutUnansweredTemplate(formData: DraftFormData): DraftFormData {
  if (!formData.template || hasAnswers(formData.template.values)) {
    return formData;
  }
  const { template: _unanswered, ...rest } = formData;
  return rest;
}

type Work = SavedWork<SectionedTranscript, DraftFormData>;

/** Another window saving at the same moment, again and again, is not expected: then the autosave's own retry has it. */
const COMBINE_ATTEMPTS = 3;

/**
 * A hearing's own store. Make it once per hearing (`useMemo`): a new object is a new source.
 *
 * It remembers what the hearing holds, as last read or written here, and does not write the same
 * again. Opening a hearing puts its saved work on the page, which the autosave sees as a change:
 * written back, the hearing would count as worked on (its last activity, the order of the list) by a
 * judge who only read it.
 *
 * A template the page started by itself on work saved with none is not a change either: a template the
 * judge chooses is pinned on the hearing, and any answer to it is saved.
 *
 * The same hearing can be open in another window. A save names the one it started from, so the API
 * refuses it when the other window has saved since; what is stored is then read again and only what
 * this window changed is put on top of it (`combineWork`). `onCombined` says that has happened: the
 * page does not show the other window's changes until it is opened again.
 */
export function hearingWorkspaceStore(
  hearingId: string,
  onCombined?: () => void
): DraftStore {
  /** What is stored, as last read or written here, and what this page held then (they differ once combined). */
  let stored: Work | null = null;
  let page: Work | null = null;
  let revision: number | undefined;
  /** A save that failed with no answer from the API: it may have been stored all the same. */
  let unanswered: { page: Work; written: Work } | null = null;
  /** What is stored now came from another window, and the judge has not been told. */
  let fromElsewhere = false;

  const read = async () => {
    const saved = await getHearingWorkspace(hearingId);
    stored = saved && {
      transcript: saved.transcript,
      form_data: saved.form_data,
    };
    revision = saved?.revision;
    return saved;
  };

  /** Read again before writing over work this page may not have seen. */
  const readAgain = async () => {
    await read();
    if (
      stored &&
      unanswered &&
      contentOf(stored) === contentOf(unanswered.written)
    ) {
      page = unanswered.page;
    } else if (stored) {
      fromElsewhere = true;
    }
    unanswered = null;
  };

  const holds = (work: Work) =>
    page !== null &&
    unanswered === null &&
    (contentOf(work) === contentOf(page) ||
      (!page.form_data.template &&
        contentOf({
          ...work,
          form_data: withoutUnansweredTemplate(work.form_data),
        }) === contentOf(page)));

  return {
    kind: "hearing",
    get: async () => {
      const saved = await read();
      page = stored;
      unanswered = null;
      return saved;
    },
    put: async (transcript, formData) => {
      const mine: Work = { transcript, form_data: formData };
      if (holds(mine)) return;
      for (let attempt = 1; ; attempt += 1) {
        // Nothing was stored when this page last knew: the first save of another window may be there now.
        if (stored === null) await readAgain();
        const work: Work = stored ? combineWork(page, mine, stored) : mine;
        try {
          revision = await putHearingWorkspace(
            hearingId,
            work.transcript,
            work.form_data,
            stored ? revision : undefined
          );
        } catch (error) {
          if (!isWorkspaceChanged(error)) {
            unanswered = { page: mine, written: work };
            throw error;
          }
          if (attempt === COMBINE_ATTEMPTS) throw error;
          await readAgain();
          continue;
        }
        const combined = contentOf(work) !== contentOf(mine);
        page = mine;
        stored = work;
        unanswered = null;
        if (fromElsewhere && combined) onCombined?.();
        fromElsewhere = false;
        return;
      }
    },
    delete: async () => {
      stored = null;
      page = null;
      revision = undefined;
      unanswered = null;
      await deleteHearingWorkspace(hearingId);
    },
    adoptAnswers: (answers) => {
      const template = page?.form_data.template;
      if (!page || !template) return;
      const values: Record<string, unknown> = { ...(template.values ?? {}) };
      for (const [tag, value] of Object.entries(answers)) {
        if (value === null || value === undefined) delete values[tag];
        else values[tag] = value;
      }
      page = {
        ...page,
        form_data: {
          ...page.form_data,
          template: { ...template, values: values as typeof template.values },
        },
      };
    },
  };
}
