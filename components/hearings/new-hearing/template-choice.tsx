"use client";

import { Copy, FileText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { NO_TEMPLATE, templateDescription } from "@/lib/hearings/hearing-start";
import type { AvailableTemplate } from "@/lib/templates-api";
import { ChoiceCard } from "./choice-card";

// DIAAT-560a (P:3030, 3036-3038): the radio cards of "1. Which template?". Draft templates are never
// here (the API does not send them). "Test" shows only when the API says the template is in test;
// "Last used" marks the remembered one. "No template" is the last card, only when `offerNone`.

const GROUP = "new-hearing-template";

export function TemplateChoice({
  templates,
  selectedId,
  lastUsedId,
  offerNone,
  onSelect,
}: {
  templates: readonly AvailableTemplate[];
  selectedId: string;
  lastUsedId: string | null;
  offerNone: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="grid gap-3">
      {templates.map((template) => (
        <ChoiceCard
          key={template.id}
          id={`new-hearing-template-${template.id}`}
          name={GROUP}
          value={template.id}
          checked={selectedId === template.id}
          onSelect={onSelect}
          icon={FileText}
          title={
            <>
              <b className="font-semibold">{template.name}</b>
              {/* A space before each badge, in the text, so the name reads "Name Test Last used"
                  (a flex gap is not a space to a screen reader). */}
              {template.stage === "test" ? (
                <>
                  {" "}
                  <Badge variant="blue" as="span">
                    Test
                  </Badge>
                </>
              ) : null}
              {template.id === lastUsedId ? (
                <>
                  {" "}
                  <Badge variant="neutral" as="span">
                    Last used
                  </Badge>
                </>
              ) : null}
            </>
          }
          description={templateDescription(template)}
        />
      ))}
      {offerNone ? (
        <ChoiceCard
          id="new-hearing-template-none"
          name={GROUP}
          value={NO_TEMPLATE}
          checked={selectedId === NO_TEMPLATE}
          onSelect={onSelect}
          icon={Copy}
          title={<b className="font-semibold">No template</b>}
          description="Dictate, then copy the text into your own document."
        />
      ) : null}
    </div>
  );
}
