/**
 * Turns the kit Table's dev-time "needs a name" console.error (AC-X9, AC-X10)
 * into a failing test, so an unnamed table cannot come back: every test file
 * installs this from tests/setup.ts and fails in afterEach when a table was
 * rendered without a caption, aria-label or aria-labelledby.
 */

/** The start of the message components/ui/table.tsx logs for an unnamed table. */
export const UNNAMED_TABLE_MESSAGE = "Table: add a <TableCaption>";

let reports: string[] = [];
let installed = false;

/** Returns the unnamed-table reports so far and forgets them. */
export function takeUnnamedTableReports(): string[] {
  const taken = reports;
  reports = [];
  return taken;
}

/** Wraps console.error once per test file; every other message passes through. */
export function installUnnamedTableGuard(): void {
  if (installed) return;
  installed = true;
  const original = console.error;
  console.error = (...args: unknown[]) => {
    if (
      typeof args[0] === "string" &&
      args[0].startsWith(UNNAMED_TABLE_MESSAGE)
    ) {
      reports.push(args[0]);
    }
    original.apply(console, args);
  };
}

/** Throws when a table without a name was rendered since the last call. */
export function assertNoUnnamedTables(): void {
  const found = takeUnnamedTableReports();
  if (found.length > 0) {
    throw new Error(
      `${found.length} table(s) rendered without a name. Give each a <TableCaption className="sr-only">, an aria-label or an aria-labelledby (AC-X9, AC-X10).`
    );
  }
}
