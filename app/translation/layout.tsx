import type React from "react";
import { RequireRoute } from "@/components/access/require-permission";

export default function Layout({ children }: { children: React.ReactNode }) {
  return <RequireRoute prefix="/translation">{children}</RequireRoute>;
}
