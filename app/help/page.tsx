import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { ContactCard } from "@/components/help/contact-card";
import { HelpTopics } from "@/components/help/help-topics";
import { QuickStart } from "@/components/help/quick-start";
import { Button } from "@/components/ui/button";

// Shown as "Help – BenchNotes" (title template in app/layout.tsx).
export const metadata: Metadata = { title: "Help" };

// content-3 (DIAAT-567c): the topics are an accordion the user's role, the
// runtime flags and the shipped screens decide (components/help/help-topics.tsx).
// The Quick start card (content-4) goes between the intro and the topics; it draws
// nothing until the screens it describes have shipped.
export default function HelpPage() {
  return (
    // The layout supplies the one <main id="main-content"> and the skip link.
    <div className="mx-auto w-full max-w-[760px] px-4 pb-12 pt-8 sm:px-6">
      {/* TODO(shell): drop this link when the shell and breadcrumb carry the way home. */}
      <Button variant="link" asChild className="mb-4 h-auto p-0">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground no-underline hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden />
          Back to home
        </Link>
      </Button>
      <div className="mb-6 space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">Help</h1>
        <p className="text-muted-foreground">
          Getting started with BenchNotes. If you’re stuck, contact the
          BenchNotes team.
        </p>
      </div>
      <QuickStart />
      <HelpTopics />
      <ContactCard />
    </div>
  );
}
