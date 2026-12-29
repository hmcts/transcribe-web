import { FOCUS_RING } from "@/components/ui/focus";

/**
 * What an Input, a Select trigger and a Textarea share (DIAAT-550a, P:128-157, 909).
 *
 * Height and radius are custom properties, so the redesign's 38 px and radius 7 apply
 * under `.bn` only, and a caller's own `h-9` or `rounded-full` replaces the class that
 * reads the property (tailwind-merge sees `h-[var(--field-h)]` and `h-9` as one group, the
 * same reason as BD-shell-6-1). With the flag off every value is the one the app has had.
 *
 * - The border is `border-input`, which `.bn` already maps to the 3:1 `--bn-border-input`.
 * - `aria-invalid="true"` is a 2 px `--destructive` border under the redesign. Colour is
 *   never the only cue: the Field pattern adds the message, the icon and the left bar.
 * - `readonly` reads as fixed text (dashed border, surface-2).
 */
export const FIELD_CONTROL = [
  "flex w-full h-[var(--field-h)] rounded-[var(--field-r)]",
  "[--field-h:2.5rem] [--field-r:calc(var(--radius)-2px)]",
  "[.bn_&]:[--field-h:2.375rem] [.bn_&]:[--field-r:var(--bn-r-sm)]",
  "border border-input bg-background px-3 py-2 text-sm",
  "[.bn_&]:bg-[color:var(--bn-surface)]",
  "placeholder:text-muted-foreground",
  FOCUS_RING,
  "disabled:cursor-not-allowed disabled:opacity-50",
  "[.bn_&]:aria-[invalid=true]:border-2 [.bn_&]:aria-[invalid=true]:border-destructive",
  "[.bn_&]:[&[readonly]]:border-dashed [.bn_&]:[&[readonly]]:bg-[color:var(--bn-surface-2)] [.bn_&]:[&[readonly]]:text-[color:var(--bn-text-2)]",
].join(" ");
