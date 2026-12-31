/**
 * One count for the whole page, taken when something happens that another part of it must order
 * against: a save of the work landing, a read of the decision starting. A later step is always a
 * larger number, so "did this read start after that save?" never depends on two things landing in
 * the same millisecond.
 */
let last = 0;

export function nextStep(): number {
  last += 1;
  return last;
}
