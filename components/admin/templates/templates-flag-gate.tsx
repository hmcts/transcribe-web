"use client";

import { notFound } from "next/navigation";
import type React from "react";
import { LoadingState } from "@/components/states";
import { useTemplatesRedesign } from "@/hooks/use-templates-redesign";

/**
 * Every `/admin/templates/**` address is behind `templates_redesign` (D18). Off, the address is
 * not a page (not found, as for any address that is none), and `/admin?tab=templates` is the
 * live editor, unchanged. The flag is the browser's to read (the API sends it after sign-in),
 * so this is a client decision. Until the flags have been read it waits, and shows no
 * not-found page and no page of the new area.
 */
export function TemplatesFlagGate({ children }: { children: React.ReactNode }) {
  const { enabled, loaded } = useTemplatesRedesign();
  if (!loaded) return <LoadingState label="Loading templates…" />;
  if (!enabled) notFound();
  return children;
}
