"use client";

import { useEffect, useRef } from "react";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RULE_TEXT_LIMIT } from "@/lib/template-editing";
import { BUILT_IN_PREFIX, BUILT_IN_VALUES } from "@/lib/template-values";
import { toast } from "@/lib/toast";

/**
 * Putting an answer or a value into a paragraph of written text (DIAAT-412), shared by the
 * live editor's `AnswerRules` and the Fields step's paragraphs (templates-18).
 *
 * `{{name}}` goes where the admin's cursor is, else at the end, and the cursor is kept after
 * it: React's update would otherwise put it at the end, and the next answer there.
 *
 * `texts` is the text of each paragraph; `setText` changes one.
 */
export function useInsertAtCursor(
  texts: string[],
  setText: (index: number, text: string) => void
) {
  const boxes = useRef<(HTMLTextAreaElement | null)[]>([]);
  // The text boxes given their starting cursor, which later renders must keep.
  const placed = useRef(new WeakSet<HTMLTextAreaElement>());
  const caret = useRef<{ index: number; at: number } | null>(null);
  useEffect(() => {
    if (!caret.current) return;
    boxes.current[caret.current.index]?.setSelectionRange(
      caret.current.at,
      caret.current.at
    );
    caret.current = null;
  });

  /** The `ref` of paragraph `index`'s text box. */
  const textRef = (index: number) => (box: HTMLTextAreaElement | null) => {
    // Until the admin places the cursor, an answer goes at the end.
    if (box && !placed.current.has(box)) {
      placed.current.add(box);
      box.setSelectionRange(box.value.length, box.value.length);
    }
    boxes.current[index] = box;
  };

  const insert = (index: number, tag: string) => {
    const text = texts[index];
    const box = boxes.current[index];
    const start = box?.selectionStart ?? text.length;
    const end = box?.selectionEnd ?? start;
    const placeholder = `{{${tag}}}`;
    const next = `${text.slice(0, start)}${placeholder}${text.slice(end)}`;
    if (next.length > RULE_TEXT_LIMIT) {
      toast.error("The paragraph is too long to add more to it.");
      return;
    }
    caret.current = { index, at: start + placeholder.length };
    setText(index, next);
  };

  return { textRef, insert };
}

/**
 * The "Add an answer or value" menu of a paragraph: the questions the judge answers, then
 * what BenchNotes knows. `id` is the base of the id of the sentence that says what it does.
 */
export function AnswerMenu({
  id,
  label,
  answerable,
  onInsert,
}: {
  id: string;
  /** What it adds to, for the accessible name: "paragraph 2 of Narrative". */
  label: string;
  answerable: { tag: string; label: string }[];
  /** The name to put between braces. */
  onInsert: (tag: string) => void;
}) {
  return (
    <div className="space-y-1">
      <Select
        value=""
        // Prefixed: a question's tag can be the name of one of the values.
        onValueChange={(choice) => {
          const name = choice.slice(choice.indexOf(":") + 1);
          // A value named as a question is tagged: {{Year}} would print that question's answer.
          const shadowed =
            choice.startsWith("value:") &&
            answerable.some((q) => q.tag === name);
          onInsert(shadowed ? `${BUILT_IN_PREFIX}${name}` : name);
        }}
      >
        <SelectTrigger
          aria-label={`Add an answer or value to ${label}`}
          aria-describedby={id}
        >
          <SelectValue placeholder="Add an answer or value" />
        </SelectTrigger>
        <SelectContent>
          {answerable.length > 0 && (
            <SelectGroup>
              <SelectLabel>The judge's answers</SelectLabel>
              {answerable.map((q) => (
                <SelectItem key={q.tag} value={`answer:${q.tag}`}>
                  {q.label}
                </SelectItem>
              ))}
            </SelectGroup>
          )}
          <SelectGroup>
            <SelectLabel>What BenchNotes knows</SelectLabel>
            {BUILT_IN_VALUES.map((v) => (
              <SelectItem key={v.value} value={`value:${v.value}`}>
                {v.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      <span id={id} className="block text-xs text-muted-foreground">
        Puts the judge's answer to another question, or something BenchNotes
        knows, into this text where your cursor is. It shows here as{" "}
        {"{{name}}"} and is replaced in the document.
      </span>
    </div>
  );
}
