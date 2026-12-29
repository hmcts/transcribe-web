import { redirect } from "next/navigation";

import { ROUTES } from "@/lib/routes";

/**
 * The old Request access page. Its form is on Your access now; the route stays so a
 * bookmark or the account menu's link (until the shell unit moves it) still works.
 */
export default function RequestAccessPage(): never {
  redirect(ROUTES.yourAccess);
}
