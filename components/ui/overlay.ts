/**
 * Class strings shared by the kit's Dialog, AlertDialog and Sheet (DIAAT-550a, P:216-247,
 * 923-928).
 *
 * Every redesign value is a `[.bn_&]:` rule or a custom property set under `.bn`, so with
 * the flag off the dialogs look as they always have. The panel's width, padding, radius and
 * shadow go through custom properties (`--dlg-*`, `--sheet-*`) so a caller's own `max-w-*`,
 * `p-*` or `rounded-*` still replaces the class that reads the property (tailwind-merge sees
 * `rounded-[var(--dlg-r)]` and `rounded-2xl` as one group), as in `button.tsx`.
 * Portalled content sits under `<html class="bn">`, so `.bn &` reaches it.
 */

/** Scrim: 32 % ink with a 2 px blur under the redesign, 80 % black as before. */
export const OVERLAY_CLASS =
  "fixed inset-0 z-50 bg-black/80 [.bn_&]:bg-[rgba(15,15,20,.32)] [.bn_&]:backdrop-blur-[2px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 motion-reduce:animate-none!";

const PANEL_BASE =
  "fixed left-[50%] top-[50%] z-50 grid w-full max-w-[var(--dlg-w)] translate-x-[-50%] translate-y-[-50%] gap-4 border bg-background shadow-[var(--dlg-shadow)] duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%] motion-reduce:animate-none!";

/**
 * The redesign panel: 14vh from the top, a flex column that never runs past the bottom of
 * the screen (`--dlg-max-h`), radius 20, 1 px border, surface background, shadow 3. The
 * header, body and footer carry their own padding (see `DIALOG_HEADER` and friends); the
 * panel gives the sides, top and bottom.
 */
const PANEL_BN =
  "[.bn_&]:top-[14vh] [.bn_&]:translate-y-0 [.bn_&]:flex [.bn_&]:flex-col [.bn_&]:gap-0 [.bn_&]:overflow-y-auto [.bn_&]:bg-[color:var(--bn-surface)] [.bn_&]:border-[color:var(--bn-border)] [.bn_&]:[--dlg-shadow:var(--bn-shadow-3)] [.bn_&]:[--dlg-r:var(--bn-r-xl)] [.bn_&]:[--dlg-px:1.5rem] [.bn_&]:[--dlg-pt:22px] [.bn_&]:[--dlg-pb:1.25rem] [.bn_&]:[--dlg-max-h:calc(100vh-14vh-16px)]";

// `[&>*+*:not([data-dlg-part])]` gives an unmigrated dialog (children placed straight in
// the panel, no `DialogBody`) the gap the old `gap-4` gave it.
const PANEL_BN_RAW_CHILDREN = "[.bn_&]:[&>*+*:not([data-dlg-part])]:mt-3";

const PANEL_VARS =
  "px-[var(--dlg-px)] pt-[var(--dlg-pt)] pb-[var(--dlg-pb)] rounded-[var(--dlg-r)] max-h-[var(--dlg-max-h)] [--dlg-px:1.5rem] [--dlg-pt:1.5rem] [--dlg-pb:1.5rem] [--dlg-r:0px] sm:[--dlg-r:var(--radius)] [--dlg-shadow:0_10px_15px_-3px_rgb(0_0_0/0.1),0_4px_6px_-4px_rgb(0_0_0/0.1)] [--dlg-max-h:none]";

/** Normal width: 32rem before, `min(560px, 100vw - 32px)` under the redesign. */
const WIDTH_NORMAL =
  "[--dlg-w:32rem] [.bn_&]:[--dlg-w:min(560px,calc(100vw-32px))]";
/** `wide`: 48rem before, `min(760px, 100vw - 32px)` under the redesign. */
const WIDTH_WIDE =
  "[--dlg-w:48rem] [.bn_&]:[--dlg-w:min(760px,calc(100vw-32px))]";

export function dialogPanelClass(wide = false): string {
  return [
    PANEL_BASE,
    PANEL_VARS,
    PANEL_BN,
    PANEL_BN_RAW_CHILDREN,
    wide ? WIDTH_WIDE : WIDTH_NORMAL,
  ].join(" ");
}

/** Header: nothing extra before; 4 px under the title block and room for the close button. */
export const DIALOG_HEADER_CLASS = "[.bn_&]:pb-1 [.bn_&]:pr-8";

/**
 * Body: the part that scrolls (P:924, `min-height: 0; overflow: auto`), so a long body
 * never pushes the footer off screen at 200 % zoom. Padding is the prototype's 14 / 8.
 */
export const DIALOG_BODY_CLASS =
  "[.bn_&]:min-h-0 [.bn_&]:overflow-y-auto [.bn_&]:pt-3.5 [.bn_&]:pb-2";

/** Footer: right-aligned, 8 px gap, 16 px above (the panel adds the 20 below). */
export const DIALOG_FOOTER_CLASS =
  "[.bn_&]:flex-row [.bn_&]:flex-wrap [.bn_&]:justify-end [.bn_&]:gap-2 [.bn_&]:space-x-0 [.bn_&]:pt-4";

/** The "Close" button in a panel corner: a 24 px target (WCAG 2.5.8) with the kit focus ring. */
export const PANEL_CLOSE_CLASS =
  "absolute right-4 top-4 flex size-6 items-center justify-center rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground";
