import type { Metadata } from "next";
import MainParentComponent from "@/components/main-component";
import { pageTitle } from "@/lib/product";

// WCAG 2.4.2: "Home – BenchNotes". The root layout's title template does not apply to a page in
// the layout's own segment (Next.js), so the whole title is given here.
export const metadata: Metadata = { title: { absolute: pageTitle("Home") } };

export default function Home() {
  return (
    // The layout supplies the one <main id="main-content"> and the skip link.
    <MainParentComponent />
  );
}
