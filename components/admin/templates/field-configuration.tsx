"use client";

import { Plus, Trash2 } from "lucide-react";
import { useId } from "react";
import {
  AnswerMenu,
  useInsertAtCursor,
} from "@/components/admin/templates/answer-insert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  ALWAYS,
  ASKED,
  NEW_RULE,
  NO_HEADING,
  OFFER_OTHER,
  OFFER_OTHER_NOTE,
  OPTIONS_HINT,
  RULE_TEXT_LIMIT,
  TYPED,
  tooLongOptions,
  tooLongOptionText,
} from "@/lib/template-editing";
import {
  type AnswerRule,
  isAsked,
  LIST_TYPES,
  PRINT_AS,
  type PrintAs,
  partKind,
  type TemplateContentList,
  type TemplateField,
  TITLE_PART,
} from "@/lib/templates-api";

/** A question written text can depend on (DIAAT-411), and its answers as saved. */
export interface Question {
  tag: string;
  label: string;
  answers: { value: string; label: string }[];
}

export function FieldConfiguration({
  field,
  fields,
  lists,
  listsReady,
  options,
  onOptions,
  onChange,
  questions,
  answerable,
}: {
  field: TemplateField;
  fields: TemplateField[];
  lists: TemplateContentList[];
  listsReady: boolean;
  options: string;
  onOptions: (text: string) => void;
  onChange: (change: Partial<TemplateField>) => void;
  questions: Question[];
  /** The questions the judge answers, whose answers written text can print. */
  answerable: { tag: string; label: string }[];
}) {
  const name = field.label || field.tag;
  // Not from the tag, which can hold spaces (an ID reference list would split it).
  const hintId = useId();
  if (LIST_TYPES.includes(field.type)) {
    const list = lists.find((l) => l.id === field.content_list);
    const tooLong = tooLongOptions(options);
    return (
      <div className="space-y-2">
        <div className="space-y-1">
          <Label htmlFor={`${hintId}-from`} className="text-xs">
            Options
          </Label>
          <Select
            value={field.content_list ?? TYPED}
            onValueChange={(v) =>
              onChange({
                content_list: v === TYPED ? null : v,
                // What it printed of the other options goes with them.
                part: null,
                heading: null,
                print_as: null,
                text_before: null,
                empty_text: null,
              })
            }
          >
            <SelectTrigger
              id={`${hintId}-from`}
              aria-label={`Options of ${name}`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TYPED}>Typed here</SelectItem>
              {lists.length > 0 && (
                <SelectGroup>
                  <SelectLabel>The items of a content list</SelectLabel>
                  {lists.map((l) => (
                    <SelectItem key={l.id} value={l.id}>
                      {l.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
              {field.content_list && !list && (
                <SelectItem value={field.content_list}>
                  {listsReady
                    ? "A list this jurisdiction no longer has"
                    : "A content list (loading)"}
                </SelectItem>
              )}
            </SelectContent>
          </Select>
        </div>
        {field.content_list ? (
          <>
            <p className="text-xs text-muted-foreground">
              Judges choose by the items' titles, in the list's order. The Legal
              Text Manager keeps the list in Document Content.
            </p>
            <PrintSettings
              name={name}
              field={field}
              list={list}
              listsReady={listsReady}
              onChange={onChange}
            />
          </>
        ) : (
          <>
            <Textarea
              aria-label={`Options for ${name}`}
              aria-describedby={
                tooLong.length > 0 ? `${hintId} ${hintId}-long` : hintId
              }
              aria-invalid={tooLong.length > 0 || undefined}
              rows={Math.min(8, Math.max(3, options.split("\n").length))}
              value={options}
              onChange={(e) => onOptions(e.target.value)}
            />
            <span id={hintId} className="block text-xs text-muted-foreground">
              {OPTIONS_HINT}
            </span>
            {tooLong.length > 0 && (
              <ul
                id={`${hintId}-long`}
                className="space-y-0.5 text-xs font-medium text-red-600 dark:text-red-400"
              >
                {tooLong.map((option) => (
                  <li key={option.number}>{tooLongOptionText(option)}</li>
                ))}
              </ul>
            )}
            {field.type === "multi_select" && (
              <PrintAsSelect name={name} field={field} onChange={onChange} />
            )}
          </>
        )}
        <div className="flex items-start gap-2">
          <Checkbox
            id={`${hintId}-other`}
            checked={!!field.other}
            onCheckedChange={(value) =>
              onChange({ other: value === true || undefined })
            }
            aria-describedby={`${hintId}-other-hint`}
          />
          <div className="space-y-0.5">
            <Label htmlFor={`${hintId}-other`} className="text-xs font-normal">
              {OFFER_OTHER} <span className="sr-only">for {name}</span>
            </Label>
            <span
              id={`${hintId}-other-hint`}
              className="block text-xs text-muted-foreground"
            >
              {OFFER_OTHER_NOTE}
            </span>
          </div>
        </div>
      </div>
    );
  }
  if (field.type === "from_list") {
    const onLists = fields.filter(
      (o) =>
        LIST_TYPES.includes(o.type) && o.content_list && o.tag !== field.tag
    );
    const question = onLists.find((o) => o.tag === field.question);
    const list = lists.find((l) => l.id === question?.content_list);
    const sameList = onLists.filter(
      (o) => question && o.content_list === question.content_list
    );
    return (
      <div className="space-y-2">
        <div className="space-y-1">
          <Label htmlFor={`${hintId}-question`} className="text-xs">
            Prints the items chosen in
          </Label>
          <Select
            value={field.question || undefined}
            onValueChange={(v) =>
              onChange({ question: v, part: null, heading: null })
            }
          >
            <SelectTrigger
              id={`${hintId}-question`}
              aria-label={`Question whose items ${name} prints`}
            >
              <SelectValue placeholder="Choose a question" />
            </SelectTrigger>
            <SelectContent>
              {onLists.map((o) => (
                <SelectItem key={o.tag} value={o.tag}>
                  {o.label || o.tag}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {onLists.length === 0 && (
            <p className="text-xs text-muted-foreground">
              Make another box a Choose one or Choose several question on a
              content list first.
            </p>
          )}
        </div>
        {question && (sameList.length > 1 || field.every_question) && (
          <div className="flex items-center gap-2">
            <Checkbox
              id={`${hintId}-every`}
              checked={!!field.every_question}
              onCheckedChange={(value) =>
                onChange({ every_question: value === true })
              }
            />
            <Label htmlFor={`${hintId}-every`} className="text-xs font-normal">
              Also print the items chosen in the other questions on this list
            </Label>
          </div>
        )}
        {question && (
          <PrintSettings
            name={name}
            field={field}
            list={list}
            listsReady={listsReady}
            onChange={onChange}
          />
        )}
      </div>
    );
  }
  if (field.type === "same_as") {
    // Any other box that prints something of its own: not itself, not another copy.
    const sources = fields.filter(
      (o) => o.tag !== field.tag && o.type !== "same_as"
    );
    // The box it was set to copy has since become a copy itself, or is gone: say
    // so here (saving would be refused), rather than show an empty choice.
    const stale =
      field.same_as && !sources.some((o) => o.tag === field.same_as)
        ? fields.find((o) => o.tag === field.same_as)
        : undefined;
    const staleText = field.same_as
      ? stale
        ? stale.tag === field.tag
          ? "It cannot print the same as itself: choose another box."
          : `“${stale.label || stale.tag}” now prints the same as another box: choose the box it copies, or another.`
        : sources.some((o) => o.tag === field.same_as)
          ? null
          : `“${field.same_as}” is not a box of this template any more: choose another.`
      : null;
    const copied = sources.find((o) => o.tag === field.same_as);
    return (
      <div className="space-y-1">
        <Label htmlFor={`${hintId}-same-as`} className="text-xs">
          Prints the same as
        </Label>
        <Select
          value={field.same_as || undefined}
          onValueChange={(v) => onChange({ same_as: v })}
        >
          <SelectTrigger
            id={`${hintId}-same-as`}
            aria-label={`Box whose content ${name} prints`}
          >
            <SelectValue placeholder="Choose a box" />
          </SelectTrigger>
          <SelectContent>
            {sources.map((o) => (
              <SelectItem key={o.tag} value={o.tag}>
                {o.label || o.tag} ({o.tag})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {staleText && (
          <p role="alert" className="text-xs text-destructive">
            {staleText}
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          {copied && isAsked(copied.type)
            ? `On the judge's form too, under its own title: it starts with the answer to “${copied.label || copied.tag}”, and the judge can change it. Left empty, it prints the same as that box.`
            : "Not on the judge's form: it prints whatever that box prints."}
        </p>
      </div>
    );
  }
  if (field.type === "written") {
    return (
      <AnswerRules
        name={name}
        rules={field.rules ?? []}
        questions={questions}
        onRules={(rules) => onChange({ rules })}
        answerable={answerable}
      />
    );
  }
  if (field.type === "dictated") {
    return (
      <span className="text-sm">
        A section the judge dictates, chosen by this field's label. Several
        boxes can each be one.
      </span>
    );
  }
  if (field.type === "text") {
    // DIAAT-340: as the IAC's form does for its first judge.
    return (
      <div className="flex items-center gap-2">
        <Checkbox
          id={`${hintId}-judge`}
          checked={field.prefill === "judge_name"}
          onCheckedChange={(value) =>
            onChange({ prefill: value === true ? "judge_name" : null })
          }
        />
        <Label htmlFor={`${hintId}-judge`} className="text-xs font-normal">
          Start with the signed-in judge's name (they can change it)
        </Label>
      </div>
    );
  }
  if (field.type === "long_text") {
    return (
      <span className="text-sm text-muted-foreground">
        The judge can write several paragraphs.
      </span>
    );
  }
  return <span className="text-sm text-muted-foreground">No list needed</span>;
}

/** How a box prints a list's items: which part, laid out how, with what before it,
 * and what when nothing is chosen. */
export function PrintSettings({
  name,
  field,
  list,
  listsReady,
  onChange,
}: {
  name: string;
  field: TemplateField;
  list: TemplateContentList | undefined;
  listsReady: boolean;
  onChange: (change: Partial<TemplateField>) => void;
}) {
  const id = useId();
  const kind = partKind(list, field.part);
  const headings = (list?.parts ?? []).filter((p) => p.kind === "short_text");
  const kindLabel = {
    short_text: "short text",
    long_text: "long text",
    lines: "lines",
  };
  return (
    <div className="space-y-2">
      <div className="space-y-1">
        <Label htmlFor={`${id}-part`} className="text-xs">
          Prints
        </Label>
        <Select
          value={field.part || TITLE_PART}
          onValueChange={(v) => onChange({ part: v, heading: null })}
        >
          <SelectTrigger id={`${id}-part`} aria-label={`What ${name} prints`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={TITLE_PART}>Their titles</SelectItem>
            {list?.parts.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.name} ({kindLabel[p.kind]})
              </SelectItem>
            ))}
            {field.part && field.part !== TITLE_PART && !kind && (
              <SelectItem value={field.part}>
                {listsReady
                  ? "A part the list no longer has"
                  : "A part of the list (loading)"}
              </SelectItem>
            )}
          </SelectContent>
        </Select>
      </div>
      {kind === "long_text" ? (
        <div className="space-y-1">
          <Label htmlFor={`${id}-heading`} className="text-xs">
            Heading above each item, in bold
          </Label>
          <Select
            value={field.heading || NO_HEADING}
            onValueChange={(v) =>
              onChange({ heading: v === NO_HEADING ? null : v })
            }
          >
            <SelectTrigger
              id={`${id}-heading`}
              aria-label={`Heading of ${name}`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_HEADING}>No heading</SelectItem>
              <SelectItem value={TITLE_PART}>Its title</SelectItem>
              {headings.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : (
        // Choose one has one answer: nothing several to lay out.
        field.type !== "dropdown" && (
          <PrintAsSelect name={name} field={field} onChange={onChange} />
        )
      )}
      <div className="space-y-1">
        <Label htmlFor={`${id}-before`} className="text-xs">
          Text before it (optional)
        </Label>
        <Input
          id={`${id}-before`}
          maxLength={2000}
          value={field.text_before ?? ""}
          onChange={(e) => onChange({ text_before: e.target.value || null })}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${id}-empty`} className="text-xs">
          When nothing is chosen, print (optional)
        </Label>
        <Input
          id={`${id}-empty`}
          aria-describedby={`${id}-empty-hint`}
          maxLength={2000}
          value={field.empty_text ?? ""}
          onChange={(e) => onChange({ empty_text: e.target.value || null })}
        />
        <span
          id={`${id}-empty-hint`}
          className="block text-xs text-muted-foreground"
        >
          Left blank, the line is removed when nothing is chosen.
        </span>
      </div>
    </div>
  );
}

export function PrintAsSelect({
  name,
  field,
  onChange,
}: {
  name: string;
  field: TemplateField;
  onChange: (change: Partial<TemplateField>) => void;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs">
        Several chosen print
      </Label>
      <Select
        value={field.print_as ?? "comma"}
        onValueChange={(v) =>
          onChange({ print_as: v === "comma" ? null : (v as PrintAs) })
        }
      >
        <SelectTrigger id={id} aria-label={`How ${name} prints several`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {PRINT_AS.map((p) => (
            <SelectItem key={p.value} value={p.value}>
              {p.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** DIAAT-438: the question stays on the judge's form, without its title. */
export function HideTitle({
  name,
  hidden,
  onHidden,
}: {
  name: string;
  hidden: boolean;
  onHidden: (hidden: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="mt-2 flex items-center gap-2">
      <Checkbox
        id={id}
        checked={hidden}
        aria-label={`Hide title on Hearing Details for ${name}`}
        onCheckedChange={(value) => onHidden(value === true)}
      />
      <Label htmlFor={id} className="text-xs font-normal">
        Hide title on Hearing Details
      </Label>
    </div>
  );
}

/**
 * DIAAT-411: the paragraphs of a box of text written here, in the order printed. Each
 * prints always, or only when a question has an answer, as the IAC's decision adds
 * its rule 28 paragraphs; with none printed, the box's line is removed.
 */
export function AnswerRules({
  name,
  rules,
  questions,
  onRules,
  answerable,
}: {
  name: string;
  rules: AnswerRule[];
  questions: Question[];
  onRules: (rules: AnswerRule[]) => void;
  answerable: { tag: string; label: string }[];
}) {
  const hintId = useId();
  const change = (index: number, rule: Partial<AnswerRule>) =>
    onRules(rules.map((r, i) => (i === index ? { ...r, ...rule } : r)));
  const { textRef, insert } = useInsertAtCursor(
    rules.map((r) => r.text),
    (index, text) => change(index, { text })
  );
  return (
    <div className="space-y-3">
      <p id={hintId} className="text-xs text-muted-foreground">
        Prints each paragraph in this order: always, or only when the judge
        gives an answer. With none printed, the line is removed. Use **bold**,
        lists and [placeholders] for the judge to complete. An added answer
        prints as its own box would (a date as 12 February 2026, a yes/no
        question as Yes or No). Left empty, it prints nothing, nor the comma
        next to it.
      </p>
      {rules.map((rule, index) => {
        const label = `paragraph ${index + 1} of ${name}`;
        const question = questions.find((q) => q.tag === rule.field);
        return (
          // Paragraphs have no identity of their own; editing one keeps its place.
          <fieldset key={index} className="space-y-2 rounded-md border p-2">
            <legend className="px-1 text-xs font-medium">
              Paragraph {index + 1}
            </legend>
            <Select
              value={rule.field ? `${ASKED}${rule.field}` : ALWAYS}
              onValueChange={(field) =>
                change(index, {
                  field: field === ALWAYS ? "" : field.slice(ASKED.length),
                  answer: "",
                })
              }
            >
              <SelectTrigger aria-label={`When ${label} prints`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALWAYS}>Always</SelectItem>
                {questions.map((q) => (
                  <SelectItem key={q.tag} value={`${ASKED}${q.tag}`}>
                    When {q.label} is answered
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {rule.field && (
              <Select
                value={rule.answer}
                onValueChange={(answer) => change(index, { answer })}
                disabled={!question}
              >
                <SelectTrigger aria-label={`Answer of ${label}`}>
                  <SelectValue placeholder="with the answer" />
                </SelectTrigger>
                <SelectContent>
                  {question?.answers.map((answer) => (
                    <SelectItem key={answer.value} value={answer.value}>
                      {answer.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <Textarea
              ref={textRef(index)}
              aria-label={`Text of ${label}`}
              aria-describedby={hintId}
              rows={4}
              maxLength={RULE_TEXT_LIMIT}
              placeholder="print"
              value={rule.text}
              onChange={(e) => change(index, { text: e.target.value })}
            />
            <AnswerMenu
              id={`${hintId}-answer-${index}`}
              label={label}
              answerable={answerable}
              onInsert={(tag) => insert(index, tag)}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Remove ${label}`}
              onClick={() => onRules(rules.filter((_, i) => i !== index))}
            >
              <Trash2 className="mr-1 h-4 w-4" aria-hidden />
              Remove
            </Button>
          </fieldset>
        );
      })}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => onRules([...rules, NEW_RULE])}
      >
        <Plus className="mr-1 h-4 w-4" aria-hidden />
        Add a paragraph
      </Button>
    </div>
  );
}
