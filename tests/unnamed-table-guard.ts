/**
 * Turns an unnamed kit Table (AC-X9, AC-X10) into a failing test, so one cannot come back:
 * every test file installs this from tests/setup.ts and fails in afterEach when a table was
 * rendered without a caption, aria-label or aria-labelledby.
 *
 * It watches the document, not the Table's own dev-time console.error: many tests replace
 * console.error, which would hide the message.
 */

/** The kit's `<table>` is the child of its scrolling wrapper (components/ui/table.tsx). */
const KIT_TABLE = '[data-slot="table-wrap"] > table';

let unnamed = new Set<Element>();
let observer: MutationObserver | null = null;

function hasName(table: Element): boolean {
  return Boolean(
    table.querySelector(":scope > caption") ||
      table.getAttribute("aria-label")?.trim() ||
      table.getAttribute("aria-labelledby")?.trim()
  );
}

function read(records: MutationRecord[]): void {
  for (const { addedNodes } of records) {
    for (const node of addedNodes) {
      if (!(node instanceof Element)) continue;
      const tables = [...node.querySelectorAll(KIT_TABLE)];
      if (node.matches(KIT_TABLE)) tables.push(node);
      for (const table of tables) if (!hasName(table)) unnamed.add(table);
    }
  }
}

/** Forgets the unnamed tables seen so far, and says how many there were. */
export function takeUnnamedTables(): number {
  read(observer?.takeRecords() ?? []);
  const { size } = unnamed;
  unnamed = new Set();
  return size;
}

/** Starts watching, once per test file. A file run without a DOM has no tables to watch. */
export function installUnnamedTableGuard(): void {
  if (observer || typeof document === "undefined") return;
  observer = new MutationObserver(read);
  observer.observe(document, { childList: true, subtree: true });
}

/** Throws when a table without a name was rendered since the last call. */
export function assertNoUnnamedTables(): void {
  const found = takeUnnamedTables();
  if (found > 0) {
    throw new Error(
      `${found} table(s) rendered without a name. Give each a <TableCaption className="sr-only">, an aria-label or an aria-labelledby (AC-X9, AC-X10).`
    );
  }
}
