import { BOX_KEY_PREFIX } from "@/components/audio/dictation/types";
import {
  type AvailableTemplate,
  fittingValue,
  hasAnswers,
  ownValue,
  type TemplateFormField,
  type TemplateValue,
  type TemplateValues,
} from "@/lib/templates-api";

// DIAAT-559, workspace-17 (S-4.3, SD-15): what changing the template does to what the judge has
// entered. Nothing is deleted: an answer the new template does not ask is kept, by its box tag,
// and given back when a template asks it again. Pure, so the table tests hold every case.

/** The most new questions the dialog names; the rest are counted. */
export const NEW_QUESTIONS_SHOWN = 8;

export interface PlannedQuestion {
  tag: string;
  label: string;
}

export interface PlannedNewQuestion extends PlannedQuestion {
  required: boolean;
}

export interface TemplateChangePlan {
  /** Answered questions the new template asks too (same box tag), in its order. */
  carried: PlannedQuestion[];
  /** Answered questions it does not ask: kept in case the judge switches back. */
  notUsed: PlannedQuestion[];
  /** Questions it asks that have no answer yet, in its order. */
  newQuestions: PlannedNewQuestion[];
  /** Dictation, by section label: what stays in its sections, and what stays in the notes but
   * is not printed (workspace-13). Nothing is moved or deleted either way. */
  dictation: { carried: string[]; notPrinted: string[] };
  /** The answers to show for the new template. */
  nextValues: TemplateValues;
  /** The answers to keep: every answer not shown, so none is lost. */
  nextKept: TemplateValues;
}

const isAnswered = (value: TemplateValue | undefined): boolean =>
  hasAnswers({ answer: value });

/** The value as the new question's control can hold it, whole: a choice no longer offered, or a
 * kind of answer the control cannot show, does not carry (it is kept under its tag instead). */
function fitsField(field: TemplateFormField, value: TemplateValue): boolean {
  const fitted = fittingValue(field, value);
  if (fitted === undefined || fitted === null) return false;
  return (
    !(Array.isArray(value) && Array.isArray(fitted)) ||
    fitted.length === value.length
  );
}

/**
 * What changing from `from` to `to` does.
 *
 * - `values`: the answers on the page now (for `from`). `from` is null for answers kept for a
 *   template that is no longer offered (DIAAT-414): their labels are their tags.
 * - `kept`: answers already kept from earlier changes; they are given back when `to` asks them.
 * - `wordsBySection`: words dictated, by section key (`box:<tag>` for a template's box), so the
 *   dialog can say what happens to the dictation.
 *
 * An answer carries by box tag. Where both have an answer for a tag, the page's own wins.
 */
export function planTemplateChange(
  from: AvailableTemplate | null,
  to: AvailableTemplate,
  values: TemplateValues,
  kept: TemplateValues,
  wordsBySection: Readonly<Record<string, number>> = {}
): TemplateChangePlan {
  const toField = new Map(to.fields.map((field) => [field.tag, field]));
  const fromLabel = new Map(
    (from?.fields ?? []).map((field) => [field.tag, field.label])
  );

  // The page's answers, then the kept ones the page does not have (own properties only: a tag
  // can be "__proto__").
  const pool = new Map<string, { value: TemplateValue; current: boolean }>();
  for (const [tag, value] of Object.entries(kept)) {
    if (value !== undefined && isAnswered(value)) {
      pool.set(tag, { value, current: false });
    }
  }
  for (const [tag, value] of Object.entries(values)) {
    if (value !== undefined && isAnswered(value)) {
      pool.set(tag, { value, current: true });
    }
  }

  const carriedTags = new Set<string>();
  for (const [tag, { value }] of pool) {
    const field = toField.get(tag);
    if (field && fitsField(field, value)) carriedTags.add(tag);
  }

  // A question the judge emptied on purpose (a judge's name cleared) stays emptied when the new
  // template asks it too: an own, empty answer is the page's, not a gap to prefill.
  const emptied = Object.entries(values).filter(
    ([tag, value]) =>
      value !== undefined && !isAnswered(value) && toField.has(tag)
  );
  const nextValues: TemplateValues = Object.fromEntries([
    ...emptied,
    ...to.fields.flatMap((field) =>
      carriedTags.has(field.tag)
        ? [[field.tag, pool.get(field.tag)?.value] as const]
        : []
    ),
  ]);
  const nextKept: TemplateValues = Object.fromEntries(
    [...pool].flatMap(([tag, { value }]) =>
      carriedTags.has(tag) ? [] : [[tag, value] as const]
    )
  );

  const carried = to.fields
    .filter((field) => carriedTags.has(field.tag))
    .map(({ tag, label }) => ({ tag, label }));
  // Only what the judge sees answered now is "not used"; answers kept from before stay kept
  // without being listed again.
  const notUsed = [...pool]
    .filter(([tag, { current }]) => current && !carriedTags.has(tag))
    .map(([tag]) => ({ tag, label: fromLabel.get(tag) ?? tag }));
  const orderedNotUsed = [
    ...(from?.fields ?? []).flatMap((field) => {
      const entry = notUsed.find((q) => q.tag === field.tag);
      return entry ? [entry] : [];
    }),
    ...notUsed.filter((q) => !fromLabel.has(q.tag)),
  ];
  const newQuestions = to.fields
    .filter((field) => !carriedTags.has(field.tag))
    .map(({ tag, label, required }) => ({ tag, label, required }));

  return {
    carried,
    notUsed: orderedNotUsed,
    newQuestions,
    dictation: dictationEffect(from, to, wordsBySection),
    nextValues,
    nextKept,
  };
}

/** What happens to the dictation (it is never moved or deleted: workspace-13 lists what the
 * template in use does not print as "Not printed"). */
function dictationEffect(
  from: AvailableTemplate | null,
  to: AvailableTemplate,
  wordsBySection: Readonly<Record<string, number>>
): { carried: string[]; notPrinted: string[] } {
  const toTags = new Set((to.sections ?? []).map((section) => section.tag));
  const labelOf = new Map(
    [...(from?.sections ?? []), ...(to.sections ?? [])].map((section) => [
      section.tag,
      section.label,
    ])
  );
  const carried: string[] = [];
  const notPrinted: string[] = [];
  const has = (key: string) => (ownValue(wordsBySection, key) ?? 0) > 0;

  // The new template's own sections, in its order, that hold words.
  for (const section of to.sections ?? []) {
    if (has(`${BOX_KEY_PREFIX}${section.tag}`)) carried.push(section.label);
  }
  for (const key of Object.keys(wordsBySection)) {
    if (!has(key)) continue;
    if (key.startsWith(BOX_KEY_PREFIX)) {
      const tag = key.slice(BOX_KEY_PREFIX.length);
      if (!toTags.has(tag)) notPrinted.push(labelOf.get(tag) ?? tag);
    } else {
      // Dictation with no section of its own (one section, or before the template's were
      // known): it joins the new template's first section, so it is printed.
      carried.push("Dictation");
    }
  }
  return { carried: [...new Set(carried)], notPrinted };
}

/** The sentence for "Your dictation" in the dialog. */
export function dictationSummary(plan: TemplateChangePlan): string {
  const { carried, notPrinted } = plan.dictation;
  const verb = (names: string[], one: string, many: string) =>
    names.length === 1 ? one : many;
  const parts: string[] = [];
  if (carried.length > 0) {
    parts.push(
      `${carried.join(", ")} ${verb(carried, "carries", "carry")} over.`
    );
  }
  if (notPrinted.length > 0) {
    parts.push(
      `${notPrinted.join(", ")} ${verb(notPrinted, "stays", "stay")} in your notes but won’t be printed.`
    );
  }
  if (notPrinted.length === 0) parts.push("Nothing is lost.");
  return parts.join(" ");
}
