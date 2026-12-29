"use client";

import {
  ArrowDown,
  ArrowUp,
  List,
  Loader2,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import { createElement, useEffect, useId, useState } from "react";
import { AdminEditor } from "@/components/editor/admin-editor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useJurisdictionSwitchGuard } from "@/hooks/use-jurisdiction-switch-guard";
import {
  type ContentItemWrite,
  type ContentList,
  type ContentListItem,
  type ContentPartKind,
  type ContentPartWrite,
  createContentItem,
  createContentList,
  deleteContentItem,
  deleteContentList,
  describeLegalWordingError,
  orderContentItems,
  updateContentItem,
  updateContentList,
} from "@/lib/admin-api";
import { holdJurisdictionSwitch } from "@/lib/jurisdiction-switch";
import { toast } from "@/lib/toast";

/**
 * One of the jurisdiction's content lists, as its Legal Text Manager keeps it: its
 * name, its parts (what each item holds, and the Word box tag a template prints it
 * in), and its items, in the order judges see them and documents print them. A new
 * list or part needs no release. What templates use stays: a part a template prints,
 * a list a template chooses from, an item a judge's unfinished decision chose (retire
 * it instead).
 */

export const PART_KINDS: { value: ContentPartKind; label: string }[] = [
  { value: "short_text", label: "Short text" },
  { value: "long_text", label: "Long text" },
  { value: "lines", label: "Lines" },
];

const kindLabel = (kind: ContentPartKind) =>
  PART_KINDS.find((k) => k.value === kind)?.label ?? kind;

const failed = (err: unknown, fallback: string) =>
  toast.error(describeLegalWordingError(err, undefined, fallback));

const names = (templates: string[]) =>
  templates.map((name) => `“${name}”`).join(", ");

export function ContentListEditor({
  list,
  onChanged,
}: {
  /** Undefined for a new list. */
  list?: ContentList;
  /** After a change: the lists load again, with ``id`` chosen (null: none). */
  onChanged: (id: string | null) => Promise<void>;
}) {
  const ids = useId();
  const [name, setName] = useState(list?.name ?? "");
  const [parts, setParts] = useState<ContentPartWrite[]>(
    list?.parts.map((p) => ({ ...p })) ?? [{ name: "", kind: "long_text" }]
  );
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Saving the list loads it again, which would drop an item's unsaved changes.
  const [itemUnsaved, setItemUnsaved] = useState(false);
  const [itemBusy, setItemBusy] = useState(false);
  const blocked = saving || itemBusy || itemUnsaved;
  const usedBy = list?.used_by ?? [];
  const loadedParts = JSON.stringify(
    list?.parts.map((p) => ({ ...p })) ?? [{ name: "", kind: "long_text" }]
  );
  useJurisdictionSwitchGuard({
    busy: saving,
    unsaved:
      name !== (list?.name ?? "") || JSON.stringify(parts) !== loadedParts,
  });
  const partUsers = (id?: string) =>
    (id && list?.parts_used_by[id]) || ([] as string[]);

  const changePart = (index: number, change: Partial<ContentPartWrite>) =>
    setParts((all) =>
      all.map((p, i) => (i === index ? { ...p, ...change } : p))
    );

  async function save() {
    setSaving(true);
    try {
      const body = { name: name.trim(), parts };
      const saved = await holdJurisdictionSwitch(
        list ? updateContentList(list.id, body) : createContentList(body)
      );
      toast.success(`Saved the list “${saved.name}”`);
      // As saved (trimmed, parts with their ids): nothing left unsaved, though the
      // editor stays open when the saved name and parts are those it opened with.
      setName(saved.name);
      setParts(saved.parts.map((p) => ({ ...p })));
      await onChanged(saved.id);
    } catch (err) {
      failed(err, "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!list) return;
    setSaving(true);
    try {
      await holdJurisdictionSwitch(deleteContentList(list.id));
      toast.success(`Deleted the list “${list.name}”`);
      await onChanged(null);
    } catch (err) {
      failed(err, "Delete failed");
      setSaving(false);
    }
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex shrink-0 items-center justify-between border-b px-6 py-4">
        <div className="flex min-w-0 items-center gap-3">
          <List className="h-5 w-5 text-muted-foreground" aria-hidden />
          <h1 className="truncate text-lg font-semibold leading-tight">
            {list ? list.name : "New list"}
          </h1>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {list &&
            (confirmDelete ? (
              <Button
                variant="destructive"
                size="sm"
                disabled={blocked}
                onClick={() => void remove()}
              >
                Confirm delete
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                disabled={blocked || usedBy.length > 0}
                onClick={() => setConfirmDelete(true)}
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 className="mr-1.5 h-4 w-4" aria-hidden />
                Delete list
              </Button>
            ))}
          <Button
            size="sm"
            disabled={blocked || !name.trim()}
            onClick={() => void save()}
          >
            {saving ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <Save className="mr-1.5 h-4 w-4" aria-hidden />
            )}
            Save list
          </Button>
        </div>
      </header>
      <div className="flex-1 space-y-6 overflow-y-auto px-6 py-6">
        {itemUnsaved && (
          <p className="text-sm text-muted-foreground">
            Save or close the item you are editing before saving the list.
          </p>
        )}
        {usedBy.length > 0 && (
          <p className="text-sm text-muted-foreground">
            Templates choose from this list: {names(usedBy)}. It cannot be
            deleted while they do.
          </p>
        )}
        <div className="space-y-1.5">
          <Label htmlFor={`${ids}-name`}>Name</Label>
          <Input
            id={`${ids}-name`}
            value={name}
            maxLength={200}
            disabled={saving}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <fieldset className="space-y-3" disabled={saving}>
          <legend className="text-sm font-medium">Parts</legend>
          <p className="text-xs text-muted-foreground">
            What each item holds. A template prints a part in a Word box tagged
            as shown, or in any box set to print it. Add as many or as few as
            the wording needs.
          </p>
          {parts.map((part, index) => {
            const users = partUsers(part.id);
            const label = part.name || `part ${index + 1}`;
            return (
              <div
                // Parts have no id until saved; editing one keeps its place.
                key={part.id ?? `new-${index}`}
                className="space-y-2 rounded-md border p-3"
              >
                <div className="grid gap-2 sm:grid-cols-[1fr_12rem_auto]">
                  <Input
                    aria-label={`Name of ${label}`}
                    value={part.name}
                    maxLength={200}
                    onChange={(e) =>
                      changePart(index, { name: e.target.value })
                    }
                  />
                  <Select
                    value={part.kind}
                    disabled={users.length > 0}
                    onValueChange={(v) =>
                      changePart(index, { kind: v as ContentPartKind })
                    }
                  >
                    <SelectTrigger aria-label={`Kind of ${label}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PART_KINDS.map((k) => (
                        <SelectItem key={k.value} value={k.value}>
                          {k.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${label}`}
                    disabled={users.length > 0}
                    onClick={() =>
                      setParts((all) => all.filter((_, i) => i !== index))
                    }
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  {part.tag
                    ? `Word box tag: ${part.tag}`
                    : "Its Word box tag is made from its name when saved."}
                  {users.length > 0 &&
                    ` Printed by ${names(users)}: it stays, and its kind cannot change.`}
                </p>
              </div>
            );
          })}
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setParts((all) => [...all, { name: "", kind: "short_text" }])
            }
          >
            <Plus className="mr-1 h-4 w-4" aria-hidden />
            Add part
          </Button>
        </fieldset>

        {list ? (
          <ContentItems
            list={list}
            disabled={saving}
            onUnsaved={setItemUnsaved}
            onBusy={setItemBusy}
            onChanged={onChanged}
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            Save the list to add its items.
          </p>
        )}
      </div>
    </div>
  );
}

/** A list's items, in order, and the one being edited. */
export function ContentItems({
  list,
  disabled,
  onUnsaved,
  onBusy,
  onChanged,
  headingLevel = 2,
}: {
  list: ContentList;
  /** The level of the "Items" heading: 3 under a list's name (/manage/lists), 2 on /admin. */
  headingLevel?: 2 | 3;
  /** While the list itself saves. */
  disabled: boolean;
  onUnsaved: (unsaved: boolean) => void;
  onBusy: (busy: boolean) => void;
  onChanged: (id: string | null) => Promise<void>;
}) {
  // The item being edited: its id, or "new"; whether it has unsaved changes; and
  // whether it is being saved or deleted (nothing else is opened meanwhile).
  const [editing, setEditing] = useState<string | null>(null);
  const [unsaved, setUnsaved] = useState(false);
  const [itemBusy, setItemBusy] = useState(false);
  const [moving, setMoving] = useState(false);
  // The item last saved, as the API gave it back: kept should the list not load again
  // (a new item then still saves as itself, not as another new one).
  const [lastSaved, setLastSaved] = useState<ContentListItem | null>(null);
  const busy = disabled || itemBusy || moving;
  useEffect(() => onUnsaved(unsaved), [unsaved, onUnsaved]);
  useEffect(() => onBusy(itemBusy || moving), [itemBusy, moving, onBusy]);
  /** Open another item (or none): asks first if the open one would lose changes. */
  const edit = (id: string | null) => {
    if (id === editing || busy) return;
    if (
      unsaved &&
      !window.confirm("Discard your unsaved changes to this item?")
    )
      return;
    setUnsaved(false);
    setEditing(id);
  };
  const edited =
    editing === "new"
      ? undefined
      : (list.items.find((i) => i.id === editing) ??
        (lastSaved?.id === editing ? lastSaved : undefined));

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

  return (
    <section className="space-y-3" aria-labelledby={`items-${list.id}`}>
      {createElement(
        `h${headingLevel}`,
        { id: `items-${list.id}`, className: "text-sm font-medium" },
        "Items"
      )}
      <p className="text-xs text-muted-foreground">
        Judges choose by title, in this order, and documents print them in it.
      </p>
      {list.items.length === 0 && (
        <p className="text-sm text-muted-foreground">No items yet.</p>
      )}
      <ul className="space-y-1">
        {list.items.map((item, index) => (
          <li key={item.id} className="flex items-center gap-2 text-sm">
            <div className="flex gap-1">
              <Button
                variant="ghost"
                size="icon"
                disabled={busy || index === 0}
                aria-label={`Move ${item.title} up`}
                onClick={() => void move(index, -1)}
              >
                <ArrowUp className="h-4 w-4" aria-hidden />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                disabled={busy || index === list.items.length - 1}
                aria-label={`Move ${item.title} down`}
                onClick={() => void move(index, 1)}
              >
                <ArrowDown className="h-4 w-4" aria-hidden />
              </Button>
            </div>
            <button
              type="button"
              disabled={busy}
              aria-current={editing === item.id ? "true" : undefined}
              className="underline-offset-2 hover:underline disabled:opacity-50"
              onClick={() => edit(item.id)}
            >
              {item.title}
            </button>
            {item.retired && <Badge variant="secondary">Retired</Badge>}
          </li>
        ))}
      </ul>
      <Button
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => edit("new")}
      >
        <Plus className="mr-1 h-4 w-4" aria-hidden />
        Add item
      </Button>
      {editing && (
        <ContentItemForm
          key={editing}
          list={list}
          item={edited}
          disabled={disabled || moving}
          onUnsaved={setUnsaved}
          onBusy={setItemBusy}
          onClose={() => edit(null)}
          onChanged={async (saved) => {
            setUnsaved(false);
            setLastSaved(saved);
            await onChanged(list.id);
            setEditing(saved?.id ?? null);
          }}
        />
      )}
    </section>
  );
}

const lines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

function ContentItemForm({
  list,
  item,
  disabled,
  onUnsaved,
  onBusy,
  onClose,
  onChanged,
}: {
  list: ContentList;
  /** Undefined for a new item. */
  item?: ContentListItem;
  /** While the list saves or its items move: it loads again then. */
  disabled: boolean;
  onUnsaved: (unsaved: boolean) => void;
  onBusy: (busy: boolean) => void;
  onClose: () => void;
  /** After a save or delete: the item saved, to keep editing (null: none). */
  onChanged: (saved: ContentListItem | null) => Promise<void>;
}) {
  const ids = useId();
  const [title, setTitle] = useState(item?.title ?? "");
  // Each part's value as typed: lines one per line.
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      list.parts.map((p) => {
        const value = item?.values[p.id];
        return [p.id, Array.isArray(value) ? value.join("\n") : (value ?? "")];
      })
    )
  );
  const [retired, setRetired] = useState(item?.retired ?? false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // What was last saved (or loaded), to tell whether there are changes to save.
  const [loaded, setLoaded] = useState(() =>
    JSON.stringify({ title, values, retired })
  );
  const current = JSON.stringify({ title, values, retired });
  const unsaved = current !== loaded;
  useJurisdictionSwitchGuard({ busy: saving, unsaved });
  useEffect(() => onUnsaved(unsaved), [unsaved, onUnsaved]);
  useEffect(() => onBusy(saving), [saving, onBusy]);
  // Closed (another item opened, or the list loaded again) mid-save: not busy.
  useEffect(() => () => onBusy(false), [onBusy]);

  async function save() {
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
      await onChanged(saved);
    } catch (err) {
      failed(err, "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!item) return;
    setSaving(true);
    try {
      await holdJurisdictionSwitch(deleteContentItem(list.id, item.id));
      toast.success(`Deleted “${item.title}”`);
      await onChanged(null);
    } catch (err) {
      failed(err, "Delete failed");
      setSaving(false);
    }
  }

  return (
    <fieldset
      disabled={saving || disabled}
      className="space-y-3 rounded-md border bg-muted/30 p-3"
    >
      <legend className="px-1 text-sm font-medium">
        {item ? `Edit “${item.title}”` : "New item"}
      </legend>
      <div className="space-y-1.5">
        <Label htmlFor={`${ids}-title`}>Title (what judges choose by)</Label>
        <Input
          id={`${ids}-title`}
          value={title}
          maxLength={200}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
      {list.parts.map((part) => (
        <div key={part.id} className="space-y-1.5">
          <Label
            id={`${ids}-${part.id}-label`}
            htmlFor={
              part.kind === "long_text" ? undefined : `${ids}-${part.id}`
            }
          >
            {part.name}{" "}
            <span className="font-normal text-muted-foreground">
              ({kindLabel(part.kind)}
              {part.kind === "lines" && ", one per line"})
            </span>
          </Label>
          {part.kind === "short_text" ? (
            <Input
              id={`${ids}-${part.id}`}
              value={values[part.id] ?? ""}
              maxLength={2000}
              onChange={(e) =>
                setValues((all) => ({ ...all, [part.id]: e.target.value }))
              }
            />
          ) : part.kind === "long_text" ? (
            // The same editor as the live site's: what it writes is the Markdown the
            // document prints (headings, lists, citations, quotations).
            <AdminEditor
              labelledBy={`${ids}-${part.id}-label`}
              disabled={saving || disabled}
              className="rounded-md border p-2"
              value={values[part.id] ?? ""}
              onChange={(text) =>
                setValues((all) => ({ ...all, [part.id]: text }))
              }
            />
          ) : (
            <Textarea
              id={`${ids}-${part.id}`}
              rows={4}
              value={values[part.id] ?? ""}
              onChange={(e) =>
                setValues((all) => ({ ...all, [part.id]: e.target.value }))
              }
            />
          )}
        </div>
      ))}
      <div className="flex items-center gap-2">
        <Checkbox
          id={`${ids}-retired`}
          checked={retired}
          onCheckedChange={(value) => setRetired(value === true)}
        />
        <Label htmlFor={`${ids}-retired`} className="font-normal">
          Retired: no longer offered to judges (decisions that chose it still
          print it)
        </Label>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={!title.trim()} onClick={() => void save()}>
          <Save className="mr-1 h-4 w-4" aria-hidden />
          Save item
        </Button>
        {item &&
          (confirmDelete ? (
            <Button
              variant="destructive"
              size="sm"
              onClick={() => void remove()}
            >
              Confirm delete
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="mr-1 h-4 w-4" aria-hidden />
              Delete item
            </Button>
          ))}
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
    </fieldset>
  );
}
