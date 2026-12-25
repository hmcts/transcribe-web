import type { DecisionDocument, DecisionState } from "./types";

// DIAAT-542 (AC 4.2.1, 4.3.1 to 4.3.4), DIAAT-544, D3, D28, DA-13, DA-19: what moves a decision through
// its states, as pure functions of the state the server sent. The page never decides readiness by
// itself: `gaps` is the server's list, and every transition is a call the server answers (409
// `decision_not_ready` carries the gaps again).
//
// TODO(content): the sentences below are the spec's; the content area owns the final wording.

export type RailActionKind = "mark-ready" | "mark-issued" | "new-version";

export interface RailAction {
  kind: RailActionKind;
  label: string;
  /** `primary` only when pressing it can succeed (nothing left to finish, or ready to issue). */
  primary: boolean;
}

export interface RailContent {
  /** A line above the button, or null. */
  paragraph: string | null;
  action: RailAction;
}

export const READY_PARAGRAPH =
  "Download it for signing, or send it on. Mark it as issued once it has gone out.";
export const NOT_LINKED_NOTE =
  "This draft isn't linked to a hearing yet, so it can't be marked as ready here. Download it, or submit the hearing.";
export const READY_DONE_TEXT =
  "Ready to issue. Download it for signing, or send it on.";
export const ISSUED_DONE_TEXT = "Marked as issued";
export const NO_LONGER_READY_TEXT =
  "No longer ready: something changed. Check it and mark it ready again.";

export const NEW_VERSION_TITLE = "Make a new version?";
export const NEW_VERSION_BODY =
  "The issued decision is kept. You'll edit a new draft copy of it.";
export const KEEP_ISSUED_LABEL = "Keep it issued";
export const NEW_VERSION_LABEL = "Make a new version";

/** "New draft made from the issued decision. Saved as version 3." */
export function newVersionDoneText(version: number | null): string {
  return version === null
    ? "New draft made from the issued decision."
    : `New draft made from the issued decision. Saved as version ${version}.`;
}

/**
 * The rail's button and line under the checklist (P:2889), for a hearing with a real id.
 *  - draft (state `none` or `draft`): Mark as ready to issue, `primary` only with nothing left, and
 *    never disabled: with gaps, pressing it shows the error summary (S-5.3);
 *  - ready: the paragraph and a primary Mark as issued;
 *  - issued: a secondary Make a new version.
 */
export function railContent(
  document: Pick<DecisionDocument, "state" | "gaps">
): RailContent {
  switch (document.state) {
    case "issued":
      return {
        paragraph: null,
        action: {
          kind: "new-version",
          label: NEW_VERSION_LABEL,
          primary: false,
        },
      };
    case "ready":
      return {
        paragraph: READY_PARAGRAPH,
        action: { kind: "mark-issued", label: "Mark as issued", primary: true },
      };
    default:
      return {
        paragraph: null,
        action: {
          kind: "mark-ready",
          label: "Mark as ready to issue",
          primary: document.gaps.length === 0,
        },
      };
  }
}

export type HeaderActionKind =
  | "download"
  | "mark-issued"
  | "continue-decision"
  | "open-decision";

export interface HeaderAction {
  kind: HeaderActionKind;
  label: string;
  primary: boolean;
  /** A link to the Decision tab rather than a button that calls the server. */
  link: boolean;
}

/**
 * The header's one action for a hearing with a real id while `decision_tab` is on (DA-19, P:2343-2346):
 *  - issued: secondary Download decision;
 *  - ready: primary Mark as issued;
 *  - draft: none on the Decision tab, elsewhere a link Continue decision;
 *  - none with a template: the primary link Open decision (it only opens the tab, DA-7), not on the tab itself;
 *  - no template (or the state is not known yet): none.
 * One primary action per screen (AC-X16): the caller makes it secondary where another control is the primary.
 */
export function headerAction({
  state,
  onDecisionTab,
}: {
  /** `null`: the decision has not been read (loading, failed, not available) or the hearing has no template. */
  state: DecisionState | null;
  onDecisionTab: boolean;
}): HeaderAction | null {
  switch (state) {
    case "issued":
      return {
        kind: "download",
        label: "Download decision",
        primary: false,
        link: false,
      };
    case "ready":
      return {
        kind: "mark-issued",
        label: "Mark as issued",
        primary: true,
        link: false,
      };
    case "draft":
      return onDecisionTab
        ? null
        : {
            kind: "continue-decision",
            label: "Continue decision",
            primary: true,
            link: true,
          };
    case "none":
      // On the Decision tab the link would open the page it is on: the rail has the next step.
      return onDecisionTab
        ? null
        : {
            kind: "open-decision",
            label: "Open decision",
            primary: true,
            link: true,
          };
    default:
      return null;
  }
}
