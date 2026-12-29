import type { DecisionDocument, LayoutNode } from "@/lib/decision/types";

// The contract of specs/decision-ask.md 2.2 as a check: `contractProblems(document)` lists what is wrong
// with a document, empty when it is whole. Later units use it on the documents they build.

const KINDS = ["question", "dictated", "written", "from_list", "same_as"];
const STATES = ["filled", "gap", "empty_optional", "empty_dictated"];
const SOURCES = ["details", "notes", "benchnotes"];
const GAP_KINDS = ["question", "invalid", "dictated"];
const LAYOUT_KINDS = ["paragraph", "heading", "table", "notice", "unsupported"];
const DOC_STATES = ["none", "draft", "ready", "issued"];

function walk(nodes: LayoutNode[], visit: (node: LayoutNode) => void) {
  for (const node of nodes) {
    visit(node);
    for (const row of node.rows ?? [])
      for (const cell of row) walk(cell, visit);
  }
}

export function contractProblems(doc: DecisionDocument): string[] {
  const problems: string[] = [];
  const say = (text: string) => problems.push(text);

  // JSON never holds undefined: a key with no value is left out.
  if (JSON.stringify(doc) !== JSON.stringify(JSON.parse(JSON.stringify(doc))))
    say("not JSON-safe");
  if (JSON.stringify(doc).includes("undefined")) say("undefined in JSON");

  if (!doc.template?.id || !doc.template.name || !doc.template.revision)
    say("template needs id, name and revision");
  if (
    doc.template &&
    doc.template.version_number !== null &&
    typeof doc.template.version_number !== "number"
  )
    say("template.version_number is a number or null");

  const ids = new Set<string>();
  const boxes = new Set<string>();
  walk(doc.layout, (node) => {
    if (!LAYOUT_KINDS.includes(node.kind)) say(`layout kind ${node.kind}`);
    if (ids.has(node.id)) say(`layout id ${node.id} repeats`);
    ids.add(node.id);
    for (const run of node.runs) {
      const hasText = "text" in run && typeof run.text === "string";
      const hasBox = "box" in run && typeof run.box === "string";
      if (hasText === hasBox) say(`run of ${node.id} holds text or a box`);
      if (hasBox) boxes.add((run as { box: string }).box);
    }
    if (node.kind === "table" && !node.rows)
      say(`table ${node.id} has no rows`);
    if (node.kind === "heading" && !(node.level && node.level <= 9))
      say(`heading ${node.id} needs a level`);
  });

  for (const [tag, block] of Object.entries(doc.blocks)) {
    if (block.tag !== tag) say(`block key ${tag} is not its tag`);
    if (!KINDS.includes(block.kind)) say(`${tag}: kind ${block.kind}`);
    if (!STATES.includes(block.state)) say(`${tag}: state ${block.state}`);
    if (!SOURCES.includes(block.source?.kind))
      say(`${tag}: source ${block.source?.kind}`);
    if (!block.label) say(`${tag}: label`);
    if (!Array.isArray(block.paragraphs)) say(`${tag}: paragraphs`);
    for (const paragraph of block.paragraphs)
      if (typeof paragraph.text !== "string") say(`${tag}: paragraph text`);
    if (block.kind === "question" && block.editable)
      say(`${tag}: a question is not editable in place (DA-10)`);
    if (block.kind === "dictated" && block.source.kind !== "notes")
      say(`${tag}: a dictated box comes from the notes`);
    if (
      block.source.kind === "notes" &&
      typeof block.source.section_index !== "number"
    )
      say(`${tag}: a notes source has a section_index`);
    if (
      (block.state === "gap" || block.state === "empty_dictated") &&
      block.paragraphs.length === 0
    )
      say(`${tag}: a gap prints its marker`);
    if (block.state === "empty_optional" && block.paragraphs.length > 0)
      say(`${tag}: an empty optional box prints nothing`);
    if (typeof block.edited !== "boolean") say(`${tag}: edited`);
    if (typeof block.source_changed !== "boolean")
      say(`${tag}: source_changed`);
  }
  for (const tag of boxes)
    if (!(tag in doc.blocks)) say(`layout box ${tag} has no block`);

  for (const gap of doc.gaps) {
    const block = doc.blocks[gap.tag];
    if (!block) {
      say(`gap ${gap.tag} has no block`);
      continue;
    }
    if (!GAP_KINDS.includes(gap.kind)) say(`gap kind ${gap.kind}`);
    if (gap.kind === "dictated" && block.state !== "empty_dictated")
      say(`gap ${gap.tag}: dictated gap on a ${block.state} box`);
    if (gap.kind !== "dictated" && block.state !== "gap")
      say(`gap ${gap.tag}: ${gap.kind} gap on a ${block.state} box`);
    if (gap.kind === "invalid" && !gap.message)
      say(`gap ${gap.tag}: invalid has a message`);
  }
  const gapTags = new Set(doc.gaps.map((g) => g.tag));
  for (const block of Object.values(doc.blocks))
    if (
      (block.state === "gap" || block.state === "empty_dictated") &&
      !gapTags.has(block.tag)
    )
      say(`${block.tag} is a gap but not listed`);

  if (doc.incomplete !== doc.gaps.length > 0)
    say("incomplete is gaps.length > 0");
  if (doc.incomplete) {
    if (!doc.notice) say("an incomplete document has the notice");
    const first = doc.layout[0];
    if (first?.kind !== "notice" || first.runs[0] === undefined)
      say("the notice is the first layout node");
    else if ("text" in first.runs[0] && first.runs[0].text !== doc.notice)
      say("the first node says the notice");
  } else if (doc.notice !== null) say("a complete document has no notice");

  if (!DOC_STATES.includes(doc.state)) say(`state ${doc.state}`);
  if (doc.state === "issued") {
    if (!doc.issued_at) say("issued has issued_at");
    if (doc.version === null) say("issued has a version");
    for (const block of Object.values(doc.blocks))
      if (block.editable) say(`${block.tag}: issued is locked`);
  } else if (doc.issued_at !== null) say("only issued has issued_at");
  if (doc.state === "none" && (doc.version !== null || doc.saved_at !== null))
    say("none has no version and no saved_at");
  if (doc.state !== "none" && doc.version === null)
    say("a stored decision has a version");

  const { done, total } = doc.progress;
  if (
    !(
      Number.isInteger(done) &&
      Number.isInteger(total) &&
      done >= 0 &&
      done <= total
    )
  )
    say("progress");

  for (const quote of doc.quotes) {
    if (!quote.id || !quote.recording_id || !quote.segment_id || !quote.speaker)
      say(`quote ${quote.id}: ids and speaker`);
    if (typeof quote.start_time !== "number")
      say(`quote ${quote.id}: start_time`);
    if (quote.day !== null && !/^\d{4}-\d{2}-\d{2}$/.test(quote.day))
      say(`quote ${quote.id}: day is YYYY-MM-DD or null`);
    if (doc.blocks[quote.section_tag]?.kind !== "dictated")
      say(`quote ${quote.id}: goes under a dictated box`);
    if (
      typeof quote.unconfirmed_words !== "boolean" ||
      typeof quote.segment_present !== "boolean"
    )
      say(`quote ${quote.id}: flags`);
  }

  if (doc.view) {
    if (
      !Number.isInteger(doc.view.version) ||
      typeof doc.view.current !== "boolean"
    )
      say("view");
  }
  return problems;
}
