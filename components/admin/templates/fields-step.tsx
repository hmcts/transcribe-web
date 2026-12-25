"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AddGroupDialog } from "@/components/admin/templates/add-group-dialog";
import { BoxList, UnsetSection } from "@/components/admin/templates/box-list";
import type { Question } from "@/components/admin/templates/field-configuration";
import { FieldPane } from "@/components/admin/templates/field-pane";
import { ProblemsSummary } from "@/components/admin/templates/problems-summary";
import { SaveBar } from "@/components/admin/templates/save-bar";
import { useTemplates } from "@/components/admin/templates/template-provider";
import { UnsetBoxPane } from "@/components/admin/templates/unset-box-pane";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useContentLists } from "@/hooks/use-content-lists";
import { useVersionState } from "@/hooks/use-template-versioning";
import { announce } from "@/lib/announce";
import {
  answersOf,
  fieldToSave,
  groupOf,
  groupsOf,
  groupTitle,
  message,
  moveField,
  moveToGroup,
  NEW_RULE,
  onJudgeForm,
} from "@/lib/template-editing";
import {
  BOX_LIST_TARGET,
  boxesWithoutField,
  type ControlTarget,
  controlTargetOf,
  newFieldFor,
  type ProblemLink,
  problemLinksOf,
} from "@/lib/template-problems";
import { takeFieldsSummaryFocus } from "@/lib/template-upload";
import { judgesKeep, versionSavedToast } from "@/lib/template-versioning";
import {
  ANSWER_TYPES,
  isAsked,
  ownValue,
  saveTemplate,
  type TemplateBox,
  type TemplateField,
  type TemplateFieldType,
  TemplateRefusedError,
  type TemplateSave,
} from "@/lib/templates-api";
import { toast } from "@/lib/toast";

/**
 * The Fields step (DIAAT-563 T-4, S-6.7, templates-16): two panes, the boxes of the Word file
 * on the left (each filled by one field) and the settings of the chosen one on the right, and
 * the Save bar when there are unsaved edits.
 *
 * The edits are the provider's working copy (`setWorking`), so they survive a visit to Preview or
 * Publish; a save is applied from the API's answer, never from a reload; nothing in the two panes
 * can be edited while a save is in flight (the `fieldset` is disabled, `aria-busy`). The leave and
 * jurisdiction-switch guards are the template route's.
 *
 * The problems summary (`ProblemsSummary`, templates-31) lists what stops the template being
 * tested or going live, each as a link that selects its box and focuses the control that fixes
 * it; it takes focus after a refused save and when an upload left problems. The section "Boxes
 * with no field yet" (`UnsetSection`) lists the boxes no field fills, first, and the pane of one
 * has **Create field**, which adds the API's suggested field (`proposals`) to the working copy.
 */

/** The width below which the settings are under the list (the prototype's 1100 px). */
const STACKED_QUERY = "(max-width: 1099px)";

export function FieldsStep() {
  const {
    code,
    current,
    working,
    setWorking,
    unsaved,
    busy,
    setBusy,
    refused,
    setRefused,
    discard,
    applySaved,
    boxFocus,
    setBoxFocus,
  } = useTemplates();
  const {
    lists,
    ready: listsReady,
    failure: listsFailure,
    retry: retryLists,
  } = useContentLists(code);
  // Under `template_versioning` (unit 25): what judges keep while this is saved as a version.
  const versionState = useVersionState(current);
  const [chosen, setChosen] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const paneRef = useRef<HTMLElement>(null);

  const fields = working?.fields ?? [];
  // The boxes no field of the working copy fills (a field created here fills its box).
  const unsetBoxes = current ? boxesWithoutField(current.boxes, fields) : [];
  // The chosen box survives a save (it is kept by tag); with none chosen, or one that is gone,
  // the first box is shown.
  const selected =
    chosen !== null &&
    (fields.some((f) => f.tag === chosen) ||
      unsetBoxes.some((b) => b.key === chosen))
      ? chosen
      : (fields[0]?.tag ?? unsetBoxes[0]?.key ?? null);

  const focusRow = useCallback((tag: string | null) => {
    if (tag === null) return;
    const rows = listRef.current?.querySelectorAll<HTMLButtonElement>(
      "button[data-tag]:not([data-move])"
    );
    for (const row of rows ?? []) {
      if (row.dataset.tag === tag) {
        row.focus();
        return;
      }
    }
  }, []);

  // A move of focus to the chosen row, once a save or a discard has redrawn the page (the
  // Save bar, which had focus, has gone). Asked for by raising `refocus`.
  const [refocus, setRefocus] = useState(0);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  // A row asked for by tag (unit 23's first new box) wins over the chosen one, once.
  const rowToFocus = useRef<string | null>(null);
  useEffect(() => {
    if (refocus === 0) return;
    focusRow(rowToFocus.current ?? selectedRef.current);
    rowToFocus.current = null;
  }, [refocus, focusRow]);

  // After a move, focus stays on the arrow that was pressed, or on the other arrow when the
  // pressed one became disabled (a disabled button cannot keep focus), else on the row's select
  // button (WCAG 2.4.3). Asked for by raising `moved`, once the list has been redrawn.
  const [moved, setMoved] = useState(0);
  const movedFocus = useRef<{ tag: string; direction: "up" | "down" } | null>(
    null
  );
  useEffect(() => {
    const target = movedFocus.current;
    if (moved === 0 || !target) return;
    const arrows = [
      target.direction,
      target.direction === "up" ? "down" : "up",
    ];
    const buttons = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>(
        "button[data-tag]"
      ) ?? []
    ).filter((b) => b.dataset.tag === target.tag);
    const next =
      arrows
        .map((a) => buttons.find((b) => b.dataset.move === a))
        .find((b) => b && !b.disabled) ??
      buttons.find((b) => b.dataset.move === undefined);
    next?.focus();
  }, [moved]);

  // A new file (unit 23) asks for its first box with no field to be selected and focused. Taken
  // once, when the step shows the API's copy that has the box; a box that is not there (the
  // template changed again) drops the request.
  useEffect(() => {
    if (boxFocus === null || !current) return;
    setBoxFocus(null);
    if (!current.boxes.some((box) => box.key === boxFocus)) return;
    const requested = boxFocus;
    setChosen(requested);
    rowToFocus.current = requested;
    announce(
      `Settings for ${current.fields.find((f) => f.tag === requested)?.label || requested} shown`
    );
    setRefocus((n) => n + 1);
  }, [boxFocus, current, setBoxFocus]);

  // The problems summary takes focus after a refused save, and once when the upload page sent
  // the person here with problems left (it leaves a note, taken once).
  const summaryRef = useRef<HTMLDivElement>(null);
  const [summaryFocus, setSummaryFocus] = useState(0);
  useEffect(() => {
    if (summaryFocus > 0) summaryRef.current?.focus();
  }, [summaryFocus]);
  const currentId = current?.id;
  useEffect(() => {
    if (currentId && takeFieldsSummaryFocus(currentId)) {
      summaryRef.current?.focus();
    }
  }, [currentId]);

  // A problem's link: show its box, then focus the first of the controls that fix it that the
  // pane has drawn. Asked for by setting `aim`, once the pane has been redrawn.
  const [aim, setAim] = useState<ControlTarget | null>(null);
  useEffect(() => {
    if (!aim) return;
    for (const id of aim.ids) {
      if (id === BOX_LIST_TARGET) {
        focusRow(
          listRef.current?.querySelector<HTMLButtonElement>(
            "button[data-tag]:not([data-move])"
          )?.dataset.tag ?? null
        );
        return;
      }
      const control = document.getElementById(id);
      if (control && !control.matches(":disabled")) {
        control.focus();
        return;
      }
    }
  }, [aim, focusRow]);

  // Try again for the content lists. The message goes when they load, so focus moves on from its
  // button to the chosen row; if they fail again it stays, and the failure is said again.
  const retryButton = useRef<HTMLButtonElement>(null);
  const [retrying, setRetrying] = useState(false);
  async function retryContentLists() {
    if (retrying) return;
    setRetrying(true);
    const hadFocus = document.activeElement === retryButton.current;
    const loaded = await retryLists();
    setRetrying(false);
    announce(
      loaded
        ? "Content lists loaded"
        : "The content lists still could not be loaded"
    );
    if (loaded && hadFocus) setRefocus((n) => n + 1);
  }

  if (!current || !working) return null;

  const problems = problemLinksOf(current, refused);
  const targetOf = (problem: ProblemLink) => controlTargetOf(problem, fields);
  function goTo(problem: ProblemLink) {
    const target = targetOf(problem);
    const known =
      target.tag !== null &&
      (fields.some((f) => f.tag === target.tag) ||
        unsetBoxes.some((b) => b.key === target.tag));
    if (known) setChosen(target.tag);
    setAim({ ...target });
  }

  // "Create field" on a box with no field: the API's suggestion with the chosen type and name is
  // added to the working copy (it is saved with Save changes), and its name is the next thing.
  function createField(
    box: TemplateBox,
    type: TemplateFieldType,
    label: string
  ) {
    if (fields.some((f) => f.tag === box.key)) return;
    const made = newFieldFor(box, current?.proposals?.[box.key], type, label);
    setWorking((draft) =>
      draft.fields.some((f) => f.tag === box.key)
        ? draft
        : {
            ...draft,
            fields: [...draft.fields, made],
            optionText: {
              ...draft.optionText,
              [box.key]: made.options.join("\n"),
            },
          }
    );
    setChosen(box.key);
    toast.success(`Field created for ${box.key}`);
    setAim({ tag: box.key, ids: ["te-label"] });
  }

  const groups = groupsOf(fields, working.groups);
  const nameOf = (tag: string) => {
    const f = fields.find((each) => each.tag === tag);
    return f?.label || tag;
  };

  // Move up or down among the box's peers: it changes the order of `fields`, which is the
  // order of the judge's form and of the Notes sections.
  function move(tag: string, delta: -1 | 1) {
    const result = moveField(fields, tag, delta);
    if (!result) return;
    setWorking((draft) => {
      const again = moveField(draft.fields, tag, delta);
      return again ? { ...draft, fields: again.fields } : draft;
    });
    // The pane keeps showing the box it showed, though the first box may now be another.
    setChosen((now) => now ?? selected);
    movedFocus.current = { tag, direction: delta < 0 ? "up" : "down" };
    setMoved((n) => n + 1);
    announce(
      `${nameOf(tag)} moved ${delta < 0 ? "up" : "down"}, now ${result.position} of ${result.count}`
    );
  }

  // The question goes to the end of the group's block in `fields` order. A group it leaves
  // empty stays until Save (it is not stored), as an added one does.
  function moveGroup(tag: string, group: string) {
    const f = fields.find((each) => each.tag === tag);
    if (!f || !moveToGroup(fields, tag, group)) return;
    const left = groupOf(f);
    setChosen((now) => now ?? selected);
    setWorking((draft) => {
      const next = moveToGroup(draft.fields, tag, group);
      if (!next) return draft;
      const emptied =
        left !== "" &&
        !draft.groups.includes(left) &&
        !next.some((o) => onJudgeForm(o, next) && groupOf(o) === left);
      return {
        ...draft,
        fields: next,
        groups: emptied ? [...draft.groups, left] : draft.groups,
      };
    });
    announce(`${nameOf(tag)} moved to ${groupTitle(group)}`);
  }

  function addGroup(name: string) {
    setWorking((draft) => ({ ...draft, groups: [...draft.groups, name] }));
  }

  const field = fields.find((f) => f.tag === selected) ?? null;
  const unsetBox =
    field === null
      ? (unsetBoxes.find((b) => b.key === selected) ?? null)
      : null;

  function update(tag: string, change: Partial<TemplateField>) {
    setWorking((draft) => ({
      ...draft,
      fields: draft.fields.map((f) =>
        f.tag === tag ? { ...f, ...change } : f
      ),
    }));
  }

  function setType(f: TemplateField, type: TemplateFieldType) {
    update(f.tag, {
      type,
      // Written text starts with a paragraph to write (prototype line 3506).
      ...(type === "written" && !f.rules?.length && { rules: [NEW_RULE] }),
    });
  }

  function setOptions(tag: string, text: string) {
    setWorking((draft) => ({
      ...draft,
      optionText: { ...draft.optionText, [tag]: text },
    }));
  }

  function select(tag: string) {
    setChosen(tag);
    const f = fields.find((each) => each.tag === tag);
    announce(`Settings for ${f?.label || tag} shown`);
    // Under the list the settings can be out of sight: bring them into view. Focus stays on the
    // row.
    if (
      typeof window.matchMedia === "function" &&
      window.matchMedia(STACKED_QUERY).matches
    ) {
      paneRef.current?.scrollIntoView?.({ block: "nearest" });
    }
  }

  async function save() {
    if (!current || !working) return;
    setBusy(true);
    try {
      const body: TemplateSave = {
        name: working.name,
        service: working.service.trim() || null,
        stage: working.stage,
        // Absent from an API from before DIAAT-336: not sent then.
        ...(current.shared_as_base !== undefined && {
          shared_as_base: working.shared,
        }),
        version: current.version,
        fields: working.fields.map((f) =>
          fieldToSave(f, working.optionText, working.fields)
        ),
      };
      const saved = await saveTemplate(code ?? "", current.id, body);
      setRefused(null);
      // A group with no question is not stored: it goes with the save.
      setWorking((draft) => ({ ...draft, groups: [] }));
      // A Live template saved under versioning says which version it made, and which judges keep.
      toast.success(
        (versionState ? versionSavedToast(current, saved) : null) ??
          `Saved ${saved.name}`
      );
      applySaved(saved);
      setRefocus((n) => n + 1);
    } catch (err) {
      if (err instanceof TemplateRefusedError && err.problems.length > 0) {
        // Kept for the problems summary; nothing was saved. The summary takes focus.
        setRefused(err.problems);
        toast.error("The template cannot be saved yet: see what is missing.");
        setSummaryFocus((n) => n + 1);
      } else {
        toast.error(message(err));
      }
    } finally {
      setBusy(false);
    }
  }

  function discardEdits() {
    discard();
    toast.info("Changes discarded");
    setRefocus((n) => n + 1);
  }

  // DIAAT-412: the questions whose answers written text can print.
  const answerable = fields.flatMap((f) =>
    isAsked(f.type) ? [{ tag: f.tag, label: f.label || f.tag }] : []
  );
  // DIAAT-411: the questions written text can depend on, with their answers.
  const questionsFor = (tag: string): Question[] =>
    fields.flatMap((o) =>
      o.tag !== tag && ANSWER_TYPES.includes(o.type)
        ? [
            {
              tag: o.tag,
              label: o.label || o.tag,
              answers: answersOf(
                o,
                lists,
                ownValue(working.optionText, o.tag) ?? ""
              ),
            },
          ]
        : []
    );

  return (
    <div className="space-y-3" data-slot="fields-step">
      <ProblemsSummary
        problems={problems}
        targetOf={targetOf}
        onGo={goTo}
        summaryRef={summaryRef}
      />

      <p className="text-sm text-muted-foreground">
        Each box in the Word file is filled by one field.{" "}
        <b className="font-semibold text-foreground">Questions</b> are asked in
        the hearing’s Details, in this order and grouping.{" "}
        <b className="font-semibold text-foreground">Dictated sections</b>{" "}
        become the sections in Notes. BenchNotes fills the rest.
      </p>

      {listsFailure !== null ? (
        <Notice
          variant="red"
          title="The content lists could not be loaded."
          actions={
            <Button
              ref={retryButton}
              type="button"
              variant="outline"
              size="sm"
              aria-disabled={retrying}
              onClick={() => void retryContentLists()}
            >
              Try again
            </Button>
          }
        >
          {listsFailure}
        </Notice>
      ) : null}

      {/* Nothing can be edited while a save is under way (the editor then reopens from the
          API's copy, which would drop it). */}
      <fieldset
        disabled={busy}
        aria-busy={busy}
        className="m-0 min-w-0 border-0 p-0"
      >
        <div
          data-slot="ted"
          className="grid min-h-[560px] overflow-hidden rounded-[14px] border min-[1100px]:grid-cols-[320px_minmax(0,1fr)]"
        >
          <BoxList
            listRef={listRef}
            fields={fields}
            added={working.groups}
            selected={selected}
            onSelect={select}
            onMove={move}
            unset={
              <UnsetSection
                boxes={unsetBoxes}
                selected={selected}
                onSelect={select}
              />
            }
            footer={
              <AddGroupDialog
                groups={groups.filter((g) => g !== "").map(groupTitle)}
                onAdd={addGroup}
              />
            }
          />
          {field ? (
            <FieldPane
              key={field.tag}
              paneRef={paneRef}
              templateId={current.id}
              field={field}
              fields={fields}
              places={
                current.boxes.find((b) => b.key === field.tag)?.count ?? 1
              }
              lists={lists}
              listsReady={listsReady}
              options={ownValue(working.optionText, field.tag) ?? ""}
              onOptions={(text) => setOptions(field.tag, text)}
              onChange={(change) => update(field.tag, change)}
              onType={(type) => setType(field, type)}
              groups={groups}
              onGroup={(group) => moveGroup(field.tag, group)}
              questions={questionsFor(field.tag)}
              answerable={answerable}
            />
          ) : unsetBox ? (
            <UnsetBoxPane
              key={unsetBox.key}
              paneRef={paneRef}
              box={unsetBox}
              proposal={current.proposals?.[unsetBox.key]}
              lists={lists}
              onCreate={(type, label) => createField(unsetBox, type, label)}
            />
          ) : (
            <p className="p-6 text-sm text-muted-foreground">
              No box has a field yet.
            </p>
          )}
        </div>
      </fieldset>

      {unsaved ? (
        <SaveBar
          stage={current.stage}
          judgesKeep={judgesKeep(versionState)}
          saving={busy}
          onDiscard={discardEdits}
          onSave={() => void save()}
        />
      ) : null}
    </div>
  );
}
