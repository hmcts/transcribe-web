"use client";

import { Check, Inbox, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Textarea } from "@/components/ui/textarea";
import { useJurisdictionSwitchGuard } from "@/hooks/use-jurisdiction-switch-guard";
import { useLeaveGuard } from "@/hooks/use-leave-guard";
import { useManageJurisdiction } from "@/hooks/use-manage-jurisdiction";
import { notifyRequestsChanged } from "@/hooks/use-pending-request-count";
import { useStatusAfterMount } from "@/hooks/use-status-after-mount";
import { OWN_REQUEST_NOTE } from "@/lib/access/refusal-messages";
import { roleLabel } from "@/lib/access/types";
import {
  decideRequest,
  fetchPendingRequests,
  type PendingAccessRequest,
} from "@/lib/admin-access-requests-api";
import { errorMessage } from "@/lib/admin-request";
import { toast } from "@/lib/toast";
import cn from "@/lib/utils";
import { useAccess } from "@/providers/access";

/**
 * `/manage/requests` and `/manage/requests/<id>`: the access requests waiting for the
 * caller's decision (S-6.3, DIAAT-396, DIAAT-398, M-3; P:4032-4045). The same data flow as the
 * live Admin tab (`components/admin/approvals-panel.tsx`, which `/admin` keeps showing with
 * `redesign_manage` off): `fetchPendingRequests` (the API scopes it to the jurisdictions the
 * caller approves), `decideRequest`, the highlight and "not waiting" logic of the link in the
 * approvers' email, and the jurisdiction switch guard while a reason is typed.
 *
 * The reason is the approver's (`DecisionBody.reason`): there is no requester reason on a
 * request, so none is shown. Your own request has no reason box and no buttons; the API refuses
 * it anyway (403 `own_request`).
 *
 * Copy that depends on GOV.UK Notify (DIAAT-401, not provisioned, D39) is left out: the
 * prototype's "We email you when one arrives", "{name} has been told" and "They'll see this in
 * their email" are not shipped. See the `TODO(delivery)` lines below.
 */

// TODO(delivery): DIAAT-401 (GOV.UK Notify) decides whether approvers and requesters are emailed.
// Until it is confirmed, no line here says so. Prototype wording left out: empty state "We email
// you when one arrives."; reason hint "They'll see this in their email and on their access
// page"; decision toast "{name} has been told". The reason IS readable on the requester's
// access page today (`components/access/access-requests.tsx`), so the hint says only that.
export const REASON_HINT = "They can read this on their access page.";

export const REQUESTS_SUBTITLE =
  "People asking for a role in this jurisdiction. Approving gives them exactly the roles asked for. It takes effect within a few minutes, when their session next refreshes. They can read your reason, if you give one.";

export const NOT_WAITING_NOTICE =
  "That request is not waiting for your decision. It may already have been decided or withdrawn, or it may be for a jurisdiction you do not approve for.";

/** Said above the linked request: the words carry it, the ring is not the only sign (AC-X11). */
export const LINKED_REQUEST_LABEL = "The request in your email";
export const LINKED_REQUEST_ARIA = "The request you opened from your email";

const LEAVE_MESSAGE =
  "The reason you typed is not saved. If you leave now, it is lost.";

export function decidedMessage(
  decision: "approve" | "reject",
  email: string
): string {
  return `${decision === "approve" ? "Approved" : "Rejected"} the request from ${email}.`;
}

function formatTime(timestamp: string): string {
  const parsed = new Date(timestamp);
  return Number.isNaN(parsed.getTime())
    ? timestamp
    : parsed.toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}

function initials(request: PendingAccessRequest): string {
  const source = (request.requester.name || request.requester.email).trim();
  const parts = source.split(/[\s@.]+/).filter(Boolean);
  return (
    parts
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "?"
  );
}

type Decision = "approve" | "reject";

export function RequestsPage({
  requestId,
}: {
  /** The `<id>` of `/manage/requests/<id>`: the request to highlight. */
  requestId?: string | null;
}) {
  const { me } = useAccess();
  const router = useRouter();
  const jurisdiction = useManageJurisdiction();
  const myId = me?.user.id;
  const highlightRequestId = requestId ?? null;

  const [requests, setRequests] = useState<PendingAccessRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  // What was decided on this screen: the linked request just decided here is not then reported
  // as missing, and the status line keeps saying what was done until the next decision.
  const [decided, setDecided] = useState<Record<string, Decision>>({});
  const [status, setStatus] = useState<string | null>(null);
  const [leaveTo, setLeaveTo] = useState<string | null>(null);

  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const emptyRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef(new Map<string, HTMLLIElement>());
  const cardHeadingRefs = useRef(new Map<string, HTMLHeadingElement>());
  // Where focus goes after a decision: the heading of the next card, else the empty state's
  // heading, else the page's (P:4045). Applied once the list has re-rendered.
  const focusAfter = useRef<{ nextId: string | null } | null>(null);
  const focusedLink = useRef<string | null>(null);

  const typedReason = Object.values(reasons).some((r) => r.trim() !== "");
  useJurisdictionSwitchGuard({ busy: busy !== null, unsaved: typedReason });
  useLeaveGuard(typedReason, LEAVE_MESSAGE, {
    beforeUnload: true,
    // The guard is needed only while a reason is typed: no history entry that would outlive it.
    history: false,
    ask: setLeaveTo,
  });

  const load = useCallback(async () => {
    setError(null);
    try {
      setRequests(await fetchPendingRequests());
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const found =
    !!highlightRequestId &&
    !!requests?.some((request) => request.id === highlightRequestId);

  // The linked request: into view and focused, once per link (P:4044).
  useEffect(() => {
    if (!found || !highlightRequestId) return;
    if (focusedLink.current === highlightRequestId) return;
    const card = cardRefs.current.get(highlightRequestId);
    if (!card) return;
    focusedLink.current = highlightRequestId;
    card.scrollIntoView?.({ block: "center" });
    card.focus({ preventScroll: true });
  }, [found, highlightRequestId]);

  // After a decision: focus to the next card's heading, the empty state's, or the page's.
  useEffect(() => {
    const target = focusAfter.current;
    if (!target || requests === null) return;
    focusAfter.current = null;
    const next = target.nextId
      ? cardHeadingRefs.current.get(target.nextId)
      : undefined;
    const empty = emptyRef.current?.querySelector("h2");
    if (!next && empty) empty.setAttribute("tabindex", "-1");
    (next ?? empty ?? headingRef.current)?.focus();
  }, [requests]);

  async function decide(request: PendingAccessRequest, decision: Decision) {
    if (busy !== null) return;
    setBusy(request.id);
    try {
      await decideRequest(request.id, decision, reasons[request.id] ?? "");
      // The count beside Manage and the Overview read again.
      notifyRequestsChanged();
      const message = decidedMessage(decision, request.requester.email);
      // D24: the toast's words are also on the page (the status line).
      toast.success(message);
      setStatus(message);
      setDecided((d) => ({ ...d, [request.id]: decision }));
      const list = requests ?? [];
      const index = list.findIndex((r) => r.id === request.id);
      const remaining = list.filter((r) => r.id !== request.id);
      focusAfter.current = {
        nextId: remaining[Math.min(index, remaining.length - 1)]?.id ?? null,
      };
      setRequests(remaining);
      setReasons(({ [request.id]: _gone, ...rest }) => rest);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const loadingWords = useStatusAfterMount("Loading requests");
  const where = jurisdiction?.name;

  return (
    <div className="max-w-[820px] space-y-4" data-slot="manage-requests">
      <div>
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="text-2xl font-semibold tracking-tight focus:outline-none"
        >
          Access requests
        </h1>
        <p className="mt-1.5 max-w-[660px] text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]">
          {REQUESTS_SUBTITLE}
        </p>
      </div>

      {/* On the page from the first paint, so a change of its words is announced. It stays until
          the next decision. */}
      <div role="status" data-slot="requests-status">
        {status ? <Notice variant="neutral">{status}</Notice> : null}
      </div>

      {highlightRequestId && decided[highlightRequestId] && (
        <Notice variant="blue">
          You{" "}
          {decided[highlightRequestId] === "approve" ? "approved" : "rejected"}{" "}
          that request.
        </Notice>
      )}
      {highlightRequestId &&
        requests &&
        !found &&
        !decided[highlightRequestId] && (
          <Notice variant="amber">{NOT_WAITING_NOTICE}</Notice>
        )}

      {error ? (
        <Notice
          variant="red"
          role="alert"
          actions={
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void load()}
            >
              Retry
            </Button>
          }
        >
          {error}
        </Notice>
      ) : requests === null ? (
        <div className="flex justify-center py-8" role="status">
          <Loader2
            className="h-6 w-6 animate-spin text-muted-foreground motion-reduce:animate-none"
            aria-hidden
          />
          <span className="sr-only">{loadingWords}</span>
        </div>
      ) : requests.length === 0 ? (
        <div
          ref={emptyRef}
          className="rounded-[var(--bn-r-lg,14px)] border bg-[color:var(--bn-surface,hsl(var(--card)))] forced-colors:border-[CanvasText]"
        >
          <EmptyState
            icon={<Inbox />}
            title="No requests are waiting"
            description={
              where
                ? `Requests from people who ask for access to ${where} appear here.`
                : "Requests from people who ask for access appear here."
            }
          />
        </div>
      ) : (
        <ul
          className="m-0 flex list-none flex-col gap-3 p-0"
          aria-label="Requests waiting for a decision"
        >
          {requests.map((request) => {
            const isHighlighted = request.id === highlightRequestId;
            // The API refuses (403 `own_request`) to let anyone decide their own request, so it
            // is shown with the reason instead of the buttons.
            const isOwn = !!myId && request.requester.id === myId;
            const { name, email } = request.requester;
            const reasonId = `reason-${request.id}`;
            return (
              <li
                key={request.id}
                ref={(node) => {
                  if (node) cardRefs.current.set(request.id, node);
                  else cardRefs.current.delete(request.id);
                }}
                tabIndex={isHighlighted ? -1 : undefined}
                data-request-id={request.id}
                data-highlighted={isHighlighted ? "true" : undefined}
                aria-current={isHighlighted ? "true" : undefined}
                aria-label={isHighlighted ? LINKED_REQUEST_ARIA : undefined}
                className={cn(
                  "flex gap-3.5 rounded-[var(--bn-r-lg,14px)] border bg-[color:var(--bn-surface,hsl(var(--card)))] p-[18px] forced-colors:border-[CanvasText]",
                  "focus:outline-none",
                  isHighlighted &&
                    "border-primary ring-2 ring-primary focus-visible:ring-[3px] forced-colors:ring-[Highlight]"
                )}
              >
                <span
                  aria-hidden="true"
                  className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold text-[color:var(--bn-text-2,hsl(var(--foreground)))] forced-colors:border forced-colors:border-[CanvasText]"
                >
                  {initials(request)}
                </span>
                <div className="min-w-0 flex-1">
                  {isHighlighted && (
                    <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]">
                      {LINKED_REQUEST_LABEL}
                    </p>
                  )}
                  <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                    <h2
                      ref={(node) => {
                        if (node) cardHeadingRefs.current.set(request.id, node);
                        else cardHeadingRefs.current.delete(request.id);
                      }}
                      tabIndex={-1}
                      className="break-words text-[15px] font-semibold focus:outline-none"
                    >
                      {name || email}
                      {isOwn && (
                        <span className="ml-1 font-normal text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]">
                          (you)
                        </span>
                      )}
                    </h2>
                    <time
                      dateTime={request.created_at}
                      className="text-xs text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]"
                    >
                      Asked {formatTime(request.created_at)}
                    </time>
                  </div>
                  {name && (
                    <p className="break-words text-sm text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]">
                      {email}
                    </p>
                  )}
                  <p className="mt-2.5 flex flex-wrap items-center gap-1 text-sm">
                    <span>
                      Wants to work in{" "}
                      <strong>{request.jurisdiction.name}</strong> as
                    </span>
                    {request.roles.map((role) => (
                      <Badge key={role} variant="blue" as="span">
                        {roleLabel(role)}
                      </Badge>
                    ))}
                  </p>
                  {isOwn ? (
                    <Notice
                      variant="neutral"
                      className="mt-3"
                      data-own-request="true"
                    >
                      {OWN_REQUEST_NOTE}
                    </Notice>
                  ) : (
                    <div className="mt-3 space-y-3">
                      <Field
                        label="Reason"
                        optional
                        hint={REASON_HINT}
                        id={reasonId}
                        className="max-w-[520px]"
                      >
                        {(control) => (
                          <Textarea
                            {...control}
                            value={reasons[request.id] ?? ""}
                            onChange={(event) =>
                              setReasons((r) => ({
                                ...r,
                                [request.id]: event.target.value,
                              }))
                            }
                            maxLength={500}
                            rows={2}
                            readOnly={busy !== null}
                          />
                        )}
                      </Field>
                      <div className="flex flex-wrap items-center gap-2">
                        {/* aria-disabled, not disabled: a refused decision leaves focus where it
                            was, and the click is ignored while one is under way. */}
                        <Button
                          type="button"
                          size="sm"
                          aria-disabled={busy !== null || undefined}
                          aria-label={`Approve the request from ${email}`}
                          onClick={() => void decide(request, "approve")}
                        >
                          <Check aria-hidden />
                          Approve
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-disabled={busy !== null || undefined}
                          aria-label={`Reject the request from ${email}`}
                          onClick={() => void decide(request, "reject")}
                        >
                          Reject
                        </Button>
                        {busy === request.id && (
                          <Loader2
                            className="size-4 animate-spin text-muted-foreground motion-reduce:animate-none"
                            aria-hidden
                          />
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={leaveTo !== null}
        onOpenChange={(open) => {
          if (!open) setLeaveTo(null);
        }}
        title="Leave without deciding?"
        description={LEAVE_MESSAGE}
        confirmLabel="Discard and leave"
        cancelLabel="Stay here"
        destructive
        onConfirm={() => {
          const to = leaveTo;
          // The typed reasons go with the page; the guard must not ask again on the way out.
          setReasons({});
          setLeaveTo(null);
          if (to) router.push(to);
        }}
      />
    </div>
  );
}
