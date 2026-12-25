import "server-only";

import { publicationMode } from "@/lib/content/publication";

/**
 * The accessibility statement as data (DIAAT-566c, S-9.3, D16).
 *
 * The text is the GOV.UK model statement, as the prototype has it
 * (`views.accessibility`), in the product's spelling "BenchNotes" (D19).
 * Everything the model leaves in square brackets is a typed `placeholder`, not
 * a string with brackets in it: the page renders each one as a visible,
 * labelled gap, and `statementComplete()` is false while any is left.
 *
 * Nothing in a placeholder is a claim. Wording that says what testing was done,
 * who did it, or how fast anyone will reply is work the accessibility lead and
 * the audit supplier own, and is filled in by `content-12`, not invented here.
 */

/** A gap a named person fills in. Never shown as if it were real text. */
export type Placeholder = {
  type: "placeholder";
  /** Stable name, so a test or a review can point at one gap. */
  id: string;
  /** What is needed, in plain English. Shown after "To complete:". */
  needs: string;
  /** Who owns the answer. Shown, so the gap is not anonymous. */
  owner: "accessibility lead" | "audit supplier" | "service owner";
  /**
   * Draft wording that is a claim about work not yet done. Shown, marked as a
   * draft, under the gap; it is not the statement until a person confirms it.
   */
  draft?: string;
};

export type Inline =
  | { type: "text"; text: string }
  | { type: "bold"; text: string }
  | { type: "link"; text: string; href: string }
  /** The support contact: filled from `supportContact()` by the page (D21). */
  | { type: "support" }
  | Placeholder;

export type Block =
  | { type: "p"; content: Inline[] }
  | { type: "ul"; items: Inline[][] }
  | { type: "h2" | "h3"; text: string }
  | Placeholder;

const text = (value: string): Inline => ({ type: "text", text: value });
const link = (value: string, href: string): Inline => ({
  type: "link",
  text: value,
  href,
});
const p = (...content: Inline[]): Block => ({ type: "p", content });

export const EASS_URL = "https://www.equalityadvisoryservice.com/";
export const WCAG_URL = "https://www.w3.org/TR/WCAG22/";
export const ABILITYNET_URL = "https://mcmw.abilitynet.org.uk/";

export const DRAFT_EYEBROW = "Draft for the redesigned service";
export const DRAFT_NOTICE =
  "This is a draft. It must be completed after the built service has had an accessibility audit. Don’t publish it as it is.";
export const STATEMENT_TITLE = "Accessibility statement for BenchNotes";

export const ACCESSIBILITY_STATEMENT: readonly Block[] = [
  p(
    text(
      "This statement applies to BenchNotes, run by HM Courts & Tribunals Service (HMCTS). We want as many people as possible to be able to use it. For example, that means you should be able to:"
    )
  ),
  {
    type: "ul",
    items: [
      [
        text(
          "change colours, contrast levels and fonts using browser or device settings"
        ),
      ],
      [text("zoom in up to 400% without the text spilling off the screen")],
      [
        text(
          "navigate most of the service using just a keyboard or speech recognition software, such as Dragon"
        ),
      ],
      [
        text(
          "listen to most of the service using a screen reader, such as JAWS, NVDA or VoiceOver"
        ),
      ],
    ],
  },
  p(text("We’ve also made the text as simple as possible to understand.")),
  p(
    link("AbilityNet", ABILITYNET_URL),
    text(
      " has advice on making your device easier to use if you have a disability."
    )
  ),

  { type: "h2", text: "How accessible this service is" },
  {
    type: "placeholder",
    id: "how-accessible",
    needs:
      "list, in plain English, anything that isn’t fully accessible and who it affects. Only after the audit.",
    owner: "accessibility lead",
  },
  {
    type: "placeholder",
    id: "dictation-and-transcripts",
    needs:
      "check during the audit and list if needed: dictation needs speech, so say how someone can type instead; and say that automatic transcripts and the word confidence shown are not the official record of proceedings. Verify in the built Notes editor that someone can type instead before this is written.",
    owner: "accessibility lead",
  },

  { type: "h2", text: "Feedback and contact information" },
  p(
    text(
      "If you need information in a different format, or you find a problem not listed here, contact the BenchNotes team. "
    ),
    { type: "support" },
    text(" We’ll consider your request and get back to you in "),
    {
      type: "placeholder",
      id: "response-days",
      needs:
        "the number of days. This is a commitment the service makes, so the accessibility lead decides it",
      owner: "accessibility lead",
    },
    text(" days.")
  ),

  { type: "h2", text: "Reporting accessibility problems with this service" },
  // "You can also use Give feedback on any page." is left out until the
  // feedback entry is live everywhere this page is read (DIAAT-461, D13).
  p(
    text(
      "We’re always looking to improve the accessibility of this service. If you find any problems not listed on this page, or think we’re not meeting accessibility requirements, contact the BenchNotes team. "
    ),
    { type: "support" }
  ),

  { type: "h2", text: "Enforcement procedure" },
  p(
    text(
      "The Equality and Human Rights Commission (EHRC) is responsible for enforcing the Public Sector Bodies (Websites and Mobile Applications) (No. 2) Accessibility Regulations 2018 (the “accessibility regulations”). If you’re not happy with how we respond to your complaint, "
    ),
    link("contact the Equality Advisory and Support Service (EASS)", EASS_URL),
    text(".")
  ),

  {
    type: "h2",
    text: "Technical information about this service’s accessibility",
  },
  p(
    text(
      "HMCTS is committed to making its services accessible, in accordance with the Public Sector Bodies (Websites and Mobile Applications) (No. 2) Accessibility Regulations 2018."
    )
  ),
  { type: "h3", text: "Compliance status" },
  p(
    text("This service is "),
    {
      type: "placeholder",
      id: "compliance-level",
      needs: "one of “fully”, “partially” or “not”, chosen after the audit",
      owner: "accessibility lead",
    },
    text(" compliant with the "),
    link("Web Content Accessibility Guidelines version 2.2", WCAG_URL),
    text(" AA standard"),
    {
      type: "placeholder",
      id: "compliance-reason",
      needs:
        "“, due to the non-compliances listed below” if the service is not fully compliant, otherwise nothing",
      owner: "accessibility lead",
    },
    text(".")
  ),

  { type: "h2", text: "Non-accessible content" },
  p(
    text(
      "The content listed below is non-accessible for the following reasons."
    )
  ),
  { type: "h3", text: "Non-compliance with the accessibility regulations" },
  {
    type: "placeholder",
    id: "non-compliance",
    needs:
      "for each problem: what it is, the WCAG success criterion it fails, and when it will be fixed",
    owner: "audit supplier",
  },
  { type: "h3", text: "Disproportionate burden" },
  {
    type: "placeholder",
    id: "disproportionate-burden",
    needs:
      "only if a disproportionate burden assessment has been done; otherwise remove this heading",
    owner: "accessibility lead",
  },
  {
    type: "h3",
    text: "Content that’s not within the scope of the accessibility regulations",
  },
  {
    type: "placeholder",
    id: "out-of-scope",
    needs:
      "for example Word documents made before a certain date, if any are not accessible; otherwise remove this heading",
    owner: "accessibility lead",
  },

  { type: "h2", text: "What we’re doing to improve accessibility" },
  {
    type: "placeholder",
    id: "improvement-plan",
    needs: "the plan and dates for fixing the problems listed above",
    owner: "accessibility lead",
  },

  { type: "h2", text: "Preparation of this accessibility statement" },
  p(
    text("This statement was prepared on "),
    {
      type: "placeholder",
      id: "prepared-on",
      needs: "the date it was prepared",
      owner: "accessibility lead",
    },
    text(". It was last reviewed on "),
    {
      type: "placeholder",
      id: "reviewed-on",
      needs: "the date it was last reviewed",
      owner: "accessibility lead",
    },
    text(".")
  ),

  { type: "h2", text: "How we tested this service" },
  // The method below is a claim about work not yet done, so it is draft text
  // inside a placeholder: it keeps the statement incomplete until content-12
  // confirms what the audit did.
  {
    type: "placeholder",
    id: "how-tested",
    needs:
      "when the service was last tested, who carried out the test, what was tested, and the methods actually used",
    owner: "audit supplier",
    draft:
      "This service was last tested on [date]. The test was carried out by [who]. We tested [what]: automated checks (axe-core with the HMCTS Test Centre of Excellence rule tags), manual keyboard testing, and testing with screen readers and speech recognition.",
  },
];

function inlinePlaceholders(inline: Inline): Placeholder[] {
  return inline.type === "placeholder" ? [inline] : [];
}

/** Every placeholder left in the statement, inside paragraphs and lists too. */
export function placeholdersIn(blocks: readonly Block[]): Placeholder[] {
  return blocks.flatMap((block) => {
    switch (block.type) {
      case "placeholder":
        return [block];
      case "p":
        return block.content.flatMap(inlinePlaceholders);
      case "ul":
        return block.items.flatMap((item) => item.flatMap(inlinePlaceholders));
      default:
        return [];
    }
  });
}

/** True only when no placeholder is left: the statement can say it is final. */
export function statementComplete(
  blocks: readonly Block[] = ACCESSIBILITY_STATEMENT
): boolean {
  return placeholdersIn(blocks).length === 0;
}

/**
 * What `/accessibility` shows (D16). Fails closed, in three states:
 *  - "hidden": `ACCESSIBILITY_STATEMENT` is unset or unrecognised: 404.
 *  - "draft": `preview`, or `published` while a placeholder is left: the draft
 *    notice, `noindex`.
 *  - "published": `published` and nothing left to complete.
 */
export type StatementView = "hidden" | "draft" | "published";

export function statementView(
  blocks: readonly Block[] = ACCESSIBILITY_STATEMENT
): StatementView {
  const mode = publicationMode("accessibility");
  if (mode === "unset") return "hidden";
  if (mode === "published" && statementComplete(blocks)) return "published";
  return "draft";
}
