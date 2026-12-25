import { Badge } from "@/components/ui/badge";
import type { TemplateStage } from "@/lib/templates-api";

/**
 * A template's stage (DIAAT-563, S-6.6): a dot and the word, never colour alone (AC-X11).
 * Live is green, Test blue, Draft neutral. The words are the stage's own: who can choose a
 * template at each stage is said where it matters (the Publish step), not here.
 */
const STAGES: Record<
  TemplateStage,
  { label: string; variant: "green" | "blue" | "neutral" }
> = {
  live: { label: "Live", variant: "green" },
  test: { label: "Test", variant: "blue" },
  draft: { label: "Draft", variant: "neutral" },
};

export function stageLabel(stage: TemplateStage): string {
  return (STAGES[stage] ?? STAGES.draft).label;
}

export function StageBadge({ stage }: { stage: TemplateStage }) {
  // A stage this web does not know (a newer API) is shown as Draft, never as a blank badge.
  const known = STAGES[stage] ?? STAGES.draft;
  return (
    <Badge as="span" variant={known.variant} dot data-stage={stage}>
      {known.label}
    </Badge>
  );
}
