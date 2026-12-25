"use client";

import { ChevronRight } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { StageNote } from "@/components/access/stage-note";
import { FOCUS_RING } from "@/components/ui/focus";
import { type JurisdictionCard, jurisdictionCards } from "@/lib/access/choices";
import { type Assignment, assignmentKey, roleLabel } from "@/lib/access/types";
import { stageNote } from "@/lib/jurisdiction-api";
import { PRODUCT_NAME } from "@/lib/product";

// DIAAT-551a, shell-15-picker (P:471-477, 2149-2172): the first sign-in screen, "Where are
// you working today?", drawn while `redesign_front_door` is on (the live `ChooseContext`
// otherwise). It takes the same props, so `AccessProvider` keeps the save-first guard, the
// 409 handling and the reload (`switchContext`); nothing of that moves here.
//
// Phase 1 (D1, D22, D23): a person still chooses a role, because the API returns one
// active role until DIAAT-555. So a card holds one button per role, and a jurisdiction with
// one role is one button. Not built, on purpose: "Remember my choice on this device"
// (D22: no remembered choice, no preselecting), the "N open" badge (the count cannot be read
// for a jurisdiction you are not in) and "you don't need to pick a role" (false until 555).
// DIAAT-555 (shell-28-union-roles-web, D1): with `union_roles` on (`union`) a person chooses a
// jurisdiction, not a role: a jurisdiction card is one button whatever it holds, its roles are
// a plain line, and the role is not sent (`postContext`). The "All jurisdictions" card keeps a
// button for each role, because there the role is the choice (the API's `role_required`).
// TODO(551b): the checkbox and badge return.

const ALL_JURISDICTIONS = "All jurisdictions";
const FAILED = "That did not work. Check your connection and try again.";

const CARD =
  "rounded-[var(--bn-r-lg,14px)] border border-[color:var(--bn-border)] bg-[color:var(--bn-surface)] shadow-[var(--bn-shadow-1)]";
const LIFT =
  "transition-[border-color,box-shadow,transform] motion-reduce:transition-none enabled:hover:-translate-y-px enabled:hover:border-[color:var(--bn-border-strong)] enabled:hover:shadow-[var(--bn-shadow-2)] motion-reduce:enabled:hover:translate-y-0";

/** The stage note's words as the live screen says them. */
const notLive = (card: JurisdictionCard) => {
  const note = stageNote(card.where?.stage);
  return note ? ` (${note}: not live yet)` : "";
};

/** The code tile's text for "All jurisdictions", which has no code of its own. */
const ALL_CODE = "ALL";

/** The roles a card holds as one line of text: "Judge, Legal text manager". */
const rolesLine = (card: JurisdictionCard) =>
  card.roles.map((a) => roleLabel(a.role)).join(", ");

/**
 * The name of a whole-card button: what is shown, in the order it is shown (the code tile,
 * "Employment Tribunal", the stage note, the role or roles), then what is not ("not live yet"),
 * so the name starts with the visible text (WCAG 2.5.3, AC-X6): "ET Employment Tribunal Judge".
 * The jurisdiction control in the header names itself the same way (code first). A card with
 * one role reads as it always did; under the union a card with several lists them all.
 */
function cardChoiceName(card: JurisdictionCard): string {
  const note = stageNote(card.where?.stage);
  return `${card.where?.code ?? ALL_CODE} ${card.where?.name ?? ALL_JURISDICTIONS}${note ? ` ${note}` : ""} ${rolesLine(card)}${notLive(card)}`;
}

/**
 * The name of a role button on a several-role card, whose only visible text is the role. The
 * jurisdiction follows it: "Judge in Employment Tribunal".
 */
function roleChoiceName(
  card: JurisdictionCard,
  assignment: Assignment
): string {
  return `${roleLabel(assignment.role)} in ${card.where?.name ?? ALL_JURISDICTIONS}${notLive(card)}`;
}

function CodeTile({ card }: { card: JurisdictionCard }) {
  return (
    <span
      aria-hidden="true"
      className="grid size-[46px] flex-none place-items-center rounded-[12px] bg-[color:var(--bn-accent-soft)] text-[13px] font-[750] tracking-[.03em] text-[color:var(--bn-accent-text)]"
    >
      {card.where?.code ?? ALL_CODE}
    </span>
  );
}

export function ChooseJurisdiction({
  assignments,
  onChoose,
  union = false,
}: {
  assignments: Assignment[];
  onChoose: (assignment: Assignment) => Promise<void>;
  /** `union_roles` is on: a jurisdiction is chosen, not a role. */
  union?: boolean;
}) {
  const [choosing, setChoosing] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const lastChosen = useRef<string | null>(null);
  const idBase = useId();

  // A screen reader hears where it is: focus goes to the heading when the screen appears.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  // After a failure the buttons come back; the one that was pressed gets focus back, because
  // a disabled button cannot keep it.
  useEffect(() => {
    if (failed && lastChosen.current) {
      buttons.current.get(lastChosen.current)?.focus();
    }
  }, [failed]);

  const cards = jurisdictionCards(assignments);
  // A card whose role is a choice: several roles, and not a jurisdiction under the union.
  const roleIsChoice = (card: JurisdictionCard) =>
    card.roles.length > 1 && !(union && card.where);
  const severalRoles = cards.some(roleIsChoice);

  const choose = async (assignment: Assignment) => {
    const key = assignmentKey(assignment);
    lastChosen.current = key;
    setChoosing(key);
    setFailed(false);
    try {
      await onChoose(assignment);
      // The tab is reloading: the buttons stay disabled, so a second choice cannot race it.
    } catch {
      setFailed(true);
      setChoosing(null);
    }
  };

  const busy = choosing !== null;
  const register =
    (assignment: Assignment) => (el: HTMLButtonElement | null) => {
      const key = assignmentKey(assignment);
      if (el) buttons.current.set(key, el);
      else buttons.current.delete(key);
    };

  return (
    <div
      className="bn grid place-items-center py-6 text-[color:var(--bn-text)]"
      style={{
        background:
          "radial-gradient(1200px 600px at 50% -10%, var(--bn-accent-soft), transparent 70%)",
      }}
    >
      <div className="w-[min(560px,100%)]">
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="text-[30px] font-semibold leading-tight"
        >
          Where are you working today?
        </h1>
        <p className="mt-2.5 mb-6 text-[15.5px] text-[color:var(--bn-text-2)]">
          Choose where you&apos;re working. You can change it at any time from
          the top of the page.
          {severalRoles &&
            " Where you hold more than one role, choose the one you're working as."}
        </p>
        <p role="status" className="sr-only">
          {busy ? `Opening ${PRODUCT_NAME}…` : ""}
        </p>
        {failed && (
          <p role="alert" className="mb-4 text-[color:var(--bn-danger)]">
            {FAILED}
          </p>
        )}
        <ul className="flex flex-col gap-2.5">
          {cards.map((card) => {
            const name = card.where?.name ?? ALL_JURISDICTIONS;
            const [only] = card.roles;
            if (only && !roleIsChoice(card)) {
              return (
                <li key={card.key}>
                  <button
                    type="button"
                    ref={register(only)}
                    aria-label={cardChoiceName(card)}
                    disabled={busy}
                    onClick={() => choose(only)}
                    className={`${CARD} ${LIFT} ${FOCUS_RING} flex w-full items-center gap-4 px-5 py-[18px] text-left disabled:cursor-not-allowed disabled:opacity-60`}
                  >
                    <CodeTile card={card} />
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="text-[15.5px] font-semibold">
                        {name}
                        <StageNote stage={card.where?.stage} />
                      </span>
                      {/* A space between the two lines, so the words read in order as text. */}{" "}
                      <span className="text-sm text-[color:var(--bn-text-2)]">
                        {rolesLine(card)}
                      </span>
                    </span>
                    <ChevronRight
                      aria-hidden="true"
                      className="size-4 flex-none text-[color:var(--bn-text-3)]"
                    />
                  </button>
                </li>
              );
            }
            const headingId = `${idBase}-${card.key}`;
            return (
              <li key={card.key}>
                <div
                  role="group"
                  aria-labelledby={headingId}
                  className={`${CARD} px-5 py-[18px]`}
                >
                  <div className="flex items-center gap-4">
                    <CodeTile card={card} />
                    <h2 id={headingId} className="text-[15.5px] font-semibold">
                      {name}
                      <StageNote stage={card.where?.stage} />
                    </h2>
                  </div>
                  <div className="mt-3.5 flex flex-wrap gap-2">
                    {card.roles.map((assignment) => (
                      <button
                        key={assignmentKey(assignment)}
                        type="button"
                        ref={register(assignment)}
                        aria-label={roleChoiceName(card, assignment)}
                        disabled={busy}
                        onClick={() => choose(assignment)}
                        className={`${LIFT} ${FOCUS_RING} inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--bn-r,10px)] border border-[color:var(--bn-border-strong)] bg-[color:var(--bn-surface)] px-4 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-60`}
                      >
                        {roleLabel(assignment.role)}
                        <ChevronRight
                          aria-hidden="true"
                          className="size-4 text-[color:var(--bn-text-3)]"
                        />
                      </button>
                    ))}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
