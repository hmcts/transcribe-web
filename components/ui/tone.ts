/**
 * The soft tones shared by `Badge` and `Notice` (DIAAT-550a): a tinted background and strong
 * text. The redesign pairs (`--bn-*-soft` on `--bn-*`) are checked in
 * tests/a11y/contrast.test.ts. Each `var()` carries a fallback for when the `.bn` scope is
 * absent (`redesign_shell` off), because the `--bn-*` tokens are defined only under `.bn`.
 * `neutral`, `blue` and `red` fall back to the shadcn muted block (foreground on muted).
 * `green` and `amber` keep the colours the app had before the redesign (Tailwind
 * green-100/green-800 and yellow-100/yellow-800), as literal values, so Completed,
 * Processing and Pending (secondary) stay distinct with the flag off. Every consumer also
 * shows a word or an icon (AC-X11).
 */
export type SoftTone = "neutral" | "blue" | "green" | "amber" | "red";

export const SOFT_TONE_CLASS: Record<SoftTone, string> = {
  neutral: "bg-muted text-[color:var(--bn-text-2,hsl(var(--foreground)))]",
  blue: "bg-[color:var(--bn-accent-soft,hsl(var(--muted)))] text-[color:var(--bn-accent-text,hsl(var(--foreground)))]",
  green:
    "bg-[color:var(--bn-success-soft,#dcfce7)] text-[color:var(--bn-success,#166534)]",
  amber:
    "bg-[color:var(--bn-warning-soft,#fef9c3)] text-[color:var(--bn-warning,#854d0e)]",
  red: "bg-[color:var(--bn-danger-soft,hsl(var(--muted)))] text-[color:var(--bn-danger,hsl(var(--foreground)))]",
};
