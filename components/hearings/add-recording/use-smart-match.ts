"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  declinedKey,
  type HearingMatch,
  isDeclined,
  markDeclined,
  matchSuggestions,
} from "@/lib/hearings/match";
import { fetchMatchSuggestions } from "@/lib/hearings/match-api";
import { normaliseCaseReference } from "@/lib/hearings/normalise";
import { useRecordingHearings } from "@/lib/hearings/use-recording-hearings";

// DIAAT-560c, D5: the state behind the smart match card. It asks the backend
// for suggestions for the typed reference 300 ms after it settles
// (`POST /api/hearing-records/matches`, the reference in the body and never the
// URL; hearings-15; the API returns only this user's hearings in this
// jurisdiction) and holds the judge's choice. The endpoint is asked only with
// `hearing_records` on: the API answers it 404 `hearing_records_off` otherwise,
// so with the flag off the hook goes straight to the client-side source and
// makes no request. When the endpoint refuses (404, 403, any failure) it falls
// back, for the rest of the page's life, to the client-side comparison over the
// user's recording hearings (hearings-12), so the upload is never blocked by a
// suggestion. There
// is no default choice: nothing is linked until the judge picks a hearing
// (D5, D2; SD-hearings-4).

export const MATCH_SETTLE_MS = 300;

export type MatchChoice =
  | { kind: "none" }
  | { kind: "add"; hearingId: string }
  | { kind: "different" };

const NONE: MatchChoice = { kind: "none" };

function useSettled(value: string, ms: number): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (value === settled) return;
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, settled, ms]);
  return settled;
}

export interface SmartMatch {
  /** The card is on screen: matches found, not declined for this file. */
  shown: boolean;
  matches: HearingMatch[];
  /** The reference the card names: the hearing's own for one match, else as typed. */
  reference: string;
  choice: MatchChoice;
  choose: (choice: MatchChoice) => void;
  /** The hearing to add to, or undefined (a new hearing). Never set without a choice. */
  hearingId: string | undefined;
  /** For `beforeSend`: the message when a choice is owed, else null. */
  refusal: () => string | null;
  /** Changes whenever the choice or the question changes (clears a stale error). */
  choiceVersion: string;
}

export function useSmartMatch({
  enabled,
  hearingRecords,
  multiDay,
  file,
  reference,
}: {
  /** False when a hearing is already the target (`?hearing=`): nothing to suggest. */
  enabled: boolean;
  /**
   * The `hearing_records` flag. Off, the match endpoint answers 404 `hearing_records_off`, so it is
   * never asked and the client-side source is used from the first keystroke.
   */
  hearingRecords: boolean;
  /**
   * The multi-day flag. Without it a second day is refused by the API, so only a hearing with no
   * recording yet (made by New hearing, possibly with a dictation) may be offered.
   */
  multiDay: boolean;
  file: File | null;
  reference: string;
}): SmartMatch {
  const active = enabled && file !== null;
  const settled = useSettled(reference, MATCH_SETTLE_MS);
  const normalised = normaliseCaseReference(settled);
  const current = normaliseCaseReference(reference) === normalised;

  // The endpoint first. Once it fails the page stays on the client-side source (no repeated calls
  // that would only fail again, no console noise on every pause in typing).
  const [failed, setFailed] = useState(false);
  const unavailable = failed || !hearingRecords;
  const [fetched, setFetched] = useState<{
    key: string;
    matches: HearingMatch[];
  } | null>(null);
  // Everything the endpoint has said on this page, by normalised reference, so that `refusal` can
  // look at what is typed now when it is not the settled reference yet.
  const seen = useRef(new Map<string, HearingMatch[]>());
  useEffect(() => {
    if (!active || unavailable || normalised === "") return;
    let stale = false;
    fetchMatchSuggestions(settled)
      .then((found) => {
        if (stale) return;
        seen.current.set(normalised, found);
        setFetched({ key: normalised, matches: found });
      })
      .catch(() => {
        if (!stale) setFailed(true);
      });
    return () => {
      stale = true;
    };
  }, [active, unavailable, normalised, settled]);

  // The fallback list is read only when needed: the endpoint failed and a second day is allowed
  // (the client-side source only knows hearings that already have a day).
  const fallback = active && unavailable && multiDay;
  const { hearings, loading } = useRecordingHearings(fallback);
  const fromEndpoint =
    active && !unavailable && fetched !== null && fetched.key === normalised
      ? fetched.matches
      : [];
  const fromList =
    fallback && !loading ? matchSuggestions(settled, hearings) : [];
  const allowed = useCallback(
    (found: HearingMatch[]) =>
      multiDay ? found : found.filter((m) => m.dayCount === 0),
    [multiDay]
  );

  // One question per file and reference: a new file or a different reference
  // starts it again (the choice is dropped, the decline is looked up once).
  const key = file ? `${declinedKey(file)}|${normalised}` : "";
  const [arrival, setArrival] = useState({ key: "", declined: false });
  if (arrival.key !== key) {
    setArrival({ key, declined: file ? isDeclined(file, settled) : false });
  }
  const declinedOnArrival = arrival.key === key && arrival.declined;

  const [chosen, setChosen] = useState<{ key: string; choice: MatchChoice }>({
    key: "",
    choice: NONE,
  });

  const matches = allowed(unavailable ? fromList : fromEndpoint);
  const shown = active && matches.length > 0 && !declinedOnArrival;

  const held = chosen.key === key ? chosen.choice : NONE;
  const choice: MatchChoice =
    held.kind === "add" && !matches.some((m) => m.id === held.hearingId)
      ? NONE
      : held;

  const choose = useCallback(
    (next: MatchChoice) => {
      if (next.kind === "different" && file) markDeclined(file, settled);
      setChosen({ key, choice: next });
    },
    [file, settled, key]
  );

  const label =
    matches.length === 1 ? matches[0].reference : settled.trim() || reference;

  const refusal = useCallback((): string | null => {
    if (!active) return null;
    const ask = (name: string) =>
      `Choose whether this is another day of ${name} or a different hearing`;
    if (!current) {
      // Sent within 300 ms of an edit: look at what is typed now.
      const live = allowed(
        unavailable
          ? fallback
            ? matchSuggestions(reference, hearings)
            : []
          : (seen.current.get(normaliseCaseReference(reference)) ?? [])
      );
      if (live.length === 0 || !file || isDeclined(file, reference)) {
        return null;
      }
      return ask(live.length === 1 ? live[0].reference : reference.trim());
    }
    return shown && choice.kind === "none" ? ask(label) : null;
  }, [
    active,
    current,
    reference,
    allowed,
    unavailable,
    fallback,
    hearings,
    file,
    shown,
    choice.kind,
    label,
  ]);

  return {
    shown,
    matches,
    reference: label,
    choice,
    choose,
    hearingId:
      shown && current && choice.kind === "add" ? choice.hearingId : undefined,
    refusal,
    choiceVersion: `${key}|${choice.kind}|${choice.kind === "add" ? choice.hearingId : ""}`,
  };
}
