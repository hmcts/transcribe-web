"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { message } from "@/lib/template-editing";
import { fetchSharedTemplates, type SharedTemplate } from "@/lib/templates-api";

/** The templates shared as a base, to start one from (DIAAT-336). */
export function SharedTemplatePicker({
  id,
  code,
  starting,
  disabled,
  onStart,
  onClose,
}: {
  id: string;
  code: string;
  starting: boolean;
  disabled: boolean;
  onStart: (shared: SharedTemplate) => void;
  onClose: () => void;
}) {
  const [shared, setShared] = useState<SharedTemplate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState("");
  const ids = useId();

  useEffect(() => {
    let cancelled = false;
    fetchSharedTemplates(code).then(
      (list) => {
        if (cancelled) return;
        setShared(list);
        setChosen(list[0]?.id ?? "");
      },
      (err) => {
        if (!cancelled) setError(message(err));
      }
    );
    return () => {
      cancelled = true;
    };
  }, [code]);

  const choice = shared?.find((t) => t.id === chosen) ?? null;

  return (
    <div
      id={id}
      role="region"
      aria-labelledby={`${ids}-heading`}
      className="space-y-3 rounded-md border bg-muted/30 p-3"
    >
      <p id={`${ids}-heading`} className="text-sm font-medium">
        Start from a shared template
      </p>
      <p className="text-sm text-muted-foreground">
        A copy of its file and fields becomes a draft template of {code}, for
        you to change as {code} needs. Later changes to the shared template do
        not change your copy.
      </p>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : shared === null ? (
        <p role="status" className="text-sm text-muted-foreground">
          Loading shared templates
        </p>
      ) : shared.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No jurisdiction shares a template yet.
        </p>
      ) : (
        <div className="space-y-1">
          <Label htmlFor={`${ids}-choice`}>Shared template</Label>
          <Select value={chosen} onValueChange={setChosen}>
            <SelectTrigger id={`${ids}-choice`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {shared.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name} ({t.jurisdiction_name}), {t.field_count}{" "}
                  {t.field_count === 1 ? "field" : "fields"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={disabled || choice === null}
          onClick={() => {
            if (choice) onStart(choice);
          }}
        >
          {starting && (
            <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />
          )}
          Start from it
        </Button>
        <Button size="sm" variant="ghost" disabled={starting} onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
