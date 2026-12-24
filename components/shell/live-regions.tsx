/**
 * Live regions that exist from first paint (S-0.2, WCAG 4.1.3). A `role="status"` element
 * inserted with its text already in it is often not announced, so the region is on the page
 * before anything is said into it. Mounted once in `app/layout.tsx`, outside the provider
 * tree, so a re-render of the app never replaces it.
 *
 * `#sr-status` is what `announce()` (lib/announce.ts) writes into. The toast regions live in
 * `components/ui/toast-host.tsx`.
 */
export function LiveRegions() {
  return (
    <div
      id="sr-status"
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="sr-only"
    />
  );
}
