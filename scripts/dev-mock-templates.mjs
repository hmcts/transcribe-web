/**
 * The templates part of the local API stand-in (scripts/dev-mock-api.mjs). DEVELOPMENT
 * ONLY, like the rest of it: in-memory, trusts what the token says, never deployed.
 *
 * It serves what the redesigned Templates screens need (DIAAT-563) so they can be driven
 * in a browser before the real API has every unit:
 *
 *   GET/POST          /api/admin/jurisdictions/{code}/templates      (POST: upload, or ?replace=&version=)
 *   PUT/DELETE        .../templates/{id}
 *   GET               .../templates/{id}/form
 *   POST              .../templates/{id}/preview          a small .docx
 *   POST              .../templates/{id}/preview-blocks   the document as blocks (unit 8)
 *   POST              .../templates/inspect               what a file holds, creating nothing (unit 6)
 *   POST              .../templates/from-base             GET .../base-templates
 *   GET               .../content-lists
 *   GET               .../templates/{id}/history          POST .../history/{n}/restore
 *   POST              .../templates/{id}/revision/discard (unit 32)
 *
 * Built to the contracts written in specs/templates.md for units 3, 4, 5, 6, 7, 8, 9, 10
 * and 32, not to the API code, which may not have them yet: the shapes and refusal texts
 * are the API's where it already has them (routes_dictation_privileged.py,
 * jurisdiction_templates.py, uploaded_templates.py), and the spec's where it does not.
 *
 * It is NOT a second implementation of template logic. It checks only what the screens
 * need: the required keys, the stage rules, and "problems" = a box with no field, a
 * question without options or a list, a From a list or Same as box that points nowhere,
 * written text with nothing in it, and no dictated section. It cannot read a .docx
 * beyond finding its content controls, and it never fills one: a preview is a small
 * document listing the sample values.
 *
 * The flags: `templates_redesign` (it equals the redesign, MOCK_REDESIGN, default on here so the new
 * screens run) and `template_versioning` (MOCK_TEMPLATE_VERSIONING, default on, and on only while the
 * redesign is). Switch them off to
 * see the API the old editor talks to: a Draft with problems is then refused, a template
 * of any stage can be deleted, and a Live template is saved in place.
 */
import { createHash, randomUUID } from "node:crypto";
import { inflateRawSync } from "node:zlib";

const MAX_TEMPLATE_BYTES = 2 * 1024 * 1024;
const MAX_NAME_LENGTH = 200;
const UPLOAD_CONTENT_TYPE = "application/octet-stream";
const DOCX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const STAGES = ["draft", "test", "live"];
const FIELD_TYPES = ["text", "long_text", "date", "number", "yes_no", "dropdown", "multi_select", "written", "from_list", "dictated", "same_as"];
const LIST_TYPES = ["dropdown", "multi_select"];
const NOT_ASKED = ["written", "from_list", "dictated", "same_as"];
const ANSWER_TYPES = ["dropdown", "multi_select", "yes_no"];
const CONFLICT = "The template was changed meanwhile. Reload it and make your change again.";
const SIGN_OFF_REQUIRED =
  "Record the service lead's sign-off before switching it on for everyone: their name, and that they have signed it off.";

// ---- a .docx, as little of it as is needed -------------------------------------------
// A .docx is a zip. This reads the central directory to find word/document.xml, and writes
// an uncompressed zip for the previews.

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** An uncompressed zip of `entries` ([name, string | Buffer]). */
export function makeZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content);
    const nameBytes = Buffer.from(name);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x21, 12); // 1 Jan 1980
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x21, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    centrals.push(central, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

/** The zip's entries by name, each read on demand; null when it is not a zip. */
function readZip(buffer) {
  try {
    let end = -1;
    for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 65535); i--) {
      if (buffer.readUInt32LE(i) === 0x06054b50) {
        end = i;
        break;
      }
    }
    if (end < 0) return null;
    const count = buffer.readUInt16LE(end + 10);
    let at = buffer.readUInt32LE(end + 16);
    const entries = new Map();
    for (let n = 0; n < count; n++) {
      if (buffer.readUInt32LE(at) !== 0x02014b50) return null;
      const method = buffer.readUInt16LE(at + 10);
      const size = buffer.readUInt32LE(at + 20);
      const nameLength = buffer.readUInt16LE(at + 28);
      const extraLength = buffer.readUInt16LE(at + 30);
      const commentLength = buffer.readUInt16LE(at + 32);
      const local = buffer.readUInt32LE(at + 42);
      const name = buffer.toString("utf8", at + 46, at + 46 + nameLength);
      entries.set(name, () => {
        if (buffer.readUInt32LE(local) !== 0x04034b50) return null;
        const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
        const raw = buffer.subarray(start, start + size);
        if (method === 0) return raw;
        if (method === 8) return inflateRawSync(raw, { maxOutputLength: 20 * 1024 * 1024 });
        return null;
      });
      at += 46 + nameLength + extraLength + commentLength;
    }
    return entries;
  } catch {
    return null;
  }
}

const unescapeXml = (text) =>
  text.replace(/&(lt|gt|quot|apos|amp);/g, (_, e) => ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" })[e]);
const escapeXml = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Refusals of a file BenchNotes cannot use, in the API's words (check_template_file). */
class FileRefused extends Error {}

/** The boxes (content controls) of a .docx, in document order. */
function boxesOfFile(data) {
  if (data.length === 0) throw new FileRefused("The file is empty.");
  if (data.length > MAX_TEMPLATE_BYTES) throw new FileRefused(`The file is larger than ${MAX_TEMPLATE_BYTES / (1024 * 1024)} MB.`);
  const entries = readZip(data);
  const part = entries?.get("word/document.xml");
  if (!part) throw new FileRefused("This is not a Word document (.docx).");
  if ([...entries.keys()].some((name) => /vbaProject|activeX|embeddings\//i.test(name))) {
    throw new FileRefused("The document contains macros, ActiveX controls or embedded objects.");
  }
  let xml;
  try {
    xml = part()?.toString("utf8");
  } catch {
    xml = undefined;
  }
  if (xml === undefined) throw new FileRefused("The document is damaged.");
  const boxes = new Map();
  for (const [, body] of xml.matchAll(/<w:sdt>([\s\S]*?)<\/w:sdt>/g)) {
    const attribute = (name) => /w:val="([^"]*)"/.exec(new RegExp(`<w:${name}\\b[^>]*>`).exec(body)?.[0] ?? "")?.[1];
    const key = unescapeXml(attribute("tag") ?? attribute("alias") ?? "").trim();
    if (!key) {
      const shown = unescapeXml([...body.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(""));
      throw new FileRefused(`A fill-in box has no tag or title (it shows “${shown}”). Give it a tag in Word.`);
    }
    let kind = "text";
    const options = [];
    if (/<w:(dropDownList|comboBox)\b/.test(body)) {
      kind = "dropdown";
      for (const [, item] of body.matchAll(/<w:listItem\b([^>]*)\/?>/g)) {
        const text = unescapeXml(/w:displayText="([^"]*)"/.exec(item)?.[1] ?? /w:value="([^"]*)"/.exec(item)?.[1] ?? "").trim();
        if (text && !options.includes(text)) options.push(text);
      }
    } else if (/<w:date\b/.test(body)) {
      kind = "date";
    }
    const existing = boxes.get(key);
    if (existing) {
      if (existing.kind !== kind) throw new FileRefused(`The box “${key}” is used as both a ${existing.kind} and a ${kind} box.`);
      existing.count += 1;
    } else {
      boxes.set(key, { key, label: unescapeXml(attribute("alias") ?? key), kind, options, count: 1 });
    }
  }
  if (boxes.size === 0) throw new FileRefused("The document has no fill-in boxes (content controls).");
  return [...boxes.values()];
}

/** A small valid .docx: a heading and one paragraph per line. */
function docxOf(lines) {
  const paragraph = ({ text, bold }) =>
    `<w:p><w:r>${bold ? "<w:rPr><w:b/></w:rPr>" : ""}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
  return makeZip([
    [
      "[Content_Types].xml",
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    ],
    [
      "_rels/.rels",
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    ],
    [
      "word/document.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${lines.map(paragraph).join("")}</w:body></w:document>`,
    ],
  ]);
}

// ---- reference data: content lists, as the screens choose from them -------------------
const item = (id, title, retired = false) => ({ id, title, retired });
const FW_PARTS = [
  { id: "content", name: "Content", tag: "LegalFramework", kind: "long_text" },
  { id: "issues", name: "Issues", tag: "Issues", kind: "lines" },
];
const CONTENT_LISTS = {
  IAC: [
    {
      id: "hearing-types",
      name: "Hearing types",
      parts: [
        { id: "heading", name: "Hearing title", tag: "HearingTitle", kind: "short_text" },
        { id: "text", name: "Hearing description", tag: "HearingText", kind: "long_text" },
      ],
      items: [item("f2f", "Face to face"), item("cvp", "CVP"), item("papers", "No hearing – decision on papers"), item("other", "Other")],
    },
    {
      id: "legal-frameworks",
      name: "Legal frameworks",
      parts: FW_PARTS,
      items: [
        item("pn", "Asylum Post-NABA"),
        item("pr", "Asylum Pre-NABA"),
        item("a3", "Article 3 – Deliberate Harm"),
        item("a8", "Article 8 Non-deportation"),
        item("hp", "Humanitarian Protection"),
        item("eus", "EU Settlement Scheme"),
        item("dev", "Devaseelan"),
        item("cred", "Credibility"),
      ],
    },
    {
      id: "anonymity",
      name: "Anonymity",
      parts: [
        { id: "header", name: "Order header", tag: "AnonymityHeader", kind: "short_text" },
        { id: "order", name: "Order text", tag: "AnonymityText", kind: "long_text" },
      ],
      items: [item("made", "Order made"), item("refused", "Sought but refused"), item("none", "No order")],
    },
  ],
  ET: [
    {
      id: "legal-frameworks",
      name: "Legal frameworks",
      parts: FW_PARTS,
      items: [item("ud", "Unfair dismissal"), item("dd", "Disability discrimination"), item("hol", "Holiday pay"), item("wtr", "Working time (old wording)", true)],
    },
  ],
};

// ---- the fixtures (prototype seed, lines 1207 to 1350 and 1404 to 1409) ----------------
const field = (tag, label, type, extra = {}) => ({
  tag,
  label,
  type,
  required: !NOT_ASKED.includes(type),
  options: [],
  source: null,
  ...extra,
});

/** The fields of Decision and reasons: one of each of the 11 types. */
function decisionAndReasonsFields() {
  return [
    field("CaseNumber", "Appeal number", "text", { group: "Case" }),
    field("HearingDate", "Hearing date", "date", { group: "Case" }),
    field("DocumentType", "Document type", "dropdown", { group: "Case", options: ["Decision", "Other"] }),
    field("Centre", "Hearing centre", "dropdown", {
      group: "Case",
      options: ["Taylor House", "Field House", "Hatton Cross", "Manchester", "Birmingham", "Bradford", "Glasgow", "Belfast", "Newport", "North Shields", "Nottingham", "Yarl’s Wood", "Harmondsworth", "Other"],
    }),
    field("HearingType", "Hearing type", "dropdown", { group: "Case", content_list: "hearing-types" }),
    field("JudgeName", "Judge", "text", { group: "Case", prefill: "judge_name" }),
    field("Appellant", "Appellant’s name", "text", { group: "Parties" }),
    field("AppellantRep", "Appellant’s representation", "dropdown", {
      group: "Parties",
      options: ["Represented", "Representing themselves", "Not represented and did not attend"],
    }),
    field("Witnesses", "Number of witnesses", "number", { group: "Parties", required: false }),
    field("InterpreterNeeded", "Interpreter needed", "yes_no", { group: "Parties", required: false }),
    field("Interpreter", "Interpreter language", "text", { group: "Parties", required: false }),
    field("Respondent", "Respondent", "dropdown", {
      group: "Parties",
      options: ["Secretary of State for the Home Department", "Entry Clearance Officer", "Immigration Officer"],
    }),
    field("DecisionDate", "Date of the respondent’s decision", "date", { group: "Decision" }),
    field("LegalIssues", "Legal issues", "multi_select", { group: "Decision", content_list: "legal-frameworks", part: "title", print_as: "comma" }),
    field("Anonymity", "Anonymity order", "dropdown", { group: "Decision", content_list: "anonymity" }),
    field("Preliminary", "Preliminary matters", "long_text", { group: "Decision", required: false }),
    field("Outcome", "Outcome", "dropdown", { group: "Decision", options: ["Allowed", "Dismissed"] }),
    field("Tribunal", "Tribunal name", "written", { rules: [{ field: "", answer: "", text: "{{Jurisdiction}}" }] }),
    field("HearingText", "The hearing paragraph", "from_list", { question: "HearingType", part: "text" }),
    field("FrameworkText", "Legal framework paragraphs", "from_list", {
      question: "LegalIssues",
      part: "content",
      heading: "title",
      empty_text: "I have applied the relevant law.",
    }),
    field("AnonymityText", "Anonymity paragraph", "from_list", { question: "Anonymity", part: "order" }),
    field("Appellant2", "Appellant’s name (notice of decision)", "same_as", { same_as: "Appellant" }),
    field("NoticeText", "Notice of decision", "written", {
      rules: [
        { field: "Outcome", answer: "Allowed", text: "The appeal of {{Appellant}} is allowed." },
        { field: "Outcome", answer: "Dismissed", text: "The appeal of {{Appellant}} is dismissed." },
        { field: "Anonymity", answer: "made", text: "The anonymity order continues." },
      ],
    }),
    field("Background", "Background", "dictated"),
    field("Evidence", "The evidence", "dictated"),
    field("Findings", "Findings and reasons", "dictated"),
  ];
}
const PLACES = { CaseNumber: 2, Centre: 2, JudgeName: 2, Respondent: 2 };

const boxKind = (f) => (f.type === "date" ? "date" : LIST_TYPES.includes(f.type) || f.type === "yes_no" ? "dropdown" : "text");
/** The Word file's boxes for a set of fields (a fixture's file is not read, so its boxes are made from them). */
const boxesOf = (fields, places = {}) =>
  fields.map((f) => ({
    key: f.tag,
    label: f.label,
    kind: boxKind(f),
    options: f.type === "dropdown" && !f.content_list ? [...f.options] : [],
    count: places[f.tag] ?? 1,
  }));

const hash = (text) => createHash("sha256").update(text).digest("hex");
const clone = (value) => structuredClone(value);

/** An author of the seeded history: a fixture, not one of the personas. */
const SEED_SAVER = { id: "00000000-0000-4000-8000-0000000000a1", email: "r.lindqvist@localhost.test", name: "R. Lindqvist" };

// ---- history -------------------------------------------------------------------------------
/** A version's settings one by one, as the API's history names them (setting_history._flat). */
function flat(snapshot) {
  const out = {};
  for (const key of ["name", "service", "stage", "signed_off_by"]) out[key] = snapshot[key] ?? null;
  out.file = `${snapshot.file_name} (${String(snapshot.sha256).slice(0, 8)})`;
  const fields = snapshot.fields ?? [];
  out.field_order = fields.map((f) => f.tag);
  for (const f of fields) {
    for (const [what, value] of Object.entries(f)) if (what !== "tag") out[`fields.${f.tag}.${what}`] = value;
  }
  return out;
}
function changesOf(before, after) {
  const old = flat(before ?? {});
  const now = flat(after);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  return [...Object.keys(now), ...Object.keys(old).filter((k) => !(k in now))]
    .filter((key) => !same(old[key], now[key]))
    .map((key) => ({ setting: key, before: old[key] ?? null, after: now[key] ?? null }));
}

// ---- problems (what the screens need, in the API's words) ----------------------------
function problemItems(template, lists) {
  const { boxes, fields } = template;
  const items = [];
  const add = (tag, setting, message, extra = {}) => items.push({ tag, setting, message, ...extra });
  const byTag = new Map();
  for (const f of fields) {
    if (byTag.has(f.tag)) add(f.tag, "field", `“${f.label}” is linked to the box ${f.tag} more than once.`);
    byTag.set(f.tag, f);
  }
  const keys = new Set(boxes.map((b) => b.key));
  for (const box of boxes) {
    if (!byTag.has(box.key)) add(box.key, "field", `The box “${box.label}” (${box.key}) has no field linked to it.`);
  }
  for (const f of fields) {
    if (!keys.has(f.tag)) add(f.tag, "field", `“${f.label}” (${f.tag}) is not a box in the template: fields cannot be added.`);
    if (LIST_TYPES.includes(f.type) && !f.content_list && f.options.length === 0) {
      add(f.tag, "options", `“${f.label}” needs at least one option, or a content list to choose from.`);
    }
    if (LIST_TYPES.includes(f.type) && new Set(f.options).size !== f.options.length) {
      add(f.tag, "options", `“${f.label}” has the same option twice.`);
    }
    if (f.type === "from_list") {
      const question = byTag.get(f.question ?? "");
      if (!question || !LIST_TYPES.includes(question.type) || !question.content_list) {
        add(f.tag, "question", `Choose the question whose answers “${f.label}” prints: one that chooses from a list.`);
      }
    }
    if (f.type === "written") {
      if (!f.rules?.length) add(f.tag, "rule", `Write the text BenchNotes prints in “${f.label}”.`, { index: 1 });
      (f.rules ?? []).forEach((rule, i) => {
        const name = `Paragraph ${i + 1} of “${f.label}”`;
        const question = byTag.get(rule.field);
        if (rule.field && (!question || !ANSWER_TYPES.includes(question.type))) {
          add(f.tag, "rule", `${name} depends on a question that is not a choose or yes/no question.`, { index: i + 1 });
        }
        if (!rule.text) add(f.tag, "rule", `${name} has no text to print.`, { index: i + 1 });
      });
    }
    if (f.type === "same_as") {
      const source = byTag.get(f.same_as ?? "");
      if (!f.same_as) add(f.tag, "same_as", `Choose the box whose content “${f.label}” prints.`);
      else if (f.same_as === f.tag) add(f.tag, "same_as", `“${f.label}” cannot print the same as itself: choose another box.`);
      else if (!source) add(f.tag, "same_as", `“${f.label}” prints the same as ${f.same_as}, which is not a box of this template: choose another.`);
      else if (source.type === "same_as") {
        add(f.tag, "same_as", `“${f.label}” prints the same as “${source.label}”, which is itself a copy: choose the box “${source.label}” prints the same as.`);
      }
    }
  }
  const dictated = fields.filter((f) => f.type === "dictated");
  if (dictated.length === 0) add(null, "dictated", "Link at least one box to the dictated text.");
  const names = dictated.map((f) => f.label.trim().toLowerCase());
  const repeated = [...new Set(dictated.filter((f, i) => names.indexOf(names[i]) !== i || names.lastIndexOf(names[i]) !== i).map((f) => f.label))];
  if (repeated.length) {
    add(
      null,
      "dictated",
      `Each box for the dictated text is a section judges choose by its name, so each needs its own: ${repeated.map((d) => `“${d}”`).join(", ")}.`
    );
  }
  const fieldProblems = items.length;
  // What a save also checks against the jurisdiction's lists (list_problems).
  const known = new Map(lists.map((l) => [l.id, l]));
  for (const f of fields) {
    if (!LIST_TYPES.includes(f.type) || !f.content_list) continue;
    const list = known.get(f.content_list);
    if (!list) {
      add(f.tag, "list", `“${f.label}” chooses from a list this jurisdiction does not have: choose one of its lists.`);
    } else if (template.stage !== "draft" && f.required && !list.items.some((i) => !i.retired)) {
      add(
        f.tag,
        "list",
        `“${f.label}” must be answered, but the list “${list.name}” has nothing to choose from yet. Ask the Legal Text Manager to add to it in Document Content, or make the question optional.`
      );
    }
  }
  return { items, fieldProblems };
}

// ---- a proposed field for a box with no field (propose_field, much simplified) ------
const DICTATED_NAMES = /^(background|evidence|findings|reasons|directions|judgment|decision|conclusion|analysis|summary)$/i;
function proposeField(box, lists) {
  const alnum = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
  const key = alnum(box.key);
  const base = { tag: box.key, label: box.label.slice(0, 200) };
  if (box.kind === "text" && /^(judgename|judge)$/.test(key)) return field(base.tag, base.label, "text", { prefill: "judge_name" });
  if (box.kind === "text" && DICTATED_NAMES.test(box.key)) return field(base.tag, base.label, "dictated");
  if (box.kind === "text" || box.kind === "dropdown") {
    const found = lists.find((l) => alnum(l.id) === key || alnum(l.name) === key);
    if (found) return field(base.tag, base.label, found.id === "legal-frameworks" ? "multi_select" : "dropdown", { content_list: found.id });
  }
  if (box.kind === "dropdown") return field(base.tag, base.label, "dropdown", { options: [...box.options] });
  if (box.kind === "date") return field(base.tag, base.label, "date");
  return field(base.tag, base.label, "text");
}

/** A field as stored: the settings added since the first release only when set (stored()). */
const OPTIONAL_TEXT = ["empty_text", "prefill", "content_list", "question", "part", "print_as", "heading", "text_before", "same_as", "group"];
function storedField(f) {
  const options = Array.isArray(f.options) ? f.options.map((o) => String(o).trim()) : [];
  const out = { tag: f.tag, label: f.label, type: f.type, required: Boolean(f.required), options, source: null };
  for (const key of OPTIONAL_TEXT) {
    // A group is for the questions (and a Same as box repeating one), as normalise_fields keeps it.
    if (key === "group" && NOT_ASKED.includes(f.type) && f.type !== "same_as") continue;
    if (typeof f[key] === "string" && f[key].trim()) out[key] = f[key].trim();
  }
  if (Array.isArray(f.rules)) {
    out.rules = f.rules.map((r) => ({ field: String(r?.field ?? ""), answer: String(r?.answer ?? ""), text: String(r?.text ?? "") }));
  }
  if (f.hide_label) out.hide_label = true;
  if (f.every_question) out.every_question = true;
  return out;
}

// ---- the form a judge sees, and the sample document -----------------------------------
const SAMPLE_DICTATION = (label) => `This is where the judge's dictation for “${label}” goes.`;

function valueText(value) {
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return value === undefined || value === null ? "" : String(value);
}

// ---- the mock ----------------------------------------------------------------------------
/**
 * @param {{ send: Function, refuse: Function, flagOn: (name: string) => boolean, jurisdictionName: (code: string) => string }} deps
 */
export function createTemplatesMock({ send, refuse, flagOn, jurisdictionName }) {
  /** code -> templates. */
  const store = new Map();
  const redesign = () => flagOn("templates_redesign");
  const versioning = () => flagOn("templates_redesign") && flagOn("template_versioning");
  const listsOf = (code) => CONTENT_LISTS[code] ?? [];
  const templatesOf = (code) => {
    if (!store.has(code)) store.set(code, []);
    return store.get(code);
  };

  const snapshotOf = (t) =>
    clone({
      name: t.name,
      service: t.service ?? null,
      // A version in progress carries its own stage (draft or test) and the live version it started from (units 9, 10).
      stage: t.live_version !== null && t.live_version !== undefined && t.revision_stage ? t.revision_stage : t.stage,
      ...(t.live_version !== null && t.live_version !== undefined ? { live_version: t.live_version } : {}),
      signed_off_by: t.sign_off?.service_lead ?? null,
      file_name: t.file_name,
      sha256: t.sha256,
      boxes: t.boxes,
      fields: t.fields,
    });
  /** Writes a numbered version when something a version keeps changed (setting_history.record). */
  function record(t, user, restoredFrom = null) {
    const snapshot = snapshotOf(t);
    const last = t.history.at(-1);
    t.rev += 1;
    t.updated_at = new Date().toISOString();
    if (last && JSON.stringify(last.snapshot) === JSON.stringify(snapshot)) return;
    t.history.push({
      number: (last?.number ?? 0) + 1,
      saved_at: t.updated_at,
      saved_by: user ? { id: user.id, email: user.email, name: user.name } : null,
      restored_from: restoredFrom,
      snapshot,
    });
  }
  const latest = (t) => t.history.at(-1)?.number ?? 1;

  function recordOf(code, t) {
    const lists = listsOf(code);
    const { items, fieldProblems } = problemItems(t, lists);
    const linked = new Set(t.fields.map((f) => f.tag));
    const proposals = {};
    for (const box of t.boxes) if (!linked.has(box.key)) proposals[box.key] = storedField(proposeField(box, lists));
    return {
      id: t.id,
      name: t.name,
      service: t.service ?? null,
      file_name: t.file_name,
      stage: t.stage,
      sign_off: t.sign_off ? { ...t.sign_off } : null,
      enabled: t.stage === "live",
      boxes: clone(t.boxes),
      fields: clone(t.fields),
      problems: items.slice(0, fieldProblems).map((i) => i.message),
      problem_items: items,
      proposals,
      updated_at: t.updated_at,
      version: `v${t.rev}`,
      shared_as_base: t.shared_as_base,
      started_from: t.started_from ? { ...t.started_from } : null,
      live_version: t.live_version,
      revision_stage: t.revision_stage,
      version_number: latest(t),
      live_stage: t.stage,
    };
  }

  function make(code, parts) {
    const t = {
      id: parts.id ?? randomUUID(),
      name: parts.name,
      service: parts.service ?? null,
      file_name: parts.file_name,
      sha256: parts.sha256 ?? hash(parts.file_name),
      stage: parts.stage ?? "draft",
      sign_off: parts.sign_off ?? null,
      boxes: parts.boxes,
      fields: parts.fields.map(storedField),
      shared_as_base: parts.shared_as_base ?? false,
      started_from: parts.started_from ?? null,
      updated_at: parts.updated_at ?? new Date().toISOString(),
      rev: 1,
      history: [],
      live_version: null,
      revision_stage: null,
    };
    templatesOf(code).push(t);
    return t;
  }

  function seed() {
    // Decision and reasons: Live, version 4, four versions in its history.
    const fields = decisionAndReasonsFields();
    const boxes = boxesOf(fields, PLACES);
    const dr = make("IAC", {
      id: "iac-dr",
      name: "Decision and reasons",
      service: "Protection appeals",
      file_name: "iac-decision-and-reasons-v4.docx",
      stage: "live",
      sign_off: { service_lead: "A. Whitmore (service lead)", signed_off_at: "2026-12-02T10:12:00.000Z" },
      boxes,
      fields,
      shared_as_base: true,
      updated_at: "2026-12-02T10:12:00.000Z",
    });
    const v4 = snapshotOf(dr);
    const v3 = clone(v4);
    Object.assign(v3, { stage: "test", signed_off_by: null });
    const v2 = clone(v3);
    v2.fields = v2.fields.filter((f) => f.tag !== "Interpreter");
    const v1 = clone(v2);
    v1.file_name = "iac-decision-and-reasons-v3.docx";
    v1.sha256 = hash(v1.file_name);
    v1.boxes = v1.boxes.filter((b) => b.key !== "Interpreter" && b.key !== "Preliminary");
    v1.fields = v1.fields.filter((f) => f.tag !== "Preliminary");
    v2.file_name = "iac-decision-and-reasons-v4.docx";
    v2.sha256 = hash(v2.file_name);
    const at = ["2026-11-20T13:30:00.000Z", "2026-11-25T09:05:00.000Z", "2026-11-29T15:47:00.000Z", "2026-12-02T10:12:00.000Z"];
    dr.history = [v1, v2, v3, v4].map((snapshot, i) => ({
      number: i + 1,
      saved_at: at[i],
      saved_by: SEED_SAVER,
      restored_from: null,
      snapshot,
    }));

    // Case management directions: a Draft with two problems, one of them a box with no field.
    const cmdFields = [
      field("CaseNumber", "Appeal number", "text", { group: "Case" }),
      field("JudgeName", "Judge", "text", { prefill: "judge_name", group: "Case" }),
      field("Centre", "Hearing centre", "dropdown", { group: "Case" }),
      field("Directions", "Directions", "dictated"),
    ];
    const cmd = make("IAC", {
      id: "iac-cmd",
      name: "Case management directions",
      file_name: "iac-directions-v1.docx",
      boxes: [...boxesOf(cmdFields), { key: "DirectionsDue", label: "DirectionsDue", kind: "date", options: [], count: 1 }],
      fields: cmdFields,
      updated_at: "2026-11-20T11:00:00.000Z",
    });
    cmd.history = [{ number: 1, saved_at: cmd.updated_at, saved_by: SEED_SAVER, restored_from: null, snapshot: snapshotOf(cmd) }];

    // A template another jurisdiction (ET) shares as a base.
    const etFields = [
      field("CaseNumber", "Case number", "text"),
      field("HearingDate", "Hearing date", "date"),
      field("HearingType", "Hearing type", "dropdown", { options: ["CVP", "Face to Face", "No hearing, on the papers"] }),
      field("JudgeName", "Judge name", "text", { prefill: "judge_name" }),
      field("Tribunal", "Tribunal name", "written", { rules: [{ field: "", answer: "", text: "{{Jurisdiction}}" }] }),
      field("Judgment", "Judgment", "dictated"),
      field("Reasons", "Reasons", "dictated"),
    ];
    const et = make("ET", {
      id: "et-1mj",
      name: "One-member judgment",
      service: "England and Wales",
      file_name: "1-member-judgment-v1.docx",
      stage: "live",
      sign_off: { service_lead: "R. Okafor (service lead)", signed_off_at: "2026-11-18T09:00:00.000Z" },
      boxes: boxesOf(etFields),
      fields: etFields,
      shared_as_base: true,
      updated_at: "2026-11-18T09:00:00.000Z",
    });
    et.history = [{ number: 1, saved_at: et.updated_at, saved_by: SEED_SAVER, restored_from: null, snapshot: snapshotOf(et) }];
  }
  seed();

  // ---- reading what a caller sent ---------------------------------------------------------
  async function readRaw(req, max) {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > max) tooLarge = true;
      else chunks.push(chunk);
    }
    return { data: Buffer.concat(chunks), tooLarge };
  }
  const invalid = (res, message, loc = ["body"]) => send(res, 422, { detail: [{ type: "value_error", loc, msg: message }] });
  const contentTypeOf = (req) => (req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();

  /** The JSON body of a save, a preview or a restore: octet-stream or JSON. Null once answered. */
  async function readJson(req, res) {
    if (![UPLOAD_CONTENT_TYPE, "application/json"].includes(contentTypeOf(req))) {
      refuse415(res);
      return null;
    }
    const { data } = await readRaw(req, 16 * 1024 * 1024);
    try {
      const body = JSON.parse(data.toString("utf8"));
      if (body && typeof body === "object" && !Array.isArray(body)) return body;
    } catch {
      /* answered below */
    }
    invalid(res, "The body must be a JSON object.");
    return null;
  }
  const refuse415 = (res) => send(res, 415, { detail: `Send the template as ${UPLOAD_CONTENT_TYPE}.` });

  /** An uploaded file's name and bytes, or null once answered (_read_template_upload). */
  async function readUpload(req, res) {
    if ((req.headers["content-type"] ?? "").trim().toLowerCase() !== UPLOAD_CONTENT_TYPE) {
      await readRaw(req, 0);
      send(res, 415, { detail: `Send the file as ${UPLOAD_CONTENT_TYPE}.` });
      return null;
    }
    let fileName = "";
    try {
      fileName = decodeURIComponent(String(req.headers["x-upload-filename"] ?? "")).trim();
    } catch {
      /* not decodable: not a .docx name */
    }
    const { data, tooLarge } = await readRaw(req, MAX_TEMPLATE_BYTES);
    if (!fileName.toLowerCase().endsWith(".docx")) {
      send(res, 400, { detail: "Upload a Word document (.docx)." });
      return null;
    }
    if (tooLarge) {
      send(res, 413, { detail: `The file is larger than ${MAX_TEMPLATE_BYTES / (1024 * 1024)} MB.` });
      return null;
    }
    return { fileName, data };
  }
  const readFile = (res, data) => {
    try {
      return boxesOfFile(data);
    } catch (error) {
      if (!(error instanceof FileRefused)) throw error;
      send(res, 400, { detail: error.message });
      return null;
    }
  };
  const header = (req, name) => {
    const value = req.headers[name];
    if (typeof value !== "string") return undefined;
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  };
  const defaultName = (fileName) => fileName.replace(/^.*[\\/]/, "").replace(/\.docx$/i, "").trim().slice(0, MAX_NAME_LENGTH) || "Template";
  const uniqueName = (code, name) => {
    const taken = new Set(templatesOf(code).map((t) => t.name));
    let unique = name;
    for (let n = 2; taken.has(unique); n++) unique = `${name.slice(0, MAX_NAME_LENGTH - ` (${n})`.length)} (${n})`;
    return unique;
  };
  const duplicate = (res, name) => send(res, 400, { detail: `There is already a template called “${name}” in this jurisdiction.` });

  // ---- refusals ---------------------------------------------------------------------------
  const notFound = (res, code) => send(res, 404, { detail: `No such template in ${code}` });
  const stale = (res) => refuse(res, 409, "edit_conflict", CONFLICT);
  const notReady = (res, code, t, action = "saved") => {
    const lists = listsOf(code);
    const { items } = problemItems(t, lists);
    const messages = items.map((i) => i.message);
    const linked = new Set(t.fields.map((f) => f.tag));
    const proposals = {};
    for (const box of t.boxes) if (!linked.has(box.key)) proposals[box.key] = storedField(proposeField(box, lists));
    send(res, 400, {
      detail: {
        code: "template_not_ready",
        message: `The template cannot be ${action} yet. ${messages.join(" ")}`,
        problems: messages,
        problem_items: items,
        proposals,
      },
    });
  };
  const signOffRequired = (res) => refuse(res, 400, "sign_off_required", SIGN_OFF_REQUIRED);

  /** The saved copy's problems, for a working copy that is not saved yet (a save checks the fields it is sent). */
  const withFields = (t, fields, stage) => ({ ...t, fields, stage });

  /** The sign-off sent with a save: null when none; false when it is not valid (answered). */
  function signOffOf(res, body) {
    if (body.sign_off === undefined || body.sign_off === null) return null;
    const lead = typeof body.sign_off.service_lead === "string" ? body.sign_off.service_lead.trim() : "";
    if (!lead || lead.length > 200) {
      invalid(res, "The service lead's name must be 1 to 200 characters.", ["body", "sign_off", "service_lead"]);
      return false;
    }
    if (body.sign_off.confirmed !== true) {
      invalid(res, "Input should be True", ["body", "sign_off", "confirmed"]);
      return false;
    }
    return { service_lead: lead.replace(/\s+/g, " ").slice(0, 200), signed_off_at: new Date().toISOString() };
  }

  // ---- the routes ---------------------------------------------------------------------------
  async function save(ctx, code, t) {
    const { req, res, user } = ctx;
    const body = await readJson(req, res);
    if (!body) return;
    if (typeof body.version !== "string") return invalid(res, "Field required", ["body", "version"]);
    if (typeof body.name !== "string" || typeof body.fields === "undefined") {
      return invalid(res, "Field required", ["body", typeof body.name === "string" ? "fields" : "name"]);
    }
    if (!Array.isArray(body.fields) || body.fields.length > 500) return invalid(res, "fields must be a list of at most 500 fields", ["body", "fields"]);
    const bad = body.fields.findIndex(
      (f) => !f || typeof f.tag !== "string" || !f.tag.trim() || typeof f.label !== "string" || !f.label.trim() || !FIELD_TYPES.includes(f.type ?? "text")
    );
    if (bad >= 0) return invalid(res, "Each field needs a tag, a label and one of the 11 types", ["body", "fields", bad]);
    const stage = body.stage ?? (body.enabled ? "live" : "draft");
    if (!STAGES.includes(stage)) return send(res, 400, { detail: `The stage must be one of ${STAGES.join(", ")}` });
    if (body.revision_stage !== undefined && body.revision_stage !== null && !STAGES.includes(body.revision_stage)) {
      return invalid(res, "revision_stage must be draft, test or live", ["body", "revision_stage"]);
    }
    const signOff = signOffOf(res, body);
    if (signOff === false) return;
    if (body.version !== `v${t.rev}`) return stale(res);

    const name = body.name.trim();
    if (!name || name.length > MAX_NAME_LENGTH) return send(res, 400, { detail: `The template's name must be 1 to ${MAX_NAME_LENGTH} characters.` });
    if (templatesOf(code).some((o) => o !== t && o.name === name)) return duplicate(res, name);
    const service = typeof body.service === "string" ? body.service.trim().slice(0, MAX_NAME_LENGTH) || null : null;
    const fields = body.fields.map((f) => storedField({ type: "text", required: true, options: [], ...f, tag: f.tag.trim(), label: f.label.trim() }));
    const contentChanged =
      name !== t.name || service !== t.service || JSON.stringify(fields) !== JSON.stringify(t.fields);
    const problems = problemItems(withFields(t, fields, stage), listsOf(code)).items;

    const inProgress = versioning() && t.live_version !== null;
    const startsRevision = versioning() && !inProgress && t.stage === "live" && stage === "live" && contentChanged;
    if (inProgress) {
      // Unit 10, rules 2 to 4: the version in progress moves by `revision_stage`; the template's own stage cannot.
      if (stage !== t.stage) {
        return refuse(res, 400, "version_in_progress", `Discard version ${latest(t)} or publish it first.`);
      }
      const target = body.revision_stage ?? t.revision_stage;
      if (target !== "draft" && problems.length > 0) return notReady(res, code, withFields(t, fields, "live"));
      if (target === "live" && !signOff) return signOffRequired(res);
      Object.assign(t, { name, service, fields });
      if (target === "live") {
        t.sign_off = signOff;
        t.live_version = null;
        t.revision_stage = null;
      } else {
        t.revision_stage = target;
      }
    } else if (startsRevision) {
      // Unit 10, rule 1: judges keep what they have; the save is version N+1, in Draft.
      t.live_version = latest(t);
      t.revision_stage = "draft";
      Object.assign(t, { name, service, fields });
    } else {
      if (problems.length > 0 && (stage !== "draft" || !redesign())) return notReady(res, code, withFields(t, fields, stage));
      if (stage === "live" && t.stage !== "live" && !signOff) return signOffRequired(res);
      Object.assign(t, { name, service, fields });
      if (stage === "live" && t.stage !== "live") t.sign_off = signOff;
      else if (stage !== "live") t.sign_off = null;
      t.stage = stage;
    }
    if (typeof body.shared_as_base === "boolean") t.shared_as_base = body.shared_as_base;
    record(t, user);
    return send(res, 200, recordOf(code, t));
  }

  async function upload(ctx, code) {
    {
      const { req, res, url, user } = ctx;
      const file = await readUpload(req, res);
      if (!file) return;
      const boxes = readFile(res, file.data);
      if (!boxes) return;
      const replaceId = url.searchParams.get("replace");
      if (replaceId) {
        const t = templatesOf(code).find((x) => x.id === replaceId);
        if (!t) return notFound(res, code);
        if ((url.searchParams.get("version") ?? "") !== `v${t.rev}`) return stale(res);
        const kept = t.fields.filter((f) => boxes.some((b) => b.key === f.tag));
        Object.assign(t, { file_name: file.fileName.slice(0, 255), sha256: hash(file.data.toString("latin1")), boxes, fields: kept, started_from: null });
        const incomplete = problemItems(t, listsOf(code)).fieldProblems > 0;
        if (versioning() && t.stage === "live" && t.live_version === null) {
          // Unit 10, rule 1: a new file on a Live template is a version in progress; its stage is left alone.
          t.live_version = latest(t);
          t.revision_stage = "draft";
        } else if (incomplete && !(versioning() && t.live_version !== null)) {
          // Back to Draft, as a new file that leaves a box unlinked does today (DIAAT-347).
          t.stage = "draft";
          t.sign_off = null;
          t.shared_as_base = false;
        }
        record(t, user);
        return send(res, 200, recordOf(code, t));
      }
      const wanted = header(req, "x-template-name");
      const service = header(req, "x-template-service");
      let name;
      if (wanted === undefined) {
        name = uniqueName(code, defaultName(file.fileName));
      } else {
        name = wanted.trim();
        if (!name || name.length > MAX_NAME_LENGTH) return send(res, 400, { detail: `The template's name must be 1 to ${MAX_NAME_LENGTH} characters.` });
        if (templatesOf(code).some((x) => x.name === name)) return duplicate(res, name);
      }
      const lists = listsOf(code);
      const t = make(code, {
        name,
        service: service?.trim().slice(0, MAX_NAME_LENGTH) || null,
        file_name: file.fileName.slice(0, 255),
        sha256: hash(file.data.toString("latin1")),
        boxes,
        fields: boxes.map((b) => proposeField(b, lists)),
      });
      record(t, user);
      send(res, 201, recordOf(code, t));
    }
  }

  async function inspect(ctx, code) {
    const { req, res } = ctx;
    const file = await readUpload(req, res);
    if (!file) return;
    const boxes = readFile(res, file.data);
    if (!boxes) return;
    const lists = listsOf(code);
    const counts = { text: 0, dropdown: 0, date: 0 };
    const proposals = {};
    for (const b of boxes) {
      counts[b.kind] += 1;
      proposals[b.key] = storedField(proposeField(b, lists));
    }
    send(res, 200, {
      file_name: file.fileName,
      size: file.data.length,
      name_suggestion: uniqueName(code, defaultName(file.fileName)),
      boxes: boxes.map(({ key, label, kind, count }) => ({ key, label, kind, count })),
      counts,
      proposals,
    });
  }

  function formOf(code, t) {
    const lists = listsOf(code);
    const byTag = new Map(t.fields.map((f) => [f.tag, f]));
    const optionsOf = (f) => {
      if (f.content_list) {
        const list = lists.find((l) => l.id === f.content_list);
        return (list?.items ?? []).filter((i) => !i.retired).map((i) => ({ value: i.id, label: i.title }));
      }
      return f.options.map((o) => ({ value: o, label: o }));
    };
    const asked = (f) => !NOT_ASKED.includes(f.type);
    const fields = [];
    for (const f of t.fields) {
      if (asked(f)) {
        fields.push({
          tag: f.tag,
          label: f.label,
          type: f.type,
          required: f.required,
          options: optionsOf(f),
          ...(f.prefill ? { prefill: f.prefill } : {}),
          ...(f.hide_label ? { hide_label: true } : {}),
          ...(f.group ? { group: f.group } : {}),
        });
      } else if (f.type === "same_as" && byTag.get(f.same_as ?? "") && asked(byTag.get(f.same_as))) {
        const source = byTag.get(f.same_as);
        fields.push({
          tag: f.tag,
          label: f.label,
          type: source.type,
          required: false,
          options: optionsOf(source),
          same_as: source.tag,
          ...(f.group ? { group: f.group } : {}),
        });
      }
    }
    return {
      id: t.id,
      name: t.name,
      service: t.service ?? null,
      fields,
      sections: t.fields.filter((f) => f.type === "dictated").map((f) => ({ tag: f.tag, label: f.label })),
      revision: `r${t.rev}`,
    };
  }

  /** The document as lines (a heading, a paragraph for each answered box): both the .docx and the blocks. */
  function documentOf(code, t, values) {
    const byTag = new Map(t.fields.map((f) => [f.tag, f]));
    const own = (tag) => (Object.hasOwn(values, tag) ? values[tag] : undefined);
    const lists = listsOf(code);
    // What is printed: a content list's item title, not its id (rules still match on the id).
    const shown = (f, value) => {
      const list = f?.content_list ? lists.find((l) => l.id === f.content_list) : undefined;
      if (!list) return valueText(value);
      const title = (id) => list.items.find((i) => i.id === id)?.title ?? id;
      return valueText(Array.isArray(value) ? value.map(title) : typeof value === "string" ? title(value) : value);
    };
    const jurisdiction = jurisdictionName(code);
    const filled = (text) =>
      text.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, name) => (name.toLowerCase() === "jurisdiction" ? jurisdiction : shown(byTag.get(name), own(name))));
    const lines = [{ kind: "heading", level: 1, text: t.name, bold: true }];
    const dictated = [];
    for (const f of t.fields) {
      if (f.type === "dictated") {
        dictated.push(f.tag);
        lines.push({ kind: "paragraph", text: SAMPLE_DICTATION(f.label), dictated: true, tag: f.tag });
      } else if (f.type === "written") {
        const rule = (f.rules ?? []).find((r) => !r.field || valueText(own(r.field)) === r.answer || (Array.isArray(own(r.field)) && own(r.field).includes(r.answer)));
        if (rule?.text) lines.push({ kind: "paragraph", text: filled(rule.text) });
      } else if (f.type === "from_list") {
        // Not filled by the mock: what it would print is the list's wording.
        lines.push({ kind: "paragraph", text: `${f.label}: (the wording of the items chosen in ${byTag.get(f.question ?? "")?.label ?? "its question"})` });
      } else {
        const source = f.type === "same_as" ? byTag.get(f.same_as ?? "") : f;
        const text = source ? shown(source, own(source.tag)) : "";
        if (text) lines.push({ kind: "paragraph", text: `${f.label}: ${text}` });
      }
    }
    return { lines, dictated };
  }

  /** The values of a preview body, the template checked as `.../preview` checks it. */
  async function previewSource(ctx, code, t) {
    const body = await readJson(ctx.req, ctx.res);
    if (!body) return null;
    if (typeof body.version !== "string") return void invalid(ctx.res, "Field required", ["body", "version"]);
    if (body.values !== undefined && (typeof body.values !== "object" || body.values === null || Array.isArray(body.values))) {
      return void invalid(ctx.res, "values must be an object", ["body", "values"]);
    }
    if (body.version !== `v${t.rev}`) return void stale(ctx.res);
    if (problemItems(t, listsOf(code)).fieldProblems > 0) return void notReady(ctx.res, code, t, "previewed");
    return body.values ?? {};
  }

  function history(code, t) {
    const now = JSON.stringify(restorable(snapshotOf(t)));
    return {
      versions: [...t.history]
        .map((v, i, all) => ({
          number: v.number,
          saved_at: v.saved_at,
          saved_by: v.saved_by,
          restored_from: v.restored_from,
          first: i === 0,
          content_as_now: JSON.stringify(restorable(v.snapshot)) === now,
          changes: i === 0 ? [] : changesOf(all[i - 1].snapshot, v.snapshot),
        }))
        .reverse(),
    };
  }
  /** What going back puts back (setting_history.RESTORED). */
  const restorable = ({ name, service, file_name, sha256, boxes, fields }) => ({ name, service, file_name, sha256, boxes, fields });

  /** Puts a version's content on the working copy (restore, and discard). */
  const putBack = (t, snapshot) => {
    const s = clone(snapshot);
    Object.assign(t, { name: s.name, service: s.service, file_name: s.file_name, sha256: s.sha256, boxes: s.boxes, fields: s.fields });
  };

  async function restore(ctx, code, t, number) {
    const { req, res, user } = ctx;
    const body = await readJson(req, res);
    if (!body) return;
    if (typeof body.version !== "string") return invalid(res, "Field required", ["body", "version"]);
    if (body.version !== `v${t.rev}`) return stale(res);
    const earlier = t.history.find((v) => v.number === number);
    if (!earlier) return send(res, 404, { detail: `The template has no version ${number}` });
    const candidate = { ...t, ...clone(restorable(earlier.snapshot)) };
    const inProgress = versioning() && t.live_version !== null;
    // Past draft it needs every box linked; a Draft may go back to a version with problems.
    // Under versioning, Go back on a Live template starts (or replaces) a Draft version, which may carry problems like a save.
    const startsDraft = versioning() && t.stage === "live";
    if (!startsDraft && problemItems(candidate, listsOf(code)).items.length > 0 && t.stage !== "draft") return notReady(res, code, candidate);
    if (versioning() && !inProgress && t.stage === "live") {
      // Unit 32, rule 2 (D32): Go back on a Live template starts a Draft version.
      t.live_version = latest(t);
      t.revision_stage = "draft";
    }
    putBack(t, earlier.snapshot);
    record(t, user, number);
    send(res, 200, recordOf(code, t));
  }

  async function discard(ctx, code, t) {
    const { req, res, user } = ctx;
    const body = await readJson(req, res);
    if (!body) return;
    if (typeof body.version !== "string") return invalid(res, "Field required", ["body", "version"]);
    if (body.version !== `v${t.rev}`) return stale(res);
    const live = t.history.find((v) => v.number === t.live_version);
    if (!versioning() || t.live_version === null || !live) {
      return refuse(res, 409, "edit_conflict", "There is no version in progress to discard.");
    }
    putBack(t, live.snapshot);
    t.live_version = null;
    t.revision_stage = null;
    record(t, user, live.number);
    send(res, 200, recordOf(code, t));
  }

  function remove(res, code, t) {
    // A version in progress exists only on a Live template, so it is asked about first (unit 3).
    if (versioning() && t.live_version !== null) {
      return refuse(
        res,
        400,
        "template_not_draft",
        `“${t.name}” has a version in progress. Discard it, then move the template to Draft, then delete it.`
      );
    }
    if (redesign() && t.stage !== "draft") {
      return refuse(res, 400, "template_not_draft", `“${t.name}” can only be deleted while it is a draft. Move it to Draft first.`);
    }
    const list = templatesOf(code);
    list.splice(list.indexOf(t), 1);
    res.writeHead(204, { "Cache-Control": "no-store" });
    res.end();
  }

  async function fromBase(ctx, code) {
    const { req, res, user } = ctx;
    const body = await readJson(req, res);
    if (!body) return;
    if (typeof body.template_id !== "string") return invalid(res, "Field required", ["body", "template_id"]);
    const shared = sharedTemplates().find(({ template }) => template.id === body.template_id);
    if (!shared) return send(res, 404, { detail: "That template is no longer shared as a base." });
    const { template: base, code: home } = shared;
    const t = make(code, {
      name: uniqueName(code, base.name),
      service: base.service,
      file_name: base.file_name,
      sha256: base.sha256,
      boxes: clone(base.boxes),
      fields: clone(base.fields),
      started_from: {
        template_id: base.id,
        name: base.name,
        jurisdiction: home,
        jurisdiction_name: jurisdictionName(home),
        copied_at: new Date().toISOString(),
      },
    });
    record(t, user);
    send(res, 201, recordOf(code, t));
  }

  /** Shared as a base, complete ones only, in every jurisdiction (the live list includes the caller's own). */
  function sharedTemplates() {
    return [...store.entries()]
      .flatMap(([code, list]) => list.map((template) => ({ code, template })))
      .filter(({ code, template }) => template.shared_as_base && problemItems(template, listsOf(code)).fieldProblems === 0)
      .sort((a, b) => a.template.name.localeCompare(b.template.name) || a.code.localeCompare(b.code));
  }

  /**
   * Answers a request for the templates area if it is one; returns whether it did.
   * `ctx`: { req, res, method, path, url, claims, user, permissions }.
   */
  async function handle(ctx) {
    const { res, method, path, claims, permissions } = ctx;
    const match = /^\/api\/admin\/jurisdictions\/([^/]+)\/(templates|content-lists|base-templates)(?:\/([^/]+))?(?:\/(.*))?$/.exec(path);
    if (!match) return false;
    const [, rawCode, area, id, rest] = match;
    const known = (() => {
      if (area === "content-lists" || area === "base-templates") return method === "GET" && !id;
      if (!id) return method === "GET" || method === "POST";
      if (!rest) return method === "PUT" || method === "DELETE" || (method === "POST" && (id === "inspect" || id === "from-base"));
      if (method === "GET") return rest === "form" || rest === "history";
      if (method !== "POST") return false;
      return ["preview", "preview-blocks", "revision/discard"].includes(rest) || /^history\/\d+\/restore$/.test(rest);
    })();
    if (!known) return false;
    if (!permissions.includes("templates.manage")) {
      refuse(res, 403, "permission_denied", "Needs templates.manage");
      return true;
    }
    let code;
    try {
      code = decodeURIComponent(rawCode);
    } catch {
      refuse(res, 400, "bad_request", "The jurisdiction code is not valid");
      return true;
    }
    if (code !== claims.ctx.jurisdiction?.code) {
      refuse(res, 403, "jurisdiction_not_in_scope", "That is not the jurisdiction you are working in");
      return true;
    }
    if (area === "content-lists") {
      send(res, 200, listsOf(code).map((l) => clone(l)));
      return true;
    }
    if (area === "base-templates") {
      send(
        res,
        200,
        sharedTemplates().map(({ code: home, template }) => ({
          id: template.id,
          name: template.name,
          service: template.service ?? null,
          jurisdiction: home,
          jurisdiction_name: jurisdictionName(home),
          field_count: template.fields.length,
        }))
      );
      return true;
    }
    if (!id) {
      if (method === "GET") {
        send(res, 200, [...templatesOf(code)].sort((a, b) => a.name.localeCompare(b.name)).map((t) => recordOf(code, t)));
      } else {
        await upload(ctx, code);
      }
      return true;
    }
    if (id === "inspect") {
      await inspect(ctx, code);
      return true;
    }
    if (id === "from-base") {
      await fromBase(ctx, code);
      return true;
    }
    const t = templatesOf(code).find((x) => x.id === id);
    if (!t) {
      if (method === "PUT" || method === "POST") await readRaw(ctx.req, 0);
      notFound(res, code);
      return true;
    }
    if (method === "DELETE") {
      remove(res, code, t);
      return true;
    }
    if (method === "PUT") {
      await save(ctx, code, t);
      return true;
    }
    if (rest === "form") {
      send(res, 200, formOf(code, t));
      return true;
    }
    if (rest === "history") {
      send(res, 200, history(code, t));
      return true;
    }
    if (rest === "revision/discard") {
      await discard(ctx, code, t);
      return true;
    }
    if (rest?.startsWith("history/")) {
      await restore(ctx, code, t, Number(rest.split("/")[1]));
      return true;
    }
    const values = await previewSource(ctx, code, t);
    if (values === null || values === undefined) return true;
    const { lines, dictated } = documentOf(code, t, values);
    if (rest === "preview-blocks") {
      send(res, 200, {
        // Where the judge's dictation goes the real API marks the block and names the section.
        blocks: lines.map(({ kind, level, text, dictated: sample, tag }) => ({ kind, ...(level ? { level } : {}), text, ...(sample ? { dictated: true, tag } : {}) })),
        dictated_tags: dictated,
      });
      return true;
    }
    const bytes = docxOf(lines);
    res.writeHead(200, {
      "Content-Type": DOCX_MEDIA_TYPE,
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(`Preview - ${t.name}.docx`)}`,
      "Content-Length": bytes.length,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(bytes);
    return true;
  }

  return { handle };
}
