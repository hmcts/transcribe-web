"use client";

import { CheckCircle2, MinusCircle, XCircle } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ErrorSummary } from "@/components/ui/error-summary";
import { Field } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useErrorTitle } from "@/hooks/use-error-title";
import { useFieldErrors } from "@/hooks/use-field-errors";
import { useJurisdictionSwitchGuard } from "@/hooks/use-jurisdiction-switch-guard";
import {
  createAccessRequest,
  fetchMyAccessRequests,
  fetchPublicJurisdictions,
  withdrawAccessRequest,
} from "@/lib/access/api";
import { describeRefusal } from "@/lib/access/refusal-messages";
import { REQUESTABLE_ROLES } from "@/lib/access/requestable-roles";
import {
  type AccessRequest,
  type Assignment,
  type JurisdictionRef,
  roleLabel,
} from "@/lib/access/types";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

const when = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

const STATUS_TEXT: Record<AccessRequest["status"], string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Not approved",
  withdrawn: "Withdrawn",
};

const message = (error: unknown, fallback: string) =>
  describeRefusal(error, {}, fallback);

const PENDING_HEADING_ID = "pending-heading";
const DECIDED_HEADING_ID = "decided-heading";
const ASK_HEADING_ID = "request-heading";
const roleId = (value: string) => `request-role-${value}`;
const withdrawId = (id: string) => `withdraw-${id}`;

const JURISDICTION_PROBLEM = "Choose the jurisdiction you work in";
const ROLES_PROBLEM = "Choose at least one role";

/** Said when a check for a decision fails: in a toast by the caller and on the page by the form (D24). */
export const CHECK_FAILED_MESSAGE = "Could not check just now. Try again.";

/**
 * What a check for a decision found. "failed": the caller has said so in a toast (`lib/toast`:
 * an error stays until it is dismissed), and the form says it on the page too, in a
 * `role="alert"` line, as a toast's words must also be on the page (D24). "unchanged": nothing
 * is new, which the form also says on the page.
 */
export type CheckAgainResult = "changed" | "unchanged" | "failed";

const nameOf = (request: AccessRequest) =>
  request.jurisdiction.name || request.jurisdiction.code;

const rolesOf = (request: AccessRequest) =>
  request.roles.map(roleLabel).join(", ");

/**
 * The user's access requests, for the parts below to lay out as the screen wants
 * (DIAAT-384, DIAAT-396, DIAAT-406). Withdrawing is here, as it moves focus to a
 * heading or a button that another part renders.
 */
export function useAccessRequests(initial: AccessRequest[]) {
  const [requests, setRequests] = useState<AccessRequest[]>(initial);
  const [withdrawing, setWithdrawing] = useState(false);
  const withdrawingRef = useRef(false);
  // Why the last withdraw failed. The error toast stays until dismissed, and the same words are
  // on the page too (D24).
  const [withdrawFailure, setWithdrawFailure] = useState<string | null>(null);
  const [focusOrder, setFocusOrder] = useState<string[] | null>(null);
  // A context switch reloads the tab: not while a request is being withdrawn.
  useJurisdictionSwitchGuard({ busy: withdrawing, unsaved: false });

  // Focus the first of these that is on the page once it has been drawn: the control a
  // keyboard user was on may be gone.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `requests` is here so the page is drawn first
  useEffect(() => {
    if (!focusOrder) return;
    for (const id of focusOrder) {
      const element = document.getElementById(id);
      if (element) {
        element.focus();
        break;
      }
    }
    setFocusOrder(null);
  }, [focusOrder, requests]);

  const reload = useCallback(async () => {
    try {
      setRequests(await fetchMyAccessRequests());
    } catch {
      // Keep what we had.
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const pending = requests.filter((request) => request.status === "pending");
  const decided = requests.filter((request) => request.status !== "pending");

  /** A request was sent: read the list again and land on "Waiting for a decision". */
  const afterSend = useCallback(async () => {
    await reload();
    setFocusOrder([PENDING_HEADING_ID, ASK_HEADING_ID]);
  }, [reload]);

  const withdraw = async (id: string) => {
    if (withdrawingRef.current) return;
    withdrawingRef.current = true;
    setWithdrawing(true);
    setWithdrawFailure(null);
    const at = pending.findIndex((request) => request.id === id);
    const next = pending[at + 1];
    try {
      await withdrawAccessRequest(id);
      // The row is withdrawn now, whatever the reload finds.
      setRequests((now) =>
        now.map((request) =>
          request.id === id ? { ...request, status: "withdrawn" } : request
        )
      );
      await reload();
      // The next row's Withdraw, else the list's heading while rows are left, else the form.
      setFocusOrder([
        ...(next ? [withdrawId(next.id)] : []),
        ...(pending.length > 1 ? [PENDING_HEADING_ID] : []),
        ASK_HEADING_ID,
      ]);
    } catch (error) {
      const words = message(error, "The request could not be withdrawn.");
      setWithdrawFailure(words);
      toast.error(words);
    } finally {
      withdrawingRef.current = false;
      setWithdrawing(false);
    }
  };

  /** `onCheckAgain` and then the list again: a decision may have been made. */
  const checkThenReload = (
    onCheckAgain: () => Promise<CheckAgainResult | undefined>
  ) =>
    async function check() {
      const result = await onCheckAgain();
      await reload();
      return result;
    };

  return {
    requests,
    pending,
    decided,
    reload,
    afterSend,
    withdraw,
    withdrawing,
    withdrawFailure,
    checkThenReload,
  };
}

/** The heading of a part: focusable by script, so a keyboard user can be put there. */
function Heading({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} tabIndex={-1} className="text-xl font-semibold">
      {children}
    </h2>
  );
}

/** Waiting for a decision: each request, which can be withdrawn. Nothing when there is none. */
export function PendingRequests({
  requests,
  onWithdraw,
  busy,
  failure,
  className,
}: {
  requests: AccessRequest[];
  onWithdraw: (id: string) => void;
  busy: boolean;
  /** Why the last withdraw failed: the words of the error toast, on the page too (D24). */
  failure?: string | null;
  className?: string;
}) {
  if (requests.length === 0) return null;
  return (
    <section
      aria-labelledby={PENDING_HEADING_ID}
      className={cn("flex flex-col gap-3", className)}
    >
      <Heading id={PENDING_HEADING_ID}>Waiting for a decision</Heading>
      <ul className="flex flex-col gap-3">
        {requests.map((request) => (
          <li
            key={request.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-md border px-4 py-3"
          >
            <div>
              <p>
                <b className="font-medium">{nameOf(request)}:</b>{" "}
                {rolesOf(request)}
              </p>
              <p className="text-sm text-muted-foreground">
                Asked on {when(request.created_at)}.
              </p>
            </div>
            {/* Not `disabled` while one is going: a disabled button drops the focus a keyboard user is on. */}
            <Button
              id={withdrawId(request.id)}
              variant="outline"
              aria-disabled={busy}
              onClick={() => {
                if (!busy) onWithdraw(request.id);
              }}
            >
              Withdraw{" "}
              <span className="sr-only">
                request for {request.roles.map(roleLabel).join(" and ")} in{" "}
                {nameOf(request)}
              </span>
            </Button>
          </li>
        ))}
      </ul>
      {failure && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {failure}
        </p>
      )}
    </section>
  );
}

const STATUS_STYLE: Record<
  AccessRequest["status"],
  { icon: typeof CheckCircle2; className: string }
> = {
  pending: { icon: MinusCircle, className: "text-muted-foreground" },
  approved: {
    icon: CheckCircle2,
    className: "border-green-700 text-green-800 dark:text-green-300",
  },
  rejected: { icon: XCircle, className: "border-destructive text-destructive" },
  withdrawn: { icon: MinusCircle, className: "text-muted-foreground" },
};

/** Decided and withdrawn requests, with the administrator's reason. Nothing when there are none. */
export function EarlierRequests({
  requests,
  className,
}: {
  requests: AccessRequest[];
  className?: string;
}) {
  if (requests.length === 0) return null;
  return (
    <section
      aria-labelledby={DECIDED_HEADING_ID}
      className={cn("flex flex-col gap-3", className)}
    >
      <Heading id={DECIDED_HEADING_ID}>Earlier requests</Heading>
      <ul className="flex flex-col gap-2">
        {requests.map((request) => {
          const { icon: Icon, className: tone } = STATUS_STYLE[request.status];
          return (
            <li key={request.id} className="rounded-md border px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p>
                  <b className="font-medium">{nameOf(request)}:</b>{" "}
                  {rolesOf(request)}
                </p>
                {/* A border, an icon and the words: never the colour alone (AC-X11). */}
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold",
                    tone
                  )}
                >
                  <Icon className="size-3.5" aria-hidden />
                  {STATUS_TEXT[request.status]}
                </span>
              </div>
              <p className="text-sm text-muted-foreground">
                {request.decided_at
                  ? `Decided on ${when(request.decided_at)}.`
                  : `Asked on ${when(request.created_at)}.`}
              </p>
              {request.reason && (
                <blockquote className="mt-2 border-l-4 py-1 pl-3 text-sm">
                  {request.reason}
                </blockquote>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Ask for access (DIAAT-384, DIAAT-396, DIAAT-406): a jurisdiction and Judge and/or Legal
 * text manager in it. An administrator of that jurisdiction decides. For a user who already
 * holds roles (`held`), the roles they hold in the chosen jurisdiction are not offered
 * again (the API would answer 409 `already_assigned`).
 *
 * Send request is never disabled: it checks on submit and says what is missing, in a
 * summary above the form and next to each field (AC-X7).
 */
export function RequestForm({
  held = [],
  onSent,
  onCheckAgain,
  className,
}: {
  held?: Assignment[];
  /** A request was made: read the list again. */
  onSent: () => Promise<void>;
  /** Offer "Check again": mint a fresh token now, as a decision may have given access. */
  onCheckAgain?: () => Promise<CheckAgainResult | undefined>;
  className?: string;
}) {
  const [jurisdictions, setJurisdictions] = useState<JurisdictionRef[] | null>(
    null
  );
  const [jurisdiction, setJurisdiction] = useState("");
  const [roles, setRoles] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const [checking, setChecking] = useState(false);
  const checkingRef = useRef(false);
  const [failed, setFailed] = useState<string | null>(null);
  const {
    errors,
    hasErrors,
    idFor,
    show,
    clear: clearProblems,
    summary,
    attempt,
  } = useFieldErrors<"jurisdiction" | "roles">(["jurisdiction", "roles"]);
  const [checkNote, setCheckNote] = useState("");
  const [checkFailed, setCheckFailed] = useState(false);
  const drafted = jurisdiction !== "" || roles.length > 0;
  // A context switch reloads the tab: not while a request is being sent or a
  // check is under way, nor over a form filled in but not sent.
  useJurisdictionSwitchGuard({ busy: sending || checking, unsaved: drafted });
  useErrorTitle(hasErrors);

  useEffect(() => {
    fetchPublicJurisdictions()
      .then(setJurisdictions)
      .catch(() => setJurisdictions([]));
  }, []);

  const heldHere = (role: string) =>
    held.some((a) => a.jurisdiction?.code === jurisdiction && a.role === role);
  const wanted = roles.filter((role) => !heldHere(role));

  const chooseJurisdiction = (code: string) => {
    setJurisdiction(code);
    clearProblems("jurisdiction");
  };

  const toggleRole = (role: string, on: boolean) => {
    setRoles((chosen) =>
      on ? [...chosen, role] : chosen.filter((r) => r !== role)
    );
    clearProblems("roles");
  };

  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    if (sendingRef.current) return;
    setFailed(null);
    const found = {
      jurisdiction: jurisdiction ? undefined : JURISDICTION_PROBLEM,
      roles: wanted.length > 0 ? undefined : ROLES_PROBLEM,
    };
    show(found);
    // The summary takes focus and each of its links goes to its control (kit ErrorSummary).
    if (found.jurisdiction || found.roles) return;
    sendingRef.current = true;
    setSending(true);
    try {
      await createAccessRequest({ jurisdiction, roles: wanted });
      setRoles([]);
      setJurisdiction("");
      setCheckNote("");
      await onSent();
      toast.success("Request sent");
    } catch (error) {
      setFailed(message(error, "The request could not be sent. Try again."));
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const clear = () => {
    setJurisdiction("");
    setRoles([]);
    setFailed(null);
    clearProblems();
  };

  const check = async () => {
    if (!onCheckAgain || checkingRef.current) return;
    checkingRef.current = true;
    setChecking(true);
    setCheckNote("");
    setCheckFailed(false);
    try {
      const result = await onCheckAgain();
      if (result === "unchanged") setCheckNote("Nothing has changed yet.");
      if (result === "failed") setCheckFailed(true);
    } finally {
      checkingRef.current = false;
      setChecking(false);
    }
  };

  return (
    <section
      aria-labelledby={ASK_HEADING_ID}
      className={cn(
        "flex flex-col gap-4 rounded-lg border bg-card p-6 text-card-foreground shadow-sm",
        className
      )}
    >
      <ErrorSummary errors={summary} focusKey={attempt} />
      <div className="flex flex-col gap-1">
        <Heading id={ASK_HEADING_ID}>Ask for access</Heading>
        <p className="text-sm text-muted-foreground">
          Ask for a role in another jurisdiction, or another role in one you
          work in. An administrator of that jurisdiction decides. Once it’s
          approved, choose “Check again” and it appears in the switcher at the
          top of the page.
        </p>
      </div>
      <form onSubmit={send} noValidate className="flex flex-col gap-4">
        <Field
          id={idFor("jurisdiction")}
          label="Jurisdiction"
          error={errors.jurisdiction}
          className="max-w-sm"
        >
          {(control) => (
            <Select value={jurisdiction} onValueChange={chooseJurisdiction}>
              <SelectTrigger
                {...control}
                className={cn(
                  "w-full",
                  errors.jurisdiction && "border-destructive"
                )}
              >
                <SelectValue
                  placeholder={
                    jurisdictions === null
                      ? "Loading..."
                      : "Choose a jurisdiction"
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {(jurisdictions ?? []).map((j) => (
                  <SelectItem key={j.code} value={j.code}>
                    {j.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
        <Field
          group
          id={idFor("roles")}
          label="What you need"
          hint="Administrator roles aren’t requested. A super administrator appoints them."
          error={errors.roles}
          className="gap-3"
        >
          {REQUESTABLE_ROLES.map((role) => {
            const already = heldHere(role.value);
            return (
              <div key={role.value} className="flex items-start gap-3">
                <Checkbox
                  id={roleId(role.value)}
                  className="size-6"
                  checked={already || roles.includes(role.value)}
                  disabled={already}
                  aria-invalid={errors.roles && !already ? true : undefined}
                  onCheckedChange={(on) => toggleRole(role.value, on === true)}
                />
                <Label
                  htmlFor={roleId(role.value)}
                  className="flex flex-col pt-0.5"
                >
                  <span>
                    {role.label}
                    {already && " (you have this role there)"}
                  </span>
                  <span className="text-sm font-normal text-muted-foreground">
                    {role.description}
                  </span>
                </Label>
              </div>
            );
          })}
        </Field>
        {failed && (
          <p role="alert" className="text-destructive">
            {failed}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {onCheckAgain && (
            <Button
              type="button"
              variant="outline"
              aria-busy={checking}
              onClick={check}
            >
              {checking ? "Checking..." : "Check again"}
            </Button>
          )}
          {drafted && (
            <Button
              type="button"
              variant="outline"
              disabled={sending}
              onClick={clear}
            >
              Clear
            </Button>
          )}
          {/* Never `disabled`: it checks on submit, and a second press while sending is ignored. */}
          <Button type="submit" aria-busy={sending}>
            {sending ? "Sending..." : "Send request"}
          </Button>
        </div>
        {/* Always on the page, so that what it says is announced when it changes (D24). */}
        <p role="status" className="min-h-5 text-sm text-muted-foreground">
          {checkNote}
        </p>
        {/* The words of the failure toast, on the page too (D24). */}
        {checkFailed && (
          <p role="alert" className="text-destructive">
            {CHECK_FAILED_MESSAGE}
          </p>
        )}
      </form>
    </section>
  );
}

/**
 * The requests and the form together, in the order the no-access screen shows them: what is
 * waiting, earlier decisions, then the form. The Your access page lays the same parts out
 * in its own order (components/access/your-access.tsx).
 */
export function AccessRequests({
  initial,
  held = [],
  onCheckAgain,
}: {
  initial: AccessRequest[];
  held?: Assignment[];
  /** Offer "Check again": mint a fresh token now, as a decision may have given access. */
  onCheckAgain?: () => Promise<CheckAgainResult | undefined>;
}) {
  const list = useAccessRequests(initial);
  return (
    <>
      <PendingRequests
        requests={list.pending}
        onWithdraw={list.withdraw}
        busy={list.withdrawing}
        failure={list.withdrawFailure}
      />
      <EarlierRequests requests={list.decided} />
      <RequestForm
        held={held}
        onSent={list.afterSend}
        onCheckAgain={onCheckAgain && list.checkThenReload(onCheckAgain)}
      />
    </>
  );
}
