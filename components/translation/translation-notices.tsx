import { Notice } from "@/components/ui/notice";
import { TRANSLATION_COPY } from "@/lib/translation/copy";
import { cn } from "@/lib/utils";

export function TranslationKey({ className }: { className?: string }) {
  return (
    <footer
      lang="en-GB"
      dir="ltr"
      className={cn(
        "flex flex-col gap-1 text-[13px] text-muted-foreground",
        className
      )}
    >
      <p>
        <span className="inline-flex rounded bg-[color:var(--bn-accent-soft,#dbeafe)] px-1.5 py-px text-[11px] font-semibold uppercase leading-4 tracking-wide text-[color:var(--bn-accent-text,#1e40af)]">
          AI
        </span>{" "}
        {TRANSLATION_COPY.keyAiAfterChip}
      </p>
      <p>{TRANSLATION_COPY.keyDraft}</p>
    </footer>
  );
}

export function TranslationSwitchedOff() {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6">
      <h1 className="text-2xl font-semibold text-foreground">
        {TRANSLATION_COPY.title}
      </h1>
      <Notice
        variant="neutral"
        role="alert"
        className="mt-6"
        title={TRANSLATION_COPY.switchedOffTitle}
        data-testid="translation-switched-off"
      >
        {TRANSLATION_COPY.switchedOff}
      </Notice>
    </div>
  );
}
