import type React from "react";
import { RequireRoute } from "@/components/access/require-permission";

/** For those who record hearings (lib/access/routes.ts). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <RequireRoute prefix="/your-details">{children}</RequireRoute>;
}
