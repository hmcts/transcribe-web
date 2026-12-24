"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FIELD_CONTROL } from "@/components/ui/field-control";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { nameLabelOf } from "@/lib/template-field-copy";
import {
  labelFromTag,
  NEW_LABEL_CONTROL_ID,
  NEW_TYPE_CONTROL_ID,
  proposalHint,
  startingTypeOf,
} from "@/lib/template-problems";
import {
  FIELD_TYPE_GROUPS,
  type TemplateBox,
  type TemplateContentList,
  type TemplateField,
  type TemplateFieldType,
} from "@/lib/templates-api";

const TITLE_ID = "te-unset-title";

/**
 * The right pane of the Fields step for a box that has no field yet (DIAAT-563 T-4, S-6.7,
 * templates-31; prototype lines 3411 to 3421): the box, how it is used, **What fills it?**
 * starting at the type the API suggested (`proposals`) with the reason, the name, and
 * **Create field**, which adds the suggested field to the working copy. Until the box has a
 * field the template cannot be saved past Draft.
 *
 * The pane is keyed by the box's key by its parent, so the type and name start afresh for
 * another box.
 */
export function UnsetBoxPane({
  box,
  proposal,
  lists,
  onCreate,
  paneRef,
}: {
  box: TemplateBox;
  /** The field the API suggested for it, when it did. */
  proposal?: TemplateField;
  lists: TemplateContentList[];
  onCreate: (type: TemplateFieldType, label: string) => void;
  paneRef?: React.Ref<HTMLElement>;
}) {
  const [type, setType] = useState<TemplateFieldType>(
    startingTypeOf(box, proposal)
  );
  const [label, setLabel] = useState(proposal?.label || labelFromTag(box.key));
  const hintId = "te-newtype-hint";
  return (
    <section
      ref={paneRef}
      aria-labelledby={TITLE_ID}
      data-slot="unset-box-pane"
      className="min-w-0 px-4 py-5 min-[1100px]:px-[26px] min-[1100px]:py-[22px]"
    >
      <p className="mb-0.5 text-xs font-semibold text-muted-foreground">
        BOX IN THE WORD FILE
      </p>
      <h2 id={TITLE_ID} className="break-words font-mono text-lg font-semibold">
        {box.key}
      </h2>
      <p className="mb-[18px] mt-1.5 text-sm text-muted-foreground">
        A {box.kind} content control, used {box.count} time
        {box.count === 1 ? "" : "s"}. Nothing fills it yet, so the document
        would print it empty.
      </p>
      <div className="grid gap-4 min-[600px]:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor={NEW_TYPE_CONTROL_ID}>What fills it?</Label>
          <select
            id={NEW_TYPE_CONTROL_ID}
            aria-describedby={hintId}
            className={`${FIELD_CONTROL} w-full`}
            value={type}
            onChange={(e) => setType(e.target.value as TemplateFieldType)}
          >
            {FIELD_TYPE_GROUPS.map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.types.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <p id={hintId} className="text-xs text-muted-foreground">
            {proposalHint(proposal, lists)}
          </p>
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor={NEW_LABEL_CONTROL_ID}>{nameLabelOf(type)}</Label>
          <Input
            id={NEW_LABEL_CONTROL_ID}
            value={label}
            maxLength={200}
            onChange={(e) => setLabel(e.target.value)}
          />
        </div>
      </div>
      <div className="mt-4">
        <Button type="button" onClick={() => onCreate(type, label)}>
          Create field
        </Button>
      </div>
    </section>
  );
}
