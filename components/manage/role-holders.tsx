"use client";

import { Loader2, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  NOBODY,
  type PickedUser,
  typedEmail,
  UserPicker,
} from "@/components/admin/user-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHeader,
} from "@/components/ui/table";
import { useJurisdictionSwitchGuard } from "@/hooks/use-jurisdiction-switch-guard";
import { errorMessage } from "@/lib/admin-request";
import {
  type AdminUser,
  createAssignment,
  deleteAssignment,
  fetchUsersHolding,
} from "@/lib/admin-users-api";
import {
  addError,
  holderName,
  TAKES_EFFECT_HINT,
  TRUNCATED_NOTE,
  withArticle,
} from "@/lib/manage/role-holders";
import { toast } from "@/lib/toast";
import { useAccess } from "@/providers/access";

/**
 * The people who hold one role in one place (a jurisdiction, or none for a global role), with
 * a way to add and remove them (M-12, S-6.13; P:4252-4261). The re-skin of the live
 * `components/admin/role-holders.tsx`, which is left as it is while `redesign_manage` is off
 * (`/admin` is unchanged, D18): the same calls and rules (`fetchUsersHolding` with its
 * truncation notice, `createAssignment`, `deleteAssignment`, the API's own refusals shown as
 * they come, the jurisdiction-switch guard), a named confirm before a removal, and the
 * messages the spec gives for a bad or repeated email, checked on submit.
 *
 * It is the one block for the Super administrators page and, from manageother-18, for the
 * administrators of a jurisdiction on its Edit page. The API decides who may add or remove
 * (403 `assignment_not_allowed`); the page that mounts it is shown by permission.
 */
export interface RoleHoldersProps {
  role: string;
  /** The jurisdiction's code, or null for a global role. */
  jurisdiction: string | null;
  /** Names the block, its table and its field ids. */
  headingId: string;
  /** A heading for the block. Omit it where the page's own `h1` names the block. */
  heading?: string;
  /** The heading's level (default 2). */
  headingLevel?: 2 | 3;
  /** The table caption, which is also the block's name when it has no heading. */
  caption: string;
  /** A sentence under the heading (Edit page); the Super administrators page says it in its subtitle. */
  intro?: string;
  /** What one holder is called in messages: "super administrator". */
  noun: string;
  /** The words of the named confirm's body for `name`: "They’ll no longer be able to …". */
  removeDescription: (name: string) => string;
  /** Show "Add me": the caller giving the role to themselves (not shown if they hold it). */
  offerSelf?: boolean;
  /** Called after someone was added or removed and the list has been read again (the
   * Jurisdiction Edit page re-reads what is still missing before it can go live). */
  onChanged?: () => void;
}

export function RoleHolders({
  role,
  jurisdiction,
  headingId,
  heading,
  headingLevel = 2,
  caption,
  intro,
  noun,
  removeDescription,
  offerSelf,
  onChanged,
}: RoleHoldersProps) {
  const { me } = useAccess();
  const myId = me?.user.id;
  const [holders, setHolders] = useState<AdminUser[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [who, setWho] = useState<PickedUser>(NOBODY);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{
    kind: "done" | "problem";
    text: string;
  } | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const pickerId = `${headingId}-who`;
  useJurisdictionSwitchGuard({ busy, unsaved: who.email.trim() !== "" });

  const load = useCallback(async () => {
    setError(null);
    try {
      const result = await fetchUsersHolding(role, jurisdiction);
      setHolders(result.holders);
      setTruncated(result.truncated);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [role, jurisdiction]);

  useEffect(() => {
    setHolders(null);
    void load();
  }, [load]);

  const say = (kind: "done" | "problem", text: string) => {
    setStatus({ kind, text });
    if (kind === "done") toast.success(text);
    else toast.error(text);
  };

  /** The input is the one control that is always there: where focus goes when a button goes. */
  const focusInput = () =>
    setTimeout(() => document.getElementById(pickerId)?.focus(), 50);

  async function add(
    target: { user_id: string } | { email: string },
    name: string,
    self: boolean
  ) {
    setBusy(true);
    setStatus(null);
    try {
      await createAssignment(target, jurisdiction, role);
      say(
        "done",
        self
          ? `You are now ${withArticle(noun)}`
          : `${name} is now ${withArticle(noun)}`
      );
      setWho(NOBODY);
      setFieldError(null);
      await load();
      onChanged?.();
      // "Add me" is gone once you hold the role: keep focus on the form.
      if (self) focusInput();
    } catch (err) {
      say("problem", errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function submit() {
    const problem = addError(who, holders, noun);
    setFieldError(problem);
    if (problem) {
      focusInput();
      return;
    }
    const email = typedEmail(who);
    if (who.user) void add({ user_id: who.user.id }, who.user.email, false);
    else if (email) void add({ email }, email, false);
  }

  async function remove(holder: AdminUser) {
    const assignment = holder.assignments[0];
    const name = holderName(holder);
    setRemoveError(null);
    setBusy(true);
    try {
      await deleteAssignment(assignment.id);
    } catch (err) {
      // The dialog stays open with the API's reason.
      const message = errorMessage(err);
      setRemoveError(message);
      say("problem", message);
      throw err;
    } finally {
      setBusy(false);
    }
    say("done", `${name} is no longer ${withArticle(noun)}`);
    await load();
    onChanged?.();
    focusInput();
  }

  const Heading = headingLevel === 3 ? "h3" : "h2";
  const holdsIt = holders?.some((h) => h.id === myId) ?? false;
  const showSelf = Boolean(offerSelf && me && holders && !holdsIt);

  return (
    <section
      aria-labelledby={heading ? headingId : undefined}
      aria-label={heading ? undefined : caption}
      data-slot="role-holders"
      className="space-y-4 rounded-[var(--bn-r-lg,0.5rem)] border border-[color:var(--bn-border,hsl(var(--border)))] bg-[color:var(--bn-surface,hsl(var(--background)))] p-4"
    >
      {heading ? (
        <Heading id={headingId} className="text-lg font-semibold">
          {heading}
        </Heading>
      ) : null}
      {intro ? (
        <p className="text-sm text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]">
          {intro}
        </p>
      ) : null}

      <form
        noValidate
        className="flex flex-wrap items-start gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) submit();
        }}
      >
        <UserPicker
          id={pickerId}
          value={who}
          onChange={(next) => {
            setWho(next);
            setFieldError(null);
          }}
          disabled={busy}
          error={fieldError}
        />
        <div className="flex min-w-0 flex-wrap gap-2 pt-6">
          <Button type="submit" disabled={busy}>
            <Plus aria-hidden="true" />
            Add {noun}
          </Button>
          {showSelf && me ? (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void add({ user_id: me.user.id }, "You", true)}
            >
              Add me
            </Button>
          ) : null}
        </div>
      </form>

      <p
        role="status"
        data-slot="role-holders-status"
        className={
          status?.kind === "problem"
            ? "text-sm text-[color:var(--bn-danger,hsl(var(--destructive)))]"
            : "text-sm text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]"
        }
      >
        {status?.text}
      </p>

      {error ? (
        <div
          role="alert"
          className="text-[color:var(--bn-danger,hsl(var(--destructive)))]"
        >
          <p>{error}</p>
          <Button
            variant="outline"
            size="sm"
            className="mt-2"
            onClick={() => void load()}
          >
            Retry
          </Button>
        </div>
      ) : holders === null ? (
        <div className="flex justify-center py-4" role="status">
          <Loader2
            aria-hidden="true"
            className="size-5 animate-spin text-muted-foreground motion-reduce:animate-none"
          />
          <span className="sr-only">Loading</span>
        </div>
      ) : holders.length === 0 ? (
        <p className="text-sm text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]">
          Nobody yet.
        </p>
      ) : (
        <div className="overflow-hidden rounded-[var(--bn-r-lg,0.5rem)] border border-[color:var(--bn-border,hsl(var(--border)))]">
          <Table>
            <TableCaption className="sr-only">{caption}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                <TableHead>Signed in</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {holders.map((holder) => {
                const name = holderName(holder);
                return (
                  <TableRow key={holder.assignments[0].id}>
                    <TableRowHeader className="align-top font-normal">
                      <div className="font-semibold">
                        {name}
                        {holder.id === myId ? (
                          <span className="ml-1 font-normal text-[color:var(--bn-text-3,hsl(var(--muted-foreground)))]">
                            (you)
                          </span>
                        ) : null}
                      </div>
                      {holder.name?.trim() ? (
                        <div className="break-all text-[12.5px] text-[color:var(--bn-text-3,hsl(var(--muted-foreground)))]">
                          {holder.email}
                        </div>
                      ) : null}
                    </TableRowHeader>
                    <TableCell className="align-top">
                      <Badge
                        as="span"
                        dot
                        variant={holder.pending ? "neutral" : "green"}
                      >
                        {holder.pending ? "Not yet" : "Yes"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right align-top">
                      <ConfirmDialog
                        title={`Remove ${name}?`}
                        description={removeDescription(name)}
                        confirmLabel="Remove"
                        destructive
                        onOpenChange={(open) => {
                          if (!open) setRemoveError(null);
                        }}
                        onConfirm={() => remove(holder)}
                        trigger={
                          <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            disabled={busy}
                          >
                            Remove <span className="sr-only">{name}</span>
                          </Button>
                        }
                      >
                        {removeError ? (
                          <p
                            role="alert"
                            className="text-sm text-[color:var(--bn-danger,hsl(var(--destructive)))]"
                          >
                            {removeError}
                          </p>
                        ) : null}
                      </ConfirmDialog>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
      {truncated ? (
        <p className="text-sm text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]">
          {TRUNCATED_NOTE}
        </p>
      ) : null}
      <p className="text-xs text-[color:var(--bn-text-3,hsl(var(--muted-foreground)))]">
        {TAKES_EFFECT_HINT}
      </p>
    </section>
  );
}
