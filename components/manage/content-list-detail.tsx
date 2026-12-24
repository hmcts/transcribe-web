"use client";

import { Info, Loader2, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ContentListItems } from "@/components/manage/content-list-items";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ErrorSummary } from "@/components/ui/error-summary";
import { Field, fieldErrorId } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { useErrorTitle } from "@/hooks/use-error-title";
import { type FieldErrors, useFieldErrors } from "@/hooks/use-field-errors";
import { useJurisdictionSwitchGuard } from "@/hooks/use-jurisdiction-switch-guard";
import {
  type ContentList,
  type ContentPartKind,
  deleteContentList,
  describeLegalWordingError,
  updateContentList,
} from "@/lib/admin-api";
import { holdJurisdictionSwitch } from "@/lib/jurisdiction-switch";
import {
  blankPartNames,
  draftParts,
  ENTER_A_LIST_NAME,
  listChanged,
  noWordingNotice,
  PART_KINDS,
  type PartDraft,
  printedByLine,
  unsavedPhrase,
  usedByLine,
} from "@/lib/manage/content-lists";
import { emptyItems } from "@/lib/manage/summary";
import { toast } from "@/lib/toast";
import cn from "@/lib/utils";

export const LIST_HEADING_ID = "content-list-heading";

/** A part as held while it is edited, with a key that stays the same as it is edited or moved. */
interface Row {
  key: string;
  part: PartDraft;
}

const rowsOf = (list: Pick<ContentList, "parts">): Row[] =>
  draftParts(list).map((part) => ({ key: part.id ?? "", part }));

/**
 * The chosen content list (S-6.4, P:3792-3868): its header and actions, what uses it, the
 * amber notice about items with no wording, the name, the parts table, the Items section and the
 * Save bar. The page (`ManageLists`) holds the lists, the route and the ask-before-leaving
 * dialog; this holds what is typed.
 *
 * What it keeps from the live editor (`ContentListEditor`) and the API: the name and parts
 * save together with `PUT /admin/document-content/lists/{id}`; items save on their own, each
 * in a drawer (`ContentListItems`, manageother-31); a
 * part a template prints keeps its kind and cannot be removed (`parts_used_by`); a list a
 * template uses cannot be deleted (`used_by`); a saved name or part is sent only when Save list is
 * pressed, and an unsaved list holds the jurisdiction switch (`useJurisdictionSwitchGuard`).
 */
export function ContentListDetail({
  list,
  focusHeading,
  say,
  onUnsaved,
  onChanged,
  onDeleted,
}: {
  list: ContentList;
  /** Move focus to the heading when it first appears (a list was picked or added). */
  focusHeading: boolean;
  /** Puts a line on the page (the toasts' words also exist on the page, D24). */
  say: (message: string) => void;
  /** What there is to lose by leaving, or null (the page asks before it is lost). */
  onUnsaved: (phrase: string | null) => void;
  /** After a change the lists load again. */
  onChanged: () => Promise<void>;
  /** After the list is deleted. */
  onDeleted: (list: ContentList) => Promise<void>;
}) {
  const ids = useId().replace(/:/g, "");
  const nextKey = useRef(0);
  const [name, setName] = useState(list.name);
  const [rows, setRows] = useState<Row[]>(() => rowsOf(list));
  // What is saved: the editor compares against it, not against the lists as last loaded.
  const [base, setBase] = useState(() => ({
    name: list.name,
    parts: draftParts(list),
  }));
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [itemUnsaved, setItemUnsaved] = useState(false);
  const [itemBusy, setItemBusy] = useState(false);
  const [focusPart, setFocusPart] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const addPart = useRef<HTMLButtonElement>(null);
  const { errors, hasErrors, idFor, show, clear, summary, attempt } =
    useFieldErrors<string>();
  useErrorTitle(hasErrors);

  const parts = rows.map((row) => row.part);
  const listEdited = listChanged(base, name, parts);
  const busy = saving || deleting || itemBusy;
  const phrase =
    listEdited || itemUnsaved ? unsavedPhrase(listEdited, itemUnsaved) : null;
  const noWording = emptyItems(list);
  const usedBy = list.used_by ?? [];
  const printers = (id?: string) =>
    (id && list.parts_used_by?.[id]) || ([] as string[]);

  useJurisdictionSwitchGuard({ busy: saving || deleting, unsaved: listEdited });
  useEffect(() => {
    onUnsaved(phrase);
  }, [phrase, onUnsaved]);
  useEffect(() => () => onUnsaved(null), [onUnsaved]);
  useEffect(() => {
    if (focusHeading) heading.current?.focus();
  }, [focusHeading]);
  useEffect(() => {
    if (!focusPart) return;
    document.getElementById(idFor(`part-${focusPart}`))?.focus();
    setFocusPart(null);
  }, [focusPart, idFor]);

  const changePart = (key: string, change: Partial<PartDraft>) => {
    setRows((all) =>
      all.map((row) =>
        row.key === key ? { ...row, part: { ...row.part, ...change } } : row
      )
    );
    if ("name" in change) clear(`part-${key}`);
  };

  const add = () => {
    const key = `new-${nextKey.current++}`;
    setRows((all) => [...all, { key, part: { name: "", kind: "short_text" } }]);
    setFocusPart(key);
  };

  const remove = (row: Row) => {
    setRows((all) => all.filter((other) => other.key !== row.key));
    clear(`part-${row.key}`);
    say(`Part “${row.part.name}” removed. Save the list to keep the change.`);
    addPart.current?.focus();
  };

  const discard = () => {
    setName(base.name);
    setRows(
      base.parts.map((part) => ({
        key: part.id ?? `new-${nextKey.current++}`,
        part: { ...part },
      }))
    );
    clear();
    say("Changes discarded.");
    heading.current?.focus();
  };

  async function save() {
    const found: FieldErrors<string> = {};
    if (!name.trim()) found.name = ENTER_A_LIST_NAME;
    for (const index of blankPartNames(parts)) {
      found[`part-${rows[index].key}`] = `Enter a name for part ${index + 1}`;
    }
    if (Object.keys(found).length > 0) {
      show(found);
      return;
    }
    clear();
    setSaving(true);
    try {
      const saved = await holdJurisdictionSwitch(
        updateContentList(list.id, { name: name.trim(), parts })
      );
      const message = `Saved the list “${saved.name}”`;
      toast.success(message);
      say(message);
      // As saved (trimmed, parts with their ids): nothing left unsaved.
      setName(saved.name);
      setRows(rowsOf(saved));
      setBase({ name: saved.name, parts: draftParts(saved) });
      await onChanged();
      heading.current?.focus();
    } catch (err) {
      const message = describeLegalWordingError(err, undefined, "Save failed");
      toast.error(message);
      say(message);
    } finally {
      setSaving(false);
    }
  }

  async function removeList() {
    setDeleting(true);
    try {
      await holdJurisdictionSwitch(deleteContentList(list.id));
      const message = `Deleted the list “${list.name}”`;
      toast.success(message);
      await onDeleted(list);
    } catch (err) {
      const message = describeLegalWordingError(
        err,
        undefined,
        "Delete failed"
      );
      toast.error(message);
      say(message);
    } finally {
      setDeleting(false);
    }
  }

  const reload = useCallback(() => onChanged(), [onChanged]);
  const usedId = `${ids}-used`;

  return (
    <div className="min-w-0" data-slot="content-list-detail">
      <div className="mb-3.5 flex flex-wrap items-start justify-between gap-2.5">
        <div className="min-w-0">
          <p className="mb-0.5 text-xs font-semibold tracking-wide text-muted-foreground">
            CONTENT LIST
          </p>
          <h2
            id={LIST_HEADING_ID}
            ref={heading}
            tabIndex={-1}
            className="break-words text-xl font-semibold leading-tight focus:outline-none"
          >
            {list.name}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* History is manageother-16 (blocked on D32): no button until it ships. */}
          <Button
            variant="danger"
            size="sm"
            disabled={busy}
            aria-disabled={usedBy.length > 0 ? true : undefined}
            aria-describedby={usedBy.length > 0 ? usedId : undefined}
            onClick={() => {
              if (usedBy.length > 0) {
                const message = `“${list.name}” can’t be deleted: ${usedBy.length} template${usedBy.length > 1 ? "s choose" : " chooses"} from it`;
                toast.error(message);
                say(message);
                return;
              }
              setConfirmDelete(true);
            }}
          >
            <Trash2 aria-hidden />
            Delete list…
          </Button>
        </div>
      </div>

      <p
        id={usedId}
        className={cn(
          "mb-4 text-sm",
          usedBy.length === 0 && "text-muted-foreground"
        )}
      >
        {usedByLine(usedBy)}
      </p>

      {noWording.length > 0 ? (
        <Notice variant="amber" className="mb-4" data-slot="no-wording-notice">
          {noWordingNotice(noWording)}
        </Notice>
      ) : null}

      <p className="mb-3 flex items-start gap-1.5 text-sm text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>
          The name and parts are saved with <b>Save list</b>. Items are saved
          one at a time, as you change them.
        </span>
      </p>

      <ErrorSummary errors={summary} focusKey={attempt} headingLevel={3} />

      <div className="mb-6 max-w-[420px]">
        <Field id={idFor("name")} label="Name" error={errors.name}>
          {(control) => (
            <Input
              {...control}
              value={name}
              maxLength={200}
              disabled={saving}
              onChange={(event) => {
                setName(event.target.value);
                clear("name");
              }}
            />
          )}
        </Field>
      </div>

      <section aria-labelledby={`${ids}-parts`} className="mb-7">
        <h3 id={`${ids}-parts`} className="text-[15px] font-semibold">
          Parts
        </h3>
        <p className="mb-2.5 mt-1 max-w-[640px] text-sm text-muted-foreground">
          What each item holds. A template prints a part in a Word box tagged as
          shown, or in any box set to print it. Add as many or as few as the
          wording needs.
        </p>
        <div className="rounded-lg border">
          <Table>
            <TableCaption className="sr-only">Parts of {name}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Part</TableHead>
                <TableHead scope="col">Kind</TableHead>
                <TableHead scope="col">Word box tag</TableHead>
                <TableHead scope="col">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableRowHeader className="font-normal">Title</TableRowHeader>
                <TableCell className="text-sm">Short text</TableCell>
                <TableCell className="text-sm text-muted-foreground">
                  Every item has one. Judges choose by it.
                </TableCell>
                <TableCell />
              </TableRow>
              {rows.map((row, index) => {
                const { part } = row;
                const by = printers(part.id);
                const inputId = idFor(`part-${row.key}`);
                const note = `${ids}-printed-${row.key}`;
                const error = errors[`part-${row.key}`];
                return (
                  <TableRow key={row.key}>
                    <TableCell className="min-w-44 align-top">
                      <label className="sr-only" htmlFor={inputId}>
                        Name of part {index + 1}
                      </label>
                      <Input
                        id={inputId}
                        value={part.name}
                        maxLength={200}
                        disabled={saving}
                        aria-invalid={error ? true : undefined}
                        aria-describedby={
                          [
                            error ? fieldErrorId(inputId) : "",
                            by.length > 0 ? note : "",
                          ]
                            .filter(Boolean)
                            .join(" ") || undefined
                        }
                        onChange={(event) =>
                          changePart(row.key, { name: event.target.value })
                        }
                      />
                      {error ? (
                        <p
                          id={fieldErrorId(inputId)}
                          className="mt-1 text-[13px] font-semibold text-[color:var(--bn-danger,hsl(var(--destructive)))]"
                        >
                          <span className="sr-only">Error: </span>
                          {error}
                        </p>
                      ) : null}
                      {by.length > 0 ? (
                        <p
                          id={note}
                          className="mt-1 text-xs text-muted-foreground"
                        >
                          {printedByLine(by)}
                        </p>
                      ) : null}
                    </TableCell>
                    <TableCell className="align-top">
                      <Select
                        value={part.kind}
                        disabled={saving || by.length > 0}
                        onValueChange={(value) =>
                          changePart(row.key, {
                            kind: value as ContentPartKind,
                          })
                        }
                      >
                        <SelectTrigger
                          aria-label={`Kind of ${part.name || `part ${index + 1}`}`}
                          aria-describedby={by.length > 0 ? note : undefined}
                          className="min-w-[8.5rem]"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {PART_KINDS.map((kind) => (
                            <SelectItem key={kind.value} value={kind.value}>
                              {kind.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell className="align-top text-sm">
                      {part.tag ? (
                        <code className="rounded bg-muted px-1.5 py-0.5 text-xs">
                          {part.tag}
                        </code>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          Shown once saved
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right align-top">
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={saving || by.length > 0}
                        aria-describedby={by.length > 0 ? note : undefined}
                        onClick={() => remove(row)}
                      >
                        Remove{" "}
                        <span className="sr-only">
                          {part.name || `part ${index + 1}`}
                        </span>
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
        <Button
          ref={addPart}
          variant="outline"
          size="sm"
          className="mt-2.5"
          disabled={saving}
          onClick={add}
        >
          <Plus aria-hidden />
          Add a part
        </Button>
      </section>

      <ContentListItems
        list={list}
        disabled={saving || deleting}
        onUnsaved={setItemUnsaved}
        onBusy={setItemBusy}
        onChanged={reload}
      />

      {listEdited ? (
        <div
          data-slot="save-bar"
          className="sticky bottom-0 z-10 -mx-1 mt-6 flex flex-wrap items-center gap-2 rounded-lg border bg-background px-4 py-3 shadow-md forced-colors:border-[CanvasText]"
        >
          <p className="min-w-0 flex-1 text-sm">
            Unsaved changes to {base.name}
            {itemUnsaved ? (
              <span
                id={`${ids}-item-open`}
                className="block text-muted-foreground"
              >
                Save or close the item you are editing before saving the list.
              </span>
            ) : null}
          </p>
          <Button
            variant="outline"
            size="sm"
            disabled={saving}
            onClick={discard}
          >
            Discard
          </Button>
          <Button
            size="sm"
            disabled={saving || itemBusy || itemUnsaved}
            aria-describedby={itemUnsaved ? `${ids}-item-open` : undefined}
            onClick={() => void save()}
          >
            {saving ? (
              <Loader2
                className="animate-spin motion-reduce:animate-none"
                aria-hidden
              />
            ) : null}
            Save list
          </Button>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete “${list.name}”?`}
        description="Its items and their wording are deleted. Documents already made keep their text."
        cancelLabel="Keep it"
        confirmLabel="Delete list"
        destructive
        onConfirm={removeList}
      />
    </div>
  );
}
