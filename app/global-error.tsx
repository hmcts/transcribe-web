"use client";

import { useCopyReference } from "@/components/states/use-copy-reference";
import { useRenderErrorReport } from "@/hooks/use-render-error-report";
import {
  errorReference,
  NO_REFERENCE,
  REFERENCE_COPIED,
  REFERENCE_INTRO,
  REFERENCE_NOT_COPIED,
  WENT_WRONG_TITLE,
} from "@/lib/error-reference";
import { pageTitle } from "@/lib/product";

// This page replaces the root layout when it fails (an error in the layout or in a provider,
// or one that `app/error.tsx` could not catch), so it stands alone (shell-27, D26): inline
// styles and its own colours (light and dark through `prefers-color-scheme`; the app's
// stylesheet, tokens and `bn` class are not here), no provider, no `next/error`. It works
// signed out. `app/error.tsx` is the page's boundary and draws `SomethingWentWrong`; this is
// the same words and the same reference, drawn without the app around it.
const COLOURS = `
:root{color-scheme:light dark;--bg:#ffffff;--fg:#1a1a1a;--muted:#4a4a4a;--accent:#1d4ed8;--on-accent:#ffffff;--border:#6b6b6b}
@media (prefers-color-scheme:dark){:root{--bg:#121212;--fg:#f2f2f2;--muted:#c4c4c4;--accent:#8ab4ff;--on-accent:#0b1b3a;--border:#9a9a9a}}
body{margin:0;background:var(--bg);color:var(--fg);font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;line-height:1.5}
a:focus-visible,button:focus-visible{outline:3px solid var(--fg);outline-offset:2px}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
`;

const buttonStyle = {
  minHeight: 44,
  padding: "0 1rem",
  borderRadius: 6,
  font: "inherit",
  fontWeight: 600,
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  textDecoration: "none",
} as const;

export default function GlobalError({
  error,
}: {
  error: Error & { digest?: string };
}) {
  useRenderErrorReport(error);
  const reference = errorReference(error);
  const { state, copy } = useCopyReference(reference);

  return (
    <html lang="en">
      <head>
        <title>{pageTitle(WENT_WRONG_TITLE)}</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <style>{COLOURS}</style>
      </head>
      <body>
        <main
          style={{
            maxWidth: "36rem",
            margin: "0 auto",
            padding: "4rem 1rem",
            display: "flex",
            flexDirection: "column",
            gap: "1rem",
          }}
        >
          <div role="alert">
            <h1 style={{ fontSize: "1.5rem", margin: "0 0 .5rem" }}>
              {WENT_WRONG_TITLE}
            </h1>
            {reference ? (
              <>
                <p style={{ color: "var(--muted)", margin: "0 0 .5rem" }}>
                  {REFERENCE_INTRO}
                </p>
                <p
                  data-slot="error-reference"
                  style={{
                    fontFamily: "ui-monospace,Menlo,Consolas,monospace",
                    wordBreak: "break-all",
                    margin: 0,
                  }}
                >
                  {reference}
                </p>
              </>
            ) : (
              <p style={{ color: "var(--muted)", margin: 0 }}>{NO_REFERENCE}</p>
            )}
            {state === "refused" ? (
              <p style={{ color: "var(--muted)", margin: ".5rem 0 0" }}>
                {REFERENCE_NOT_COPIED}
              </p>
            ) : null}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: ".75rem" }}>
            {/* There is no page tree to try again here, so the way on is a reload (a button: it runs a script, it goes to no address). */}
            <button
              type="button"
              style={{
                ...buttonStyle,
                background: "var(--accent)",
                color: "var(--on-accent)",
                border: "1px solid var(--accent)",
              }}
              onClick={() => window.location.reload()}
            >
              Reload the page
            </button>
            {reference ? (
              <button
                type="button"
                style={{
                  ...buttonStyle,
                  background: "transparent",
                  color: "var(--fg)",
                  border: "1px solid var(--border)",
                }}
                onClick={() => void copy()}
              >
                Copy reference
              </button>
            ) : null}
          </div>
          {/* No live region of the app is here to announce into, so this one is. */}
          <p role="status" style={{ margin: 0, color: "var(--muted)" }}>
            {state === "copied" ? REFERENCE_COPIED : ""}
          </p>
        </main>
      </body>
    </html>
  );
}
