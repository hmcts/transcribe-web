"use client";

import { AlertTriangle, ArrowDown, ArrowUp } from "lucide-react";
import type React from "react";
import {
  groupOf,
  groupsOf,
  groupTitle,
  onJudgeForm,
  peersOf,
} from "@/lib/template-editing";
import {
  FIELD_TYPES,
  isAsked,
  type TemplateBox,
  type TemplateField,
} from "@/lib/templates-api";
import { cn } from "@/lib/utils";

/**
 * The left pane of the Fields step (DIAAT-563 T-4, S-6.7, templates-16): every box that has a
 * field, as a judge will meet it: the questions (by group), what BenchNotes fills in, and the
 * dictated sections. Each row is a button that selects the box; the selected one has
 * `aria-current="true"` (and a bar on its left, so the state is not colour alone). The rows are
 * in one list with no roving tabindex: Tab goes row, then its Move up and Move down buttons
 * (templates-19; AC-X4: nothing needs dragging), then the next row.
 *
 * `unset` is the section "Boxes with no field yet" (`UnsetSection`, templates-31), drawn first.
 * `footer` holds the "Add a group of questions" button (templates-19).
 */

export interface BoxSection {
  /** Stable key. */
  key: string;
  /** The heading text. */
  title: string;
  fields: TemplateField[];
  /** A group of questions: its name, "" for the default group (called "Questions"). */
  group?: string;
}

/**
 * The sections of the list, in order. The questions are one section per group, in the order of
 * the judge's form (first appearance, SD-4): the default group, called "Questions", and the
 * groups the questions name (`group`), then the groups added here that hold none yet
 * (`added`). A Same as box that repeats a question is on the judge's form, so it is listed in
 * its group, in `fields` order; the other boxes BenchNotes fills in are not asked.
 */
export function sectionsOf(
  fields: TemplateField[],
  added: readonly string[] = []
): {
  questions: BoxSection[];
  filled: BoxSection;
  dictated: BoxSection;
} {
  return {
    questions: groupsOf(fields, added).map((group) => ({
      key: group ? `group:${group}` : "questions",
      title: group ? `Questions · ${group}` : groupTitle(group),
      group,
      fields: fields.filter(
        (f) => onJudgeForm(f, fields) && groupOf(f) === group
      ),
    })),
    filled: {
      key: "filled",
      title: "Filled in by BenchNotes",
      fields: fields.filter(
        (f) => !onJudgeForm(f, fields) && f.type !== "dictated"
      ),
    },
    dictated: {
      key: "dictated",
      title: "Dictated sections (Notes)",
      fields: fields.filter((f) => f.type === "dictated"),
    },
  };
}

/** The label of a field type, as the Field type control shows it. */
export function typeLabelOf(type: TemplateField["type"]): string {
  return FIELD_TYPES.find((t) => t.value === type)?.label ?? type;
}

export function BoxList({
  fields,
  added = [],
  selected,
  onSelect,
  onMove,
  unset,
  footer,
  listRef,
}: {
  fields: TemplateField[];
  /** Groups added here that hold no question yet (they are not saved: templates-19). */
  added?: readonly string[];
  /** The tag of the selected box. */
  selected: string | null;
  onSelect: (tag: string) => void;
  /** templates-19: move a box one place up (-1) or down (1) among its peers. */
  onMove?: (tag: string, delta: -1 | 1) => void;
  /** templates-31: the section "Boxes with no field yet", first in the list. */
  unset?: React.ReactNode;
  /** templates-19: the "Add a group of questions" button, last in the list. */
  footer?: React.ReactNode;
  listRef?: React.Ref<HTMLDivElement>;
}) {
  const { questions, filled, dictated } = sectionsOf(fields, added);
  return (
    <div
      ref={listRef}
      data-slot="box-list"
      className="min-w-0 border-b py-2 min-[1100px]:max-h-[72vh] min-[1100px]:overflow-y-auto min-[1100px]:border-b-0 min-[1100px]:border-r"
    >
      <h2 className="sr-only">Boxes in the Word file</h2>
      {unset}
      {questions.map((section) => (
        <Section
          key={section.key}
          section={section}
          all={fields}
          selected={selected}
          onSelect={onSelect}
          onMove={onMove}
          emptyText="No questions in this group"
          unsavedNote={
            section.group
              ? "A group with no questions is not saved."
              : undefined
          }
        />
      ))}
      <Section
        section={filled}
        all={fields}
        selected={selected}
        onSelect={onSelect}
        onMove={onMove}
        emptyText={null}
      />
      <Section
        section={dictated}
        all={fields}
        selected={selected}
        onSelect={onSelect}
        onMove={onMove}
        emptyText={null}
      />
      {footer ? <div className="px-4 py-3">{footer}</div> : null}
    </div>
  );
}

/**
 * "Boxes with no field yet" (templates-31, S-6.7; prototype line 3390): the boxes of the Word
 * file that no field fills, first in the list, with a warning icon and the badge "Set up" (the
 * words, so the state is not colour alone). Each row selects the box, as any row does; its pane
 * has **Create field**. Nothing is drawn when every box has a field.
 */
export function UnsetSection({
  boxes,
  selected,
  onSelect,
}: {
  boxes: TemplateBox[];
  selected: string | null;
  onSelect: (key: string) => void;
}) {
  if (boxes.length === 0) return null;
  return (
    <>
      <h3 className="flex items-center justify-between gap-2 px-4 pb-1.5 pt-3.5 text-xs font-semibold uppercase tracking-wide text-[color:var(--bn-warning,#a35a05)]">
        <span>Boxes with no field yet</span>
        <span className="font-normal normal-case tracking-normal">
          {boxes.length}
        </span>
      </h3>
      <ul className="m-0 list-none p-0" data-slot="unset-boxes">
        {boxes.map((b) => {
          const on = b.key === selected;
          return (
            <li key={b.key} className="flex items-center">
              <button
                type="button"
                data-tag={b.key}
                aria-current={on ? "true" : undefined}
                onClick={() => onSelect(b.key)}
                className={cn(
                  "flex min-h-9 min-w-0 flex-1 items-center gap-2 border-l-[3px] px-[13px] py-1.5 text-left text-[13.5px]",
                  "hover:bg-muted focus-visible:outline focus-visible:outline-[3px] focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--bn-focus,hsl(var(--ring)))]",
                  on
                    ? "border-foreground bg-[color:var(--bn-accent-soft,hsl(var(--muted)))] font-medium"
                    : "border-transparent"
                )}
              >
                <AlertTriangle
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-[color:var(--bn-warning,#a35a05)]"
                />
                <span className="min-w-0 flex-1 break-words font-mono text-[12.5px]">
                  {b.key}
                </span>
                <span className="shrink-0 rounded-full border px-2 text-[10.5px] leading-[18px] text-muted-foreground">
                  Set up
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Section({
  section,
  all,
  selected,
  onSelect,
  onMove,
  emptyText,
  unsavedNote,
}: {
  section: BoxSection;
  /** Every field of the template: a box's peers are found among them. */
  all: TemplateField[];
  selected: string | null;
  onSelect: (tag: string) => void;
  onMove?: (tag: string, delta: -1 | 1) => void;
  emptyText: string | null;
  /** Said under a group that holds no question. */
  unsavedNote?: string;
}) {
  return (
    <>
      <h3 className="flex items-center justify-between gap-2 px-4 pb-1.5 pt-3.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        <span>{section.title}</span>
        <span className="font-normal normal-case tracking-normal">
          {section.fields.length}
        </span>
      </h3>
      {section.fields.length > 0 ? (
        <ul className="m-0 list-none p-0">
          {section.fields.map((f) => {
            const peers = onMove ? peersOf(f, all) : [];
            const at = peers.indexOf(f);
            return (
              <BoxRow
                key={f.tag}
                field={f}
                on={f.tag === selected}
                onSelect={onSelect}
                move={
                  at < 0
                    ? undefined
                    : {
                        first: at === 0,
                        last: at === peers.length - 1,
                        onMove: (delta) => onMove?.(f.tag, delta),
                      }
                }
              />
            );
          })}
        </ul>
      ) : emptyText ? (
        <>
          <p className="px-4 py-1 text-xs text-muted-foreground">{emptyText}</p>
          {unsavedNote ? (
            <p className="px-4 py-1 text-xs text-muted-foreground">
              {unsavedNote}
            </p>
          ) : null}
        </>
      ) : null}
    </>
  );
}

function BoxRow({
  field,
  on,
  onSelect,
  move,
}: {
  field: TemplateField;
  on: boolean;
  onSelect: (tag: string) => void;
  /** Set for a box that can move: whether it is first or last among its peers. */
  move?: { first: boolean; last: boolean; onMove: (delta: -1 | 1) => void };
}) {
  const name = field.label || field.tag;
  return (
    <li className="flex items-center">
      <button
        type="button"
        data-tag={field.tag}
        aria-current={on ? "true" : undefined}
        onClick={() => onSelect(field.tag)}
        className={cn(
          "flex min-h-9 min-w-0 flex-1 items-center gap-2 border-l-[3px] px-[13px] py-1.5 text-left text-[13.5px]",
          "hover:bg-muted focus-visible:outline focus-visible:outline-[3px] focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--bn-focus,hsl(var(--ring)))]",
          on
            ? "border-foreground bg-[color:var(--bn-accent-soft,hsl(var(--muted)))] font-medium"
            : "border-transparent"
        )}
      >
        <span className="min-w-0 flex-1 break-words">
          {field.label || field.tag}
        </span>
        {isAsked(field.type) && !field.required ? (
          <span className="shrink-0 text-xs text-muted-foreground">
            optional
          </span>
        ) : null}
        <span className="shrink-0 rounded-full border px-2 text-[10.5px] leading-[18px] text-muted-foreground">
          {typeLabelOf(field.type)}
        </span>
      </button>
      {move ? (
        // Two icon buttons with no visible text, so no visible label for the name to disagree
        // with (AC-X6); 28 px square (WCAG 2.5.8 asks 24). The one that cannot move is disabled.
        <span className="flex shrink-0 items-center gap-0.5 pr-2">
          <MoveButton
            direction="up"
            tag={field.tag}
            name={name}
            disabled={move.first}
            onClick={() => move.onMove(-1)}
          />
          <MoveButton
            direction="down"
            tag={field.tag}
            name={name}
            disabled={move.last}
            onClick={() => move.onMove(1)}
          />
        </span>
      ) : null}
    </li>
  );
}

function MoveButton({
  direction,
  tag,
  name,
  disabled,
  onClick,
}: {
  direction: "up" | "down";
  tag: string;
  name: string;
  disabled: boolean;
  onClick: () => void;
}) {
  const Icon = direction === "up" ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      data-move={direction}
      data-tag={tag}
      aria-label={`Move ${name} ${direction}`}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex size-7 items-center justify-center rounded-md text-muted-foreground",
        "hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40",
        "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-0 focus-visible:outline-[color:var(--bn-focus,hsl(var(--ring)))]"
      )}
    >
      <Icon aria-hidden="true" className="size-4" />
    </button>
  );
}
