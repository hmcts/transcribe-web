import type { PublicationMode } from "@/lib/content/publication";

/**
 * The structure of the new privacy notice (DIAAT-567a, D17).
 *
 * Every word of legal text comes from the data protection officer. Until it
 * arrives each section is a typed placeholder, so `privacyNoticeComplete()` is
 * false and the notice can never be presented as final by accident. Do not put
 * legal wording, a controller name, an address, a retention period or a lawful
 * basis in this file: write a `text` block only when the DPO has supplied it.
 */

/** Text the DPO has supplied and approved. */
export type NoticeTextBlock = { placeholder: false; paragraphs: string[] };

/**
 * Text the DPO still has to supply. `covers` names what the section must
 * cover; `hints` are things BenchNotes does that the legacy notice does not
 * mention, for the DPO to decide on. Neither is legal text.
 */
export type NoticePlaceholderBlock = {
  placeholder: true;
  covers: string;
  hints?: string[];
};

export type NoticeBlock = NoticeTextBlock | NoticePlaceholderBlock;

export type NoticeSection = {
  id: string;
  heading: string;
  blocks: NoticeBlock[];
};

export type PrivacyNoticeContent = NoticeSection[];

/** Eight sections, in the order of the prototype (l.4867). */
export const PRIVACY_NOTICE: PrivacyNoticeContent = [
  {
    id: "who-we-are",
    heading: "Who we are and why we use your data",
    blocks: [
      {
        placeholder: true,
        covers:
          "Must name the correct data controller, the purposes of using personal data, the lawful basis, and the basis for any sensitive personal data.",
      },
    ],
  },
  {
    id: "data-we-use",
    heading: "The data we use",
    blocks: [
      {
        placeholder: true,
        covers: "Must list the personal data the service uses.",
        hints: [
          "Screen and voice feedback recordings that people send from the service.",
          "Dictation audio and its transcripts.",
          "Notes and decision drafts, if they are kept beyond a working session.",
          "Names of parties and others that appear in a hearing.",
          "Conversations with an assistant, if one is ever offered.",
        ],
      },
    ],
  },
  {
    id: "who-we-share-with",
    heading: "Who we share it with",
    blocks: [
      {
        placeholder: true,
        covers:
          "Must name the recipients of personal data and the processors the service relies on.",
      },
    ],
  },
  {
    id: "how-long-we-keep-it",
    heading: "How long we keep it",
    blocks: [
      {
        placeholder: true,
        covers:
          "Must give a retention period for each kind of data. The retention rule is still being decided.",
      },
    ],
  },
  {
    id: "your-rights",
    heading: "Your rights",
    blocks: [
      {
        placeholder: true,
        covers: "Must set out the rights people have over their personal data.",
      },
    ],
  },
  {
    id: "international-transfers",
    heading: "International transfers",
    blocks: [
      {
        placeholder: true,
        covers:
          "Must say whether personal data is transferred outside the UK, and the protection that applies.",
      },
    ],
  },
  {
    id: "how-to-complain",
    heading: "How to complain",
    blocks: [
      {
        placeholder: true,
        covers: "Must say how to make a complaint.",
      },
    ],
  },
  {
    id: "contact-details",
    heading: "Contact details",
    blocks: [
      {
        placeholder: true,
        covers:
          "Must give the contact details of the data controller and of the data protection officer.",
      },
    ],
  },
];

/**
 * True only when no section has a placeholder left and every section carries
 * text. Fails closed: an empty notice is not complete.
 */
export function privacyNoticeComplete(
  notice: PrivacyNoticeContent = PRIVACY_NOTICE
): boolean {
  return (
    notice.length > 0 &&
    notice.every(
      (section) =>
        section.blocks.length > 0 &&
        section.blocks.every((block) => !block.placeholder)
    )
  );
}

export type PrivacyView = "legacy" | "draft" | "final";

/**
 * Which privacy page to show for a publication mode:
 *  - unset: today's (legacy) notice;
 *  - preview: the new structure, marked as a draft;
 *  - published: the new structure as final, but only when nothing is left to
 *    write; otherwise it is the draft (never present placeholders as final).
 */
export function privacyView(
  mode: PublicationMode,
  notice: PrivacyNoticeContent = PRIVACY_NOTICE
): PrivacyView {
  if (mode === "unset") return "legacy";
  if (mode === "published" && privacyNoticeComplete(notice)) return "final";
  return "draft";
}
