import { londonDate } from "./hearing-date";

// The API reads the same names (transcribe-api domain/recording_names.py):
// keep the two patterns the same.

const MAX_NAME_LENGTH = 1024;
// A recorder's name gives a year of this century; an earlier one is not a time it recorded at.
const EARLIEST_YEAR = 2000;
const STARTED_AND_FILE =
  /_(\d{4})-(\d{2})-(\d{2})-(\d{2})\.(\d{2})\.(\d{2})\.(\d{3})-UTC_(\d{1,3})(?: \(\d{1,3}\))?(?:\.[A-Za-z0-9]{1,5})?$/i;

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
