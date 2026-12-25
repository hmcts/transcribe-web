import { redirect } from "next/navigation";
import { ROUTES } from "@/lib/routes";

// The prototype's `#/manage/wording` is Content lists (P:3291): a bookmark of it lands there.
// The flag and the permission are asked at `/manage/lists`, behind app/manage/layout.tsx.
export default function WordingPage() {
  redirect(`${ROUTES.manage}/lists`);
}
