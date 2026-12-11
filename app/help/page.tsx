import { ArrowLeft } from "lucide-react";
import Link from "next/link";

import { ContactSupport } from "@/components/help/contact-support";
import { JurisdictionText } from "@/components/jurisdiction/jurisdiction-content";
import { DictationGuidance } from "@/components/flags/dictation-guidance";
import { TableOfContents } from "@/components/help/table-of-contents";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { DictationOnly } from "@/components/flags/dictation-only";
import { Button } from "@/components/ui/button";
import cn from "@/lib/utils";

export default function HelpPage() {
  return (
    <div className="min-h-screen bg-background">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground focus:shadow-lg"
      >
        Skip to main content
      </a>
      <main id="main-content" className="container mx-auto max-w-[1280px] px-4 sm:px-6 pt-8">
        {/* Page Header */}
        <section className="py-16 text-center">
          <h1 className="mb-4 text-4xl font-bold tracking-tight">
            Getting started with BenchNotes
          </h1>
          <p className="mx-auto max-w-2xl text-xl text-muted-foreground">
            <JurisdictionText wordingKey="help.subtitle" />
          </p>
        </section>
        {/* Back to home */}
        <Button variant="link" asChild className="mb-4  p-0 h-auto">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors no-underline"
          >
            <ArrowLeft className="size-4" />
            Back to home
          </Link>
        </Button>

        <article
          className={cn(
            "relative lg:grid lg:grid-cols-[1fr_220px] lg:gap-10",
            "prose prose-sm sm:prose-base lg:prose-lg dark:prose-invert max-w-none",
            "[&_ul]:list-none [&_ul]:!pl-0 [&_li]:!pl-0 [&_a]:no-underline"
          )}
        >
          {/* Inline table of contents for mobile/tablet */}
          <section className="mb-8 lg:hidden">
            <TableOfContents contentId="help-content" variant="inline" />
          </section>

          {/* Main content */}
          <section id="help-content" className="max-w-4xl">
            {/* DIAAT-373: the dictation and recording guidance only for a role that uses them. */}
            <DictationGuidance>
            <p>
              BenchNotes supports judicial work with live dictation: speak,
              see your words on screen as you go, edit them, and copy them
              into your own document.
            </p>
            </DictationGuidance>

            <ContactSupport className="mb-20 [&_h2]:m-0" />

            <DictationGuidance>
            <h2 id="features-overview">Features overview</h2>
            <DictationOnly>
              <h3 id="live-transcription">Live Transcription</h3>
              <p>
                Speech is converted to text in real-time, and you can edit it
                as you go. Your dictation is saved as you dictate and can be
                restored within 24 hours if you leave the page. When you have
                finished, copy your text into your own document.
              </p>
            </DictationOnly>
            </DictationGuidance>

            <h3 id="privacy">Privacy</h3>
            <p>
              Your recordings are private and only accessible to you. Audio is
              processed then deleted; only transcript text is retained. All data
              is processed within secure Ministry of Justice infrastructure.{" "}
              <Link
                href="/privacy"
                className="!underline underline-offset-2 decoration-2 text-primary"
              >
                View Privacy Policy
              </Link>
            </p>

            <DictationGuidance>
            <h3 id="troubleshooting">Troubleshooting</h3>
            <Accordion type="single" collapsible className="not-prose">
              <AccordionItem value="microphone">
                <AccordionTrigger>Microphone not working</AccordionTrigger>
                <AccordionContent>
                  Check browser permissions and system settings, then refresh
                  the page.
                </AccordionContent>
              </AccordionItem>
              <AccordionItem value="transcription">
                <AccordionTrigger>Inaccurate transcription</AccordionTrigger>
                <AccordionContent>
                  Speak more slowly and clearly. Technical terms may need manual
                  correction.
                </AccordionContent>
              </AccordionItem>
            </Accordion>
            </DictationGuidance>
          </section>

          {/* Table of contents sidebar */}
          <aside className="hidden lg:block">
            <section className="sticky top-[calc(var(--chrome-top)_+_1.5rem)]">
              <TableOfContents contentId="help-content" />
            </section>
          </aside>
        </article>

        <section className="pt-8 mb-16">
          <ContactSupport />
        </section>
      </main>
    </div>
  );
}
