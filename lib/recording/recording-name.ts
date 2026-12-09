import { londonDate } from "./hearing-date";

// The API reads the same names (transcribe-api domain/recording_names.py):
// keep the two patterns the same.

const MAX_NAME_LENGTH = 1024;
// A recorder's name gives a year of this century; an earlier one is not a time it recorded at.
const EARLIEST_YEAR = 2000;
const STARTED_AND_FILE =
  /_(\d{4})-(\d{2})-(\d{2})-(\d{2})\.(\d{2})\.(\d{2})\.(\d{3})-UTC_(\d{1,3})(?: \(\d{1,3}\))?(?:\.[A-Za-z0-9]{1,5})?$/i;
// The case before the start time: a service code, then a location code where
// there is one, then the case number. Only printable ASCII without spaces is
// read so: a name a person typed, such as "Smith-v-Home Office", is not.
const SERVICE_THEN_CASE = /^[A-Za-z0-9]+-([!-~]+)$/;
const LOCATION_THEN_CASE = /^\d{3,4}-([^\n]+)$/;
const NUMBER_AND_YEAR = /^(\d+)-((?:19|20)\d{2})$/;

export function startedAtNamedIn(fileName: string): Date | null {
  if (fileName.length > MAX_NAME_LENGTH) return null;
  const match = STARTED_AND_FILE.exec(fileName.split(/[\\/]/).pop() ?? "");
  if (!match) return null;
  const [year, month, day, hour, minute, second, ms] = match
    .slice(1, 8)
    .map(Number);
  if (year < EARLIEST_YEAR) return null;
  const started = new Date(
    Date.UTC(year, month - 1, day, hour, minute, second, ms)
  );
  // Date.UTC rolls an impossible time over (30 February is 2 March): such a
  // name says nothing, as in the API.
  const exact =
    started.getUTCFullYear() === year &&
    started.getUTCMonth() === month - 1 &&
    started.getUTCDate() === day &&
    started.getUTCHours() === hour &&
    started.getUTCMinutes() === minute &&
    started.getUTCSeconds() === second;
  return exact ? started : null;
}

export function dateNamedIn(fileName: string): string | null {
  const started = startedAtNamedIn(fileName);
  return started ? londonDate(started) : null;
}

/**
 * The case number in a recorder's name, as a tribunal writes it: digits and a
 * year read `1234567/2024`; any other case number as the name has it. Null for
 * a name in any other shape, or one with no case before the time.
 */
export function caseNumberNamedIn(fileName: string): string | null {
  if (startedAtNamedIn(fileName) === null) return null;
  const base = fileName.split(/[\\/]/).pop() ?? "";
  const match = STARTED_AND_FILE.exec(base);
  if (!match) return null;
  const service = SERVICE_THEN_CASE.exec(
    base.slice(0, match.index).split("_").pop() ?? ""
  );
  if (!service) return null;
  let number = service[1];
  const located = NUMBER_AND_YEAR.test(number)
    ? null
    : LOCATION_THEN_CASE.exec(number);
  if (located) number = located[1];
  const digitsAndYear = NUMBER_AND_YEAR.exec(number);
  return digitsAndYear ? `${digitsAndYear[1]}/${digitsAndYear[2]}` : number;
}

/** The case reference made from a file's name before a judge could type one: the name without its extension, each `_` a `/`. */
export function automaticCaseReference(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, "").replace(/_/g, "/");
}

export function caseReferenceFromName(fileName: string): string {
  return caseNumberNamedIn(fileName) ?? automaticCaseReference(fileName);
}
