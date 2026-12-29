"use client";

import { History, Loader2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  describeLegalWordingError,
  fetchLegalTextHistory,
  type LegalTextChange,
  type LegalTextSave,
} from "@/lib/admin-api";

/**
 * DIAAT-527: who changed the jurisdiction's legal wording, when, and what each list,
 * part and item was before and became, newest first. Each save is kept as it was: a
 * later change, rename or delete adds a save and never changes an earlier one. Loaded
 * a page at a time; opening the tab loads it afresh.
 */

export const LEGAL_HISTORY_INTRO =
  "Every change to the legal wording, newest first: who made it, when, what it was before and what it became. Earlier changes are kept as they were.";

type State =
  | { status: "loading" }
  | { status: "too-old" }
  | { status: "error"; message: string }
  | { status: "loaded"; saves: LegalTextSave[]; more: boolean };

function when(savedAt: string): string {
  const at = new Date(savedAt);
  return Number.isNaN(at.getTime())
    ? savedAt
    : at.toLocaleString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}

function who(save: LegalTextSave): string {
  if (!save.saved_by) return "a user no longer known";
  return save.saved_by.name || save.saved_by.email;
}

const CHANGE_LABEL: Record<LegalTextChange["change"], string> = {
  added: "Added",
  deleted: "Deleted",
  changed: "Changed",
};

/** The list, or the list and item, a run of changes is to. */
function subject(change: LegalTextChange): string {
  return change.item_title === null
    ? change.list_name
    : `${change.list_name} › ${change.item_title}`;
}

/** Consecutive changes to the same list or item, under one heading. */
function grouped(changes: LegalTextChange[]): LegalTextChange[][] {
  const groups: LegalTextChange[][] = [];
  for (const change of changes) {
    const last = groups.at(-1)?.[0];
    if (
      last &&
      last.list_id === change.list_id &&
      last.item_id === change.item_id &&
      last.change === change.change
    )
      groups.at(-1)?.push(change);
    else groups.push([change]);
  }
  return groups;
}

function Value({
  label,
  value,
}: {
  label: string;
  value: LegalTextChange["before"];
}) {
  return (
    <div className="min-w-0 flex-1 space-y-1">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      {value === null ? (
        <p className="text-sm italic text-muted-foreground">None</p>
      ) : typeof value === "boolean" ? (
        <p className="text-sm">{value ? "Yes" : "No"}</p>
      ) : Array.isArray(value) ? (
        <ol className="max-h-64 list-decimal overflow-auto rounded border bg-muted/30 py-2 pl-8 pr-2 text-sm">
          {value.map((line, index) => (
            // Lines can repeat: their place is what tells them apart.
            <li key={index}>{line}</li>
          ))}
        </ol>
      ) : (
        <p className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded border bg-muted/30 p-2 text-sm">
          {value}
        </p>
      )}
    </div>
  );
}

function ChangeRow({ change }: { change: LegalTextChange }) {
  return (
    <li className="space-y-2">
      <p className="text-sm font-medium">{change.field}</p>
      <div className="flex flex-col gap-3 md:flex-row">
        {change.change !== "added" && (
          <Value label="Previous" value={change.before} />
        )}
        {change.change !== "deleted" && (
          <Value label="Updated" value={change.after} />
        )}
      </div>
    </li>
  );
}

function SaveEntry({ save }: { save: LegalTextSave }) {
  return (
    <li className="space-y-3 rounded-md border p-4">
      <h3 className="text-sm font-semibold">
        <time dateTime={save.saved_at}>{when(save.saved_at)}</time>, by{" "}
        {who(save)}
      </h3>
      {grouped(save.changes).map((group, groupIndex) => (
        <section
          // A save never changes once kept: its changes' places are stable keys.
          key={groupIndex}
          className="space-y-2 border-l-2 pl-3"
        >
          <h4 className="flex flex-wrap items-center gap-2 text-sm">
            <span>{subject(group[0])}</span>
            <Badge
              variant={
                group[0].change === "deleted" ? "destructive" : "secondary"
              }
            >
              {CHANGE_LABEL[group[0].change]}
            </Badge>
          </h4>
          <ul className="space-y-3">
            {group.map((change, index) => (
              <ChangeRow key={index} change={change} />
            ))}
          </ul>
        </section>
      ))}
    </li>
  );
}

export function LegalTextHistory({
  label,
  heading = true,
}: {
  label?: string;
  /** False where the page around it already has the title: Manage's history drawer. */
  heading?: boolean;
}) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [loadingMore, setLoadingMore] = useState(false);
  // A load answering after the view has gone must not set its state. Set again on
  // every mount: Strict Mode runs effects twice, cleaning up in between.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    setState({ status: "loading" });
    try {
      const page = await fetchLegalTextHistory();
      if (!alive.current) return;
      setState(
        page === null
          ? { status: "too-old" }
          : { status: "loaded", saves: page.saves, more: page.more }
      );
    } catch (err) {
      if (alive.current)
        setState({
          status: "error",
          message: describeLegalWordingError(
            err,
            label,
            "The history could not be loaded"
          ),
        });
    }
  }, [label]);

  useEffect(() => {
    void load();
  }, [load]);

  async function loadOlder() {
    if (state.status !== "loaded") return;
    const last = state.saves.at(-1);
    if (!last) return;
    setLoadingMore(true);
    try {
      const page = await fetchLegalTextHistory(last.number);
      if (!alive.current || !page) return;
      setState({
        status: "loaded",
        saves: [...state.saves, ...page.saves],
        more: page.more,
      });
    } catch (err) {
      if (alive.current)
        setState({
          status: "error",
          message: describeLegalWordingError(
            err,
            label,
            "The older changes could not be loaded"
          ),
        });
    } finally {
      if (alive.current) setLoadingMore(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      {heading && (
        <div className="space-y-1">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <History className="h-5 w-5" aria-hidden />
            History
          </h2>
          <p className="text-sm text-muted-foreground">{LEGAL_HISTORY_INTRO}</p>
        </div>
      )}
      {state.status === "loading" ? (
        <p className="flex items-center gap-2 text-sm" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          Loading the history
        </p>
      ) : state.status === "too-old" ? (
        <p className="text-sm">
          The history needs the latest version of the API.
        </p>
      ) : state.status === "error" ? (
        <div
          role="alert"
          className="space-y-2 rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm"
        >
          <p className="font-medium">{state.message}</p>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            Try again
          </Button>
        </div>
      ) : state.saves.length === 0 ? (
        <p className="text-sm">
          No changes have been made since the history began.
        </p>
      ) : (
        <>
          <ol className="space-y-4" aria-label="Changes, newest first">
            {state.saves.map((save) => (
              <SaveEntry key={save.number} save={save} />
            ))}
          </ol>
          {state.more && (
            <Button
              variant="outline"
              disabled={loadingMore}
              onClick={() => void loadOlder()}
            >
              {loadingMore && (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />
              )}
              Show older changes
            </Button>
          )}
        </>
      )}
    </div>
  );
}
