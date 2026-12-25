import { NEW_RULE } from "@/lib/template-editing";
import {
  type AdminTemplate,
  isAsked,
  LIST_TYPES,
  type TemplateBox,
  type TemplateContentList,
  type TemplateField,
  type TemplateFieldType,
} from "@/lib/templates-api";

/**
 * The problems summary and the boxes with no field yet of the Fields step (DIAAT-563 T-4, S-6.7,
 * templates-31), apart from the components so they can be tested without drawing them.
 */

/** The ids of the controls a problem can be fixed with. The pane's controls own them (`te-type`
 * and `te-label` in `field-pane`, the others in the settings); the unset box's own are here. */
export const NEW_TYPE_CONTROL_ID = "te-newtype";
export const NEW_LABEL_CONTROL_ID = "te-newlabel";

/** Put in `ControlTarget.ids` for "the first row of the list of boxes". */
export const BOX_LIST_TARGET = "@box-list";

/** One line of the summary: the API's message and what it says fixes it. */
export interface ProblemLink {
  message: string;
  /** The box (its tag) the problem is about; null for one about the template. */
  tag: string | null;
  /** The API's `setting`: `field`, `label`, `options`, `list`, `question`, `same_as`, `rule`,
   * `dictated`, `other`. */
  setting: string;
  /** The paragraph, 1-based, of a `rule` problem. */
  index?: number;
}

/**
 * What the summary lists, in the API's order. The API's saved copy says it with `problem_items`
 * (the messages of `problems` and the content-list problems a save also checks); an API from
 * before them has only `problems`, which have no setting. A refused save answers with the
 * messages only: each is matched to the saved copy's item of the same words, to find its
 * setting, and a message it has none for links to the field's label.
 */
export function problemLinksOf(
  template: AdminTemplate,
  refused: readonly string[] | null
): ProblemLink[] {
  const items = template.problem_items;
  const known = (message: string): ProblemLink =>
    items?.find((item) => item.message === message) ?? {
      message,
      tag: null,
      setting: "other",
    };
  if (refused) return refused.map(known);
  if (items) return items.map((item) => ({ ...item }));
  return template.problems.map(known);
}

/** Where focus goes for a problem: the first of `ids` that is on the page. */
export interface ControlTarget {
  /** The box to show first (null: leave the one shown). */
  tag: string | null;
  ids: string[];
}

/**
 * The control that fixes a problem (prototype `tesel` with `data-to`), falling back to the
 * label and then to the type, which every box has. A problem about the template (`dictated`: it
 * has no dictated section) goes to the Field type of the first box that could be made one, else
 * to the list of boxes.
 */
export function controlTargetOf(
  link: ProblemLink,
  fields: readonly TemplateField[]
): ControlTarget {
  const fallback = ["te-label", "te-type"];
  switch (link.setting) {
    case "field":
      return { tag: link.tag, ids: [NEW_TYPE_CONTROL_ID, ...fallback] };
    case "label":
      return { tag: link.tag, ids: fallback };
    case "options":
      return { tag: link.tag, ids: ["te-options", ...fallback] };
    case "list":
      return { tag: link.tag, ids: ["te-list", ...fallback] };
    case "question":
      return { tag: link.tag, ids: ["te-question", ...fallback] };
    case "same_as":
      return { tag: link.tag, ids: ["te-sameAs", ...fallback] };
    case "rule":
      return {
        tag: link.tag,
        ids: [`te-rule${Math.max(1, link.index ?? 1) - 1}`, ...fallback],
      };
    case "dictated": {
      const candidate = fields.find(
        (f) => !isAsked(f.type) || f.type === "text"
      );
      return candidate
        ? { tag: candidate.tag, ids: ["te-type"] }
        : { tag: null, ids: [BOX_LIST_TARGET] };
    }
    default:
      return { tag: link.tag, ids: fallback };
  }
}

/** The boxes of the file that no field of the working copy fills, in file order. */
export function boxesWithoutField(
  boxes: readonly TemplateBox[],
  fields: readonly TemplateField[]
): TemplateBox[] {
  const filled = new Set(fields.map((f) => f.tag));
  return boxes.filter((box) => !filled.has(box.key));
}

/** "ReferenceNumber" becomes "Reference number" (the prototype's starting label). */
export function labelFromTag(tag: string): string {
  const words = tag
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^./, (c) => c.toUpperCase())
    .replace(/ ([A-Z])/g, (_, c: string) => ` ${c.toLowerCase()}`);
  return words || tag;
}

/** The type a box starts with when the API suggested none: from what Word says it is. */
export function startingTypeOf(
  box: TemplateBox,
  proposal: TemplateField | undefined
): TemplateFieldType {
  if (proposal?.type) return proposal.type;
  return box.kind === "dropdown" || box.kind === "date" ? box.kind : "text";
}

/** Why the type was suggested, as the unset box says it (prototype line 3417). */
export function proposalHint(
  proposal: TemplateField | undefined,
  lists: readonly TemplateContentList[]
): string {
  const list = proposal?.content_list
    ? lists.find((l) => l.id === proposal.content_list)
    : undefined;
  if (proposal?.type === "from_list" && proposal.part && list) {
    const part = list.parts.find((p) => p.id === proposal.part);
    if (part) {
      return `Its tag is the “${part.name}” part of the “${list.name}” list, so we suggest printing it.`;
    }
  }
  if (
    list &&
    (proposal?.type === "dropdown" || proposal?.type === "multi_select")
  ) {
    return `Its tag matches the “${list.name}” list, so we suggest asking for its items.`;
  }
  return "We’ve suggested a type from the Word content control.";
}

/**
 * The field "Create field" adds. With the type the API suggested it is the API's proposal with
 * the chosen label (its list, part, prefill and the rest come with it). With another type the
 * settings of the suggested one do not apply, so it starts as any new field of that type does:
 * asked unless BenchNotes fills it, the box's own options for a choice, a paragraph to write for
 * written text.
 */
export function newFieldFor(
  box: TemplateBox,
  proposal: TemplateField | undefined,
  type: TemplateFieldType,
  label: string
): TemplateField {
  const name = label.trim() || labelFromTag(box.key);
  if (proposal && proposal.type === type) {
    return {
      ...proposal,
      tag: box.key,
      label: name,
      options: [...(proposal.options ?? [])],
    };
  }
  return {
    tag: box.key,
    label: name,
    type,
    required: isAsked(type),
    options: LIST_TYPES.includes(type) ? [...box.options] : [],
    source: null,
    ...(type === "written" && { rules: [NEW_RULE] }),
  };
}
