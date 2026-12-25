import { useId } from "react";

import { Button } from "@/components/ui/button";
import { supportContact } from "@/lib/support-contact";
import cn from "@/lib/utils";

// The shared contact card (DIAAT-567c, D21). It says nothing about how fast
// anyone replies: that is an unverified service claim (D39).
// TODO(service owner): add a confirmed response time here, and in
// docs/content-review.md, only once the owner states one.
export function ContactCard({ className }: { className?: string }) {
  const contact = supportContact();
  // Unique per card: Help renders two of them.
  const headingId = useId();

  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        "mt-8 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-neutral-200 bg-neutral-50 p-6 dark:border-neutral-800 dark:bg-neutral-900",
        className
      )}
    >
      <div>
        <h2 id={headingId} className="text-lg font-semibold">
          Contact the BenchNotes team
        </h2>
        <p className="text-muted-foreground">
          One address for everything: problems, questions and ideas.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button asChild variant="default">
          {contact.external ? (
            <a href={contact.href} target="_blank" rel="noopener noreferrer">
              Contact support{" "}
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          ) : (
            <a href={contact.href}>Email us</a>
          )}
        </Button>
        {contact.external ? null : (
          <span className="break-all text-sm">{contact.label}</span>
        )}
      </div>
    </section>
  );
}
