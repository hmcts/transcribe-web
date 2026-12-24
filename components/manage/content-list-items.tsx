"use client";

import {
  ArrowDown,
  ArrowUp,
  Loader2,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { PART_KINDS } from "@/components/admin/content-list-editor";
import { AdminEditor } from "@/components/editor/admin-editor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ErrorSummary } from "@/components/ui/error-summary";
import { Field } from "@/components/ui/field";
import { FOCUS_RING } from "@/components/ui/focus";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useFieldErrors } from "@/hooks/use-field-errors";
import { useJurisdictionSwitchGuard } from "@/hooks/use-jurisdiction-switch-guard";
import {
  type ContentItemWrite,
  type ContentList,
  type ContentListItem,
  createContentItem,
  deleteContentItem,
  describeLegalWordingError,
  orderContentItems,
  updateContentItem,
} from "@/lib/admin-api";
import { holdJurisdictionSwitch } from "@/lib/jurisdiction-switch";
import { emptyItems } from "@/lib/manage/summary";
import { toast } from "@/lib/toast";
import cn from "@/lib/utils";

/** The Items section shows a search box once a list has more items than this (P:3836). */
export const SEARCH_FROM = 5;

const kindLabel = (kind: string) =>
  PART_KINDS.find((k) => k.value === kind)?.label ?? kind;

const failed = (err: unknown, fallback: string) =>
  toast.error(describeLegalWordingError(err, undefined, fallback));

const lines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

const textOf = (value: ContentListItem["values"][string] | undefined) =>
  Array.isArray(value) ? value.join("\n") : (value ?? "");

/** What a search looks in: the title and every part's wording (P:3796). */
const searchable = (item: ContentListItem) =>
  [item.title, ...Object.values(item.values ?? {}).map(textOf)]
    .join(" ")
    .toLowerCase();

/** The id of the row's button, which focus goes back to when the drawer closes. */
const rowId = (prefix: string, itemId: string) => `${prefix}-item-${itemId}`;

/**
 * The Items section of a content list (S-6.4, manageother-31, P:3792-3868): a search box when
 * there are many items, the ordered list of items, each a button that opens the item in a
 * drawer (a field per part, the list stays in view behind it) with "Retired" and "No wording"
 * badges and the button alternatives to drag, and Add an item.
 *
 * It replaces the live `ContentItems` for `/manage/lists` and keeps every API call and rule:
 * items save, retire, delete and reorder on their own (`holdJurisdictionSwitch`), `onChanged`
 * loads the list again, an unsaved item holds the jurisdiction switch, and the list's own
 * Save is kept from saving over an item's unsaved changes (`onUnsaved`).
 */
export function ContentListItems({
  list,
  disabled,
  onUnsaved,
  onBusy,
  onChanged,
}: {
  list: ContentList;
  /** While the list itself saves. */
  disabled: boolean;
  onUnsaved: (unsaved: boolean) => void;
  onBusy: (busy: boolean) => void;
  onChanged: (id: string | null) => Promise<void>;
}) {
  const ids = useId().replace(/:/g, "");
  // The item in the drawer: its id, or "new". Kept while the drawer slides shut so it does not
  // change under the person's eyes.
  const [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const [askDiscard, setAskDiscard] = useState(false);
  const [itemBusy, setItemBusy] = useState(false);
  const [moving, setMoving] = useState(false);
  const [query, setQuery] = useState("");
  // The item last saved, as the API gave it back: kept should the list not load again
  // (a new item then still saves as itself, not as another new one).
  const [lastSaved, setLastSaved] = useState<ContentListItem | null>(null);
  const lastShown = useRef<ContentListItem | undefined>(undefined);
  const addButton = useRef<HTMLButtonElement>(null);
  const busy = disabled || itemBusy || moving;

  useEffect(() => onUnsaved(unsaved), [unsaved, onUnsaved]);
  useEffect(() => onBusy(itemBusy || moving), [itemBusy, moving, onBusy]);

  const empty = new Set(emptyItems(list).map((item) => item.id));
  const showSearch = list.items.length > SEARCH_FROM;
  const needle = showSearch ? query.trim().toLowerCase() : "";
  const searching = needle !== "";
  const shown = searching
    ? list.items.filter((item) => searchable(item).includes(needle))
    : list.items;

  const found =
    editing === "new"
      ? undefined
      : (list.items.find((i) => i.id === editing) ??
        (lastSaved?.id === editing ? lastSaved : undefined));
  if (found) lastShown.current = found;
  // A deleted item is gone from the list while the drawer slides shut.
  const edited = editing === "new" ? undefined : (found ?? lastShown.current);

  const openItem = (id: string) => {
    if (busy) return;
    setEditing(id);
    setUnsaved(false);
    setOpen(true);
  };

  const closeDrawer = useCallback(() => {
    setAskDiscard(false);
    setUnsaved(false);
    setOpen(false);
  }, []);

  /** Escape, the close button, a click outside or Close: asks first if there is something to lose. */
  const requestClose = () => {
    if (itemBusy) return;
    if (unsaved) setAskDiscard(true);
    else closeDrawer();
  };

  async function move(index: number, by: -1 | 1) {
    const order = list.items.map((i) => i.id);
    const [id] = order.splice(index, 1);
    order.splice(index + by, 0, id);
    setMoving(true);
    try {
      await holdJurisdictionSwitch(orderContentItems(list.id, order));
      await onChanged(list.id);
    } catch (err) {
      failed(err, "The items could not be moved");
    } finally {
      setMoving(false);
    }
  }

  /** Focus goes back to the row that opened the drawer, or the new item's row, or Add an item. */
  const returnFocus = (event: Event) => {
    event.preventDefault();
    const id = editing === "new" ? lastSaved?.id : editing;
    const row = id ? document.getElementById(rowId(ids, id)) : null;
    (row?.isConnected ? row : addButton.current)?.focus();
  };

  const moveHint = `${ids}-move-hint`;

  return (
    <section className="space-y-3" aria-labelledby={`${ids}-items-h`}>
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="min-w-0">
          <h3 id={`${ids}-items-h`} className="text-[15px] font-semibold">
            Items
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Judges choose by title, in this order, and documents print them in
            it.
          </p>
        </div>
        {showSearch ? (
          <div className="relative w-full sm:w-60">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              type="search"
              aria-label={`Search the items of ${list.name}`}
              placeholder="Search items"
              className="h-9 pl-8"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        ) : null}
      </div>

      {searching ? (
        <p
          id={moveHint}
          className="text-sm text-muted-foreground"
          role="status"
        >
          {shown.length === 0
            ? `No item of ${list.name} matches “${query.trim()}”.`
            : `${shown.length} of ${list.items.length} items match. Clear the search to move items.`}
        </p>
      ) : null}
      {list.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No items yet.</p>
      ) : null}

      {shown.length > 0 ? (
        <ol className="divide-y overflow-hidden rounded-lg border bg-card">
          {shown.map((item) => {
            const index = list.items.indexOf(item);
            const noWording = empty.has(item.id);
            const notes = `${ids}-${item.id}-notes`;
            return (
              <li
                key={item.id}
                className={cn(
                  "flex items-center gap-1.5 py-1 pl-3 pr-2",
                  open && editing === item.id && "bg-muted"
                )}
              >
                <button
                  type="button"
                  id={rowId(ids, item.id)}
                  disabled={busy}
                  aria-haspopup="dialog"
                  aria-describedby={
                    item.retired || noWording ? notes : undefined
                  }
                  className={cn(
                    "min-h-8 min-w-0 flex-1 break-words rounded-md px-1 py-1.5 text-left text-sm [overflow-wrap:anywhere] hover:underline disabled:opacity-50",
                    FOCUS_RING
                  )}
                  onClick={() => openItem(item.id)}
                >
                  {item.title}
                </button>
                <span id={notes} className="flex flex-wrap items-center gap-1">
                  {item.retired ? (
                    <Badge as="span" variant="neutral">
                      Retired
                    </Badge>
                  ) : null}
                  {noWording ? (
                    <Badge as="span" variant="amber">
                      No wording
                    </Badge>
                  ) : null}
                </span>
                <span className="flex">
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={busy || searching || index === 0}
                    aria-label={`Move ${item.title} up`}
                    aria-describedby={searching ? moveHint : undefined}
                    onClick={() => void move(index, -1)}
                  >
                    <ArrowUp className="size-4" aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={
                      busy || searching || index === list.items.length - 1
                    }
                    aria-label={`Move ${item.title} down`}
                    aria-describedby={searching ? moveHint : undefined}
                    onClick={() => void move(index, 1)}
                  >
                    <ArrowDown className="size-4" aria-hidden />
                  </Button>
                </span>
              </li>
            );
          })}
        </ol>
      ) : null}

      <Button
        ref={addButton}
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => openItem("new")}
      >
        <Plus aria-hidden />
        Add an item
      </Button>

      <Sheet
        open={open}
        onOpenChange={(next) => {
          if (!next) requestClose();
        }}
      >
        <SheetContent side="right" onCloseAutoFocus={returnFocus}>
          {editing ? (
            <ItemForm
              key={editing}
              list={list}
              item={edited}
              disabled={disabled || moving}
              onUnsaved={setUnsaved}
              onBusy={setItemBusy}
              onClose={requestClose}
              onSaved={async (saved) => {
                setUnsaved(false);
                setLastSaved(saved);
                await onChanged(list.id);
                setEditing(saved.id);
              }}
              onDeleted={async () => {
                await onChanged(list.id);
                closeDrawer();
              }}
            />
          ) : null}
        </SheetContent>
      </Sheet>

      <ConfirmDialog
        open={askDiscard}
        onOpenChange={setAskDiscard}
        title="Discard your unsaved changes to this item?"
        description={
          edited
            ? `What you changed in “${edited.title}” is lost.`
            : "What you typed for this new item is lost."
        }
        cancelLabel="Keep editing"
        confirmLabel="Discard changes"
        destructive
        onConfirm={closeDrawer}
      />
    </section>
  );
}

/** What is in the drawer: a field per part, then Save item and Close, and Delete item apart. */
function ItemForm({
  list,
  item,
  disabled,
  onUnsaved,
  onBusy,
  onClose,
  onSaved,
  onDeleted,
}: {
  list: ContentList;
  /** Undefined for a new item. */
  item?: ContentListItem;
  /** While the list saves or its items move: it loads again then. */
  disabled: boolean;
  onUnsaved: (unsaved: boolean) => void;
  onBusy: (busy: boolean) => void;
  onClose: () => void;
  /** After a save: the item as saved, to keep it open. */
  onSaved: (saved: ContentListItem) => Promise<void>;
  /** After a delete. */
  onDeleted: () => Promise<void>;
}) {
  const ids = useId().replace(/:/g, "");
  const [title, setTitle] = useState(item?.title ?? "");
  // Each part's value as typed: lines one per line.
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      list.parts.map((p) => [p.id, textOf(item?.values?.[p.id])])
    )
  );
  const [retired, setRetired] = useState(item?.retired ?? false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const errs = useFieldErrors<"title">(["title"]);
  // What was last saved (or loaded), to tell whether there are changes to save.
  const [loaded, setLoaded] = useState(() =>
    JSON.stringify({ title, values, retired })
  );
  const current = JSON.stringify({ title, values, retired });
  const unsaved = current !== loaded;
  useJurisdictionSwitchGuard({ busy: saving, unsaved });
  useEffect(() => onUnsaved(unsaved), [unsaved, onUnsaved]);
  useEffect(() => onBusy(saving), [saving, onBusy]);
  // Closed (or the list loaded again) mid-save: not busy, nothing unsaved.
  useEffect(
    () => () => {
      onBusy(false);
    },
    [onBusy]
  );

  async function save() {
    if (saving || disabled) return;
    // Validate on submit (AC-X7): the button is never disabled for an empty title; the
    // summary takes focus and links to the field.
    if (!title.trim()) {
      errs.show({ title: "Enter a title" });
      return;
    }
    const body: ContentItemWrite = {
      title: title.trim(),
      retired,
      values: Object.fromEntries(
        list.parts.map((p) => [
          p.id,
          p.kind === "lines" ? lines(values[p.id] ?? "") : (values[p.id] ?? ""),
        ])
      ),
    };
    setSaving(true);
    try {
      const saved = await holdJurisdictionSwitch(
        item
          ? updateContentItem(list.id, item.id, body)
          : createContentItem(list.id, body)
      );
      toast.success(`Saved “${saved.title}”`);
      setLoaded(current);
      await onSaved(saved);
    } catch (err) {
      failed(err, "Save failed");
    } finally {
      setSaving(false);
    }
  }

  // Never throws: the dialog closes and the toast says why an item stays (an unfinished
  // decision chose it: retire it instead).
  async function remove() {
    if (!item) return;
    setSaving(true);
    try {
      await holdJurisdictionSwitch(deleteContentItem(list.id, item.id));
      toast.success(`Deleted “${item.title}”`);
      await onDeleted();
    } catch (err) {
      failed(err, "Delete failed");
    } finally {
      setSaving(false);
    }
  }

  const locked = saving || disabled;
  const field = (part: ContentList["parts"][number]): ReactNode => {
    const id = `${ids}-${part.id}`;
    const set = (text: string) =>
      setValues((all) => ({ ...all, [part.id]: text }));
    return (
      <div key={part.id} className="space-y-1.5">
        <Label
          id={`${id}-label`}
          htmlFor={part.kind === "long_text" ? undefined : id}
        >
          {part.name}{" "}
          <span className="font-normal text-muted-foreground">
            ({kindLabel(part.kind)}
            {part.kind === "lines" && ", one per line"})
          </span>
        </Label>
        {part.kind === "short_text" ? (
          <Input
            id={id}
            value={values[part.id] ?? ""}
            maxLength={2000}
            onChange={(e) => set(e.target.value)}
          />
        ) : part.kind === "long_text" ? (
          // The same editor as the live site's: what it writes is the Markdown the document
          // prints (headings, lists, citations, quotations).
          <AdminEditor
            labelledBy={`${id}-label`}
            disabled={locked}
            className="rounded-md border p-2"
            value={values[part.id] ?? ""}
            onChange={set}
          />
        ) : (
          <Textarea
            id={id}
            rows={4}
            value={values[part.id] ?? ""}
            onChange={(e) => set(e.target.value)}
          />
        )}
      </div>
    );
  };

  return (
    <>
      <SheetHeader>
        <SheetTitle>{item ? `Edit “${item.title}”` : "New item"}</SheetTitle>
        <SheetDescription>
          {item
            ? `An item of ${list.name}. It is saved on its own, not with Save list.`
            : `A new item for ${list.name}. It is saved on its own, not with Save list.`}
        </SheetDescription>
      </SheetHeader>
      <SheetBody>
        <ErrorSummary
          errors={errs.summary}
          focusKey={errs.attempt}
          headingLevel={3}
        />
        <fieldset disabled={locked} className="min-w-0 space-y-4">
          <legend className="sr-only">
            {item ? `Wording of “${item.title}”` : "Wording of the new item"}
          </legend>
          <Field
            id={errs.idFor("title")}
            label="Title (what judges choose by)"
            error={errs.errors.title}
          >
            {(control) => (
              <Input
                {...control}
                value={title}
                maxLength={200}
                onChange={(e) => {
                  setTitle(e.target.value);
                  errs.clear("title");
                }}
              />
            )}
          </Field>
          {list.parts.map(field)}
          <div className="flex items-start gap-2">
            <Checkbox
              id={`${ids}-retired`}
              className="mt-0.5"
              checked={retired}
              onCheckedChange={(value) => setRetired(value === true)}
            />
            <Label htmlFor={`${ids}-retired`} className="font-normal">
              Retired: no longer offered to judges (decisions that chose it
              still print it)
            </Label>
          </div>
        </fieldset>
        {item ? (
          <div className="mt-6 border-t pt-4">
            <p className="mb-2 text-sm text-muted-foreground">
              Deleting removes the item and its wording for good. If a judge’s
              unfinished decision has chosen it, retire it instead.
            </p>
            <Button
              variant="danger"
              size="sm"
              disabled={locked}
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 aria-hidden />
              Delete item
            </Button>
          </div>
        ) : null}
      </SheetBody>
      <SheetFooter>
        <Button variant="outline" size="sm" disabled={saving} onClick={onClose}>
          Close item
        </Button>
        {/* Never disabled for an empty title (AC-X7); aria-disabled only while a request is in flight. */}
        <Button
          size="sm"
          aria-disabled={locked || undefined}
          onClick={() => void save()}
        >
          {saving ? (
            <Loader2
              className="animate-spin motion-reduce:animate-none"
              aria-hidden
            />
          ) : null}
          Save item
        </Button>
      </SheetFooter>
      {item ? (
        <ConfirmDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          title={`Delete “${item.title}”?`}
          description="The item and its wording are deleted. Documents already made keep their text."
          cancelLabel="Keep it"
          confirmLabel="Delete item"
          destructive
          onConfirm={remove}
        />
      ) : null}
    </>
  );
}
