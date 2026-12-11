// Every page in app/, a part of its address that takes an id written ":id".
// tests/unit/page-routes.test.ts holds this to app/.
export const PAGE_ROUTES: readonly string[] = [
  "/",
  "/admin",
  "/coming-soon",
  "/cookies",
  "/decisions",
  "/help",
  "/privacy",
  "/record",
  "/recording",
  "/recording/jobs/:id",
  "/request-access",
  "/speech-demo",
  "/support",
  "/unauthorised",
  "/upload",
  "/your-details",
];
// The not-found page: an address that is no page's is not kept at all.
export const PAGE_NOT_FOUND = "/:not-found";

/**
 * The page's route, matched part by part to the app's pages: whatever an
 * address holds where an id goes is never kept, whether it looks like an id or
 * like a case reference typed there.
 */
export function pageRouteOf(pathname: string): string {
  const parts = pathname.split(/[?#]/)[0].split("/").filter(Boolean);
  const route = PAGE_ROUTES.find((each) => {
    const wanted = each.split("/").filter(Boolean);
    return (
      wanted.length === parts.length &&
      wanted.every((part, at) => part === ":id" || part === parts[at])
    );
  });
  return route ?? PAGE_NOT_FOUND;
}
