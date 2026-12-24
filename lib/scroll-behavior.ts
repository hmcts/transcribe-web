/**
 * The `behavior` for a programmatic scroll: "auto" (an instant jump) when the reader asks for less
 * motion (`prefers-reduced-motion: reduce`, WCAG 2.3.3, AC-X12), "smooth" otherwise. Read when the
 * scroll happens, not once, because the setting can change while the page is open.
 */
export function scrollBehavior(): ScrollBehavior {
  const calm =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return calm ? "auto" : "smooth";
}
