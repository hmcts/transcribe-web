import type { Metadata } from "next";
import { YourAccess } from "@/components/access/your-access";

export const metadata: Metadata = { title: "Your access" };

/** Your access: roles by jurisdiction, asking for more, and earlier requests (DIAAT-567d, S-1.3). */
export default function AccountPage() {
  return <YourAccess />;
}
