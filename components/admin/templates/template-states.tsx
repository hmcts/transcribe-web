"use client";

import type React from "react";
import { useTemplates } from "@/components/admin/templates/template-provider";
import { useTemplateTitle } from "@/hooks/use-template-title";

/** The text the live Templates tab shows when no jurisdiction is chosen. */
export const CHOOSE_A_JURISDICTION =
  "Choose a jurisdiction to work in from the top of the page to manage its templates.";

/**
 * A page's one `h1`. It takes focus after a client navigation (`RouteFocus` finds it, and
 * sets `tabindex` if a page forgot), so it has no ring of its own.
 */
export function PageHeading({
  children,
  className,
  id,
}: {
  children: React.ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <h1
      id={id}
      tabIndex={-1}
      className={`text-2xl font-semibold tracking-tight focus:outline-none ${className ?? ""}`}
    >
      {children}
    </h1>
  );
}

/**
 * The states every Templates page shares before it has anything to show (DIAAT-563):
 * the jurisdiction not yet known, none chosen, the list loading, the list not loadable.
 * Children only when there is something to show.
 *
 * `heading` is the page's own `h1` where the page knows it before the list has loaded (the list
 * and the upload page); a template's page has none until the list has told it the name.
 * `needList` is false for a page that does not read the list (the upload page).
 */
export function TemplatesAvailable({
  heading,
  needList = true,
  children,
}: {
  heading?: string;
  needList?: boolean;
  children: React.ReactNode;
}) {
  const { code, jurisdictionResolved, loading, loadError } = useTemplates();
  const state = !jurisdictionResolved
    ? "loading-jurisdiction"
    : code === null
      ? "no-jurisdiction"
      : needList && loading
        ? "loading"
        : needList && loadError
          ? "error"
          : "ready";
  if (state === "ready") return children;
  return <StateScreen heading={heading} state={state} loadError={loadError} />;
}

function StateScreen({
  heading,
  state,
  loadError,
}: {
  heading?: string;
  state: "loading-jurisdiction" | "no-jurisdiction" | "loading" | "error";
  loadError: string | null;
}) {
  useTemplateTitle(heading ?? "Templates");
  return (
    <div className="space-y-2">
      {heading ? <PageHeading>{heading}</PageHeading> : null}
      {state === "no-jurisdiction" ? (
        <>
          {heading ? null : <PageHeading>Templates</PageHeading>}
          <p className="text-muted-foreground">{CHOOSE_A_JURISDICTION}</p>
        </>
      ) : state === "error" ? (
        <p role="alert" className="text-sm text-destructive">
          {loadError}
        </p>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          Loading templates
        </p>
      )}
    </div>
  );
}
