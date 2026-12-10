/**
 * What BenchNotes knows, for a template's written text: ``{{Judge}}`` prints the
 * signed-in judge's name, and so on. These are placeholder names the API reads, not
 * roles.
 */
export const BUILT_IN_VALUES: { value: string; label: string }[] = [
  { value: "Judge", label: "The signed-in judge's name" },
  { value: "Jurisdiction", label: "The jurisdiction's name" },
  { value: "Year", label: "This year" },
  { value: "Today", label: "Today's date" },
];

/** ``{{BenchNotes.Year}}`` is always the value, though a question is tagged Year
 * (``{{Year}}`` then prints its answer). */
export const BUILT_IN_PREFIX = "BenchNotes.";
