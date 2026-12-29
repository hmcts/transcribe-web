"use client";

import { Plus } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import {
  AnswerMenu,
  useInsertAtCursor,
} from "@/components/admin/templates/answer-insert";
import type { Question } from "@/components/admin/templates/field-configuration";
import { SettingSelect } from "@/components/admin/templates/setting-controls";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { announce } from "@/lib/announce";
import {
  ALWAYS,
  ASKED,
  NEW_RULE,
  RULE_TEXT_LIMIT,
} from "@/lib/template-editing";
import type { AnswerRule } from "@/lib/templates-api";

/** The id of the text box of paragraph `index` (0-based): the problems summary focuses it. */
export const ruleControlId = (index: number) => `te-rule${index}`;

/**
 * The paragraphs of a Text written here box (DIAAT-563 T-7, S-6.7, templates-18; prototype
 * lines 3449 to 3463; DIAAT-411/412 parity): printed in this order, each always or only when a
 * question has a given answer. One card per paragraph, then Add a paragraph.
 *
 * The saved paragraphs are the live editor's (`rules`, each `{field, answer, text}`). An
 * answer or value goes into the text where the cursor is (the live menu, not the prototype's
 * append-only popover). Focus: after Add the new text box has it; after Remove the Add button
 * does, and the removal is announced; a change of the question keeps focus on its select and
 * says to choose the answer.
 */
export function ParagraphSettings({
  rules,
  questions,
  answerable,
  listsReady,
  onRules,
}: {
  rules: AnswerRule[];
  /** The questions a paragraph can depend on, with their answers. */
  questions: Question[];
  /** The questions the judge answers, whose answers a paragraph can print. */
  answerable: { tag: string; label: string }[];
  /** Whether the content lists have loaded: a list question's answers are its items. */
  listsReady: boolean;
  onRules: (rules: AnswerRule[]) => void;
}) {
  const id = useId();
  const addButton = useRef<HTMLButtonElement>(null);
  // Where focus goes once the change is on the page.
  const focusAfter = useRef<"add" | "last" | null>(null);
  useEffect(() => {
    const where = focusAfter.current;
    focusAfter.current = null;
    if (where === "add") addButton.current?.focus();
    else if (where === "last")
      document.getElementById(ruleControlId(rules.length - 1))?.focus();
  });

  const change = (index: number, rule: Partial<AnswerRule>) =>
    onRules(rules.map((r, i) => (i === index ? { ...r, ...rule } : r)));
  const { textRef, insert } = useInsertAtCursor(
    rules.map((r) => r.text),
    (index, text) => change(index, { text })
  );

  return (
    <div data-slot="paragraphs" className="flex min-w-0 flex-col gap-3">
      <div>
        <h3 className="text-sm font-semibold">Paragraphs</h3>
        <p id={`${id}-intro`} className="mt-1 text-sm text-muted-foreground">
          Printed in this order. Each prints always, or only when a question has
          a given answer. Insert the judge’s answers, or what BenchNotes knows:
          judge, jurisdiction, year and today.
        </p>
      </div>
      <ol className="m-0 flex list-none flex-col gap-3 p-0">
        {rules.map((rule, index) => {
          const n = index + 1;
          const question = questions.find((q) => q.tag === rule.field);
          const answers = question?.answers ?? [];
          return (
            // Paragraphs have no identity of their own; editing one keeps its place.
            <li
              key={index}
              className="flex min-w-0 flex-col gap-3 rounded-[var(--bn-r-md,0.5rem)] border p-3.5"
            >
              <div className="grid gap-3 min-[600px]:grid-cols-2">
                <SettingSelect
                  id={`te-ruleWhen${index}`}
                  label={`Paragraph ${n} prints`}
                  value={rule.field ? `${ASKED}${rule.field}` : ALWAYS}
                  onChange={(choice) => {
                    const field =
                      choice === ALWAYS ? "" : choice.slice(ASKED.length);
                    // Another question has other answers: none is chosen yet.
                    change(index, { field, answer: "" });
                    const asked = questions.find((q) => q.tag === field);
                    if (asked)
                      announce(`Now choose the answer to “${asked.label}”`);
                  }}
                >
                  <option value={ALWAYS}>Always</option>
                  {questions.map((q) => (
                    <option key={q.tag} value={`${ASKED}${q.tag}`}>
                      When “{q.label}” is answered
                    </option>
                  ))}
                  {rule.field && !question ? (
                    <option value={`${ASKED}${rule.field}`}>
                      A question this template no longer has
                    </option>
                  ) : null}
                </SettingSelect>
                {rule.field ? (
                  <SettingSelect
                    id={`te-ruleAnswer${index}`}
                    label="With the answer"
                    value={rule.answer}
                    onChange={(answer) => change(index, { answer })}
                  >
                    {/* Not chosen yet, or no longer offered: say so rather than show another. */}
                    <option value="" disabled>
                      Choose an answer
                    </option>
                    {answers.map((a) => (
                      <option key={a.value} value={a.value}>
                        {a.label}
                      </option>
                    ))}
                    {rule.answer &&
                    !answers.some((a) => a.value === rule.answer) ? (
                      <option value={rule.answer}>
                        {listsReady
                          ? "An answer it no longer has"
                          : "The answer (not loaded yet)"}
                      </option>
                    ) : null}
                  </SettingSelect>
                ) : null}
              </div>
              <Field id={ruleControlId(index)} label={`Text of paragraph ${n}`}>
                {(control) => (
                  <Textarea
                    {...control}
                    ref={textRef(index)}
                    rows={4}
                    maxLength={RULE_TEXT_LIMIT}
                    value={rule.text}
                    onChange={(e) => change(index, { text: e.target.value })}
                  />
                )}
              </Field>
              <AnswerMenu
                id={`${id}-answer-${index}`}
                label={`paragraph ${n}`}
                answerable={answerable}
                onInsert={(tag) => insert(index, tag)}
              />
              <div>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    focusAfter.current = "add";
                    onRules(rules.filter((_, i) => i !== index));
                    announce(`Paragraph ${n} removed`);
                  }}
                >
                  Remove paragraph {n}
                </Button>
              </div>
            </li>
          );
        })}
      </ol>
      <div>
        <Button
          ref={addButton}
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            focusAfter.current = "last";
            onRules([...rules, NEW_RULE]);
          }}
        >
          <Plus aria-hidden />
          Add a paragraph
        </Button>
      </div>
    </div>
  );
}
