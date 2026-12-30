// Every page in app/, a part of its address that takes an id written ":id".
// tests/unit/page-routes.test.ts holds this to app/.
export const PAGE_ROUTES: readonly string[] = [
  "/",
  "/accessibility",
  "/account",
  "/admin",
  // DIAAT-563: the Templates pages. `pageRouteOf` takes the first entry that matches, so the
  // static `/admin/templates/new` comes before `/admin/templates/:id`; a template's id is never kept.
  "/admin/templates",
  "/admin/templates/new",
  "/admin/templates/:id",
  "/admin/templates/:id/fields",
  "/admin/templates/:id/preview",
  "/admin/templates/:id/publish",
  "/coming-soon",
  "/cookies",
  "/decisions",
  // DIAAT-556: the hearing workspace. `/hearing/:id` has no content of its own: it sends the
  // visitor to the hearing's default tab. `:id` is a hearing's id or the word `current`.
  "/hearing/:id",
  "/hearing/:id/decision",
  "/hearing/:id/details",
  "/hearing/:id/notes",
  "/hearing/:id/notes/:id",
  "/hearing/:id/transcript",
  "/hearings",
  // DIAAT-560b: Add a recording; a day of an existing hearing is `?hearing=<id>`, not a part of the path.
  "/hearings/add-recording",
  // DIAAT-560a: New hearing; `/new/dictate` and `/new/later` are the same page with a way to start selected.
  "/hearings/new",
  "/hearings/new/dictate",
  "/hearings/new/later",
  "/help",
  // DIAAT-564: order matters inside /manage. `pageRouteOf` takes the first entry that
  // matches, so a static address comes before the `:id` one that would also match it:
  // `/manage/jurisdictions/new` before `/manage/jurisdictions/:id`, and every
  // `/manage/<section>` before the catch-all `/manage/:id` (app/manage/[...rest]).
  "/manage",
  "/manage/accounts",
  "/manage/admins",
  "/manage/feedback",
  "/manage/flags",
  "/manage/jurisdictions",
  "/manage/jurisdictions/new",
  "/manage/jurisdictions/:id",
  "/manage/lists",
  "/manage/lists/:id",
  "/manage/people",
  "/manage/requests",
  "/manage/requests/:id",
  "/manage/templates",
  "/manage/wording",
  "/manage/:id",
  "/privacy",
  "/record",
  "/recording",
  "/recording/jobs/:id",
  "/request-access",
  "/signed-out",
  "/today",
  "/translation",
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
