import type { Metadata } from "next";

export const metadata: Metadata = { title: "Content lists" };

// The page itself is drawn by `../layout.tsx` (it must stay mounted between lists); it reads
// the id from the address.
export default function Page() {
  return null;
}
