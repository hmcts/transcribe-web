import {
  type DictationSection,
  type SectionedTranscript,
  sectionEntries,
} from "@/components/audio/dictation/types";
import { normalizeOptionalEditorText } from "@/lib/editor-contracts";
import {
  type AvailableTemplate,
  type TemplateValues,
  valuesToSend,
  withPrefills,
} from "@/lib/templates-api";
import type { DecisionInputs } from "./types";

// DIAAT-539, DA-2: what the Decision tab asks the preview to build from, on `/hearing/current`
// (no stored decision exists there, 2.0.4 item 6). It is the same work, shaped the same way, as the
// submission route's body (`handleSubmitHearing` in `use-dictation.tsx`), so the document the judge
// sees is the one Submit would make: the answers with the judge's name and the stored case reference
// filled in, what was dictated for each dictated box and all of it in order, and the typed notes.
//
// Judge text. Nothing here may reach a log, an event or a trace (DIAAT-298): this only builds the
// object; the client sends it as `application/octet-stream`.

export interface DecisionInputsFrom {
  template: AvailableTemplate;
  /** The answers as typed; the prefills are added here, as the submission adds them. */
  values: TemplateValues;
  judgeName: string;
  caseReference: string | null;
  /** The sections dictated into (several only when the template has several dictated boxes). */
  dictationSections: DictationSection[];
  /** More than one section: each one's dictation goes to its own box. */
  hasSectionChoice: boolean;
  /** What was dictated, already fitted to `dictationSections`. */
  transcript: SectionedTranscript;
  /** The judge's typed notes (HTML). */
  notesHtml: string;
}

const textsOf = (transcript: SectionedTranscript, section: string): string[] =>
  sectionEntries(transcript, section)
    .map((entry) => entry.text.trim())
    .filter(Boolean);

export function buildDecisionInputs(from: DecisionInputsFrom): DecisionInputs {
  const {
    template,
    values,
    judgeName,
    caseReference,
    dictationSections,
    hasSectionChoice,
    transcript,
    notesHtml,
  } = from;
  const answers = withPrefills(template, values, judgeName, caseReference);
  const sections =
    hasSectionChoice && template.sections
      ? Object.fromEntries(
          template.sections.map((section, index) => [
            section.tag,
            textsOf(transcript, dictationSections[index]?.key ?? ""),
          ])
        )
      : undefined;
  return {
    template_id: template.id,
    // DIAAT-339: the version the work was started with makes the document.
    ...(template.revision && { template_revision: template.revision }),
    values: valuesToSend(template, answers),
    transcript: dictationSections.flatMap((section) =>
      textsOf(transcript, section.key)
    ),
    ...(sections && { sections }),
    notes: normalizeOptionalEditorText(notesHtml),
  };
}
