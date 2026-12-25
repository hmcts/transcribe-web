/**
 * The focus ring every kit component uses (DIAAT-547, AC-X3): 3 px solid, 2 px off the
 * edge, in the `--bn-focus` colour (6:1 or better on the page in both themes).
 *
 * It replaces `focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2`.
 * The colour falls back to the shadcn ring colour so a kit component shown with the
 * redesign flag off still has a visible focus. Add it to the element that takes focus;
 * the global `.bn :focus-visible` rule in app/bn-tokens.css draws the same ring on
 * everything else.
 */
export const FOCUS_RING =
  "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[color:var(--bn-focus,hsl(var(--ring)))] focus-visible:ring-0";
