import { TriangleAlert } from "lucide-react";
import { Separator } from "@/components/ui/separator";
import type {
  NoticeBlock,
  PrivacyNoticeContent,
} from "@/lib/content/privacy-notice";

function Block({ block }: { block: NoticeBlock }) {
  if (!block.placeholder) {
    return (
      <>
        {block.paragraphs.map((text) => (
          <p key={text} className="leading-7 text-muted-foreground">
            {text}
          </p>
        ))}
      </>
    );
  }
  return (
    <div className="space-y-2">
      <p className="leading-7">
        <strong>TODO(DPO)</strong>: text to be supplied by the data protection
        officer.
      </p>
      <p className="leading-7 text-muted-foreground">{block.covers}</p>
      {block.hints && block.hints.length > 0 ? (
        <>
          <p className="leading-7 text-muted-foreground">
            For the data protection officer to consider, if they apply:
          </p>
          <ul className="list-inside list-disc pl-4 text-muted-foreground">
            {block.hints.map((hint) => (
              <li key={hint}>{hint}</li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

/**
 * The structure of the notice: eight sections, each an h2. `draft` adds the
 * draft notice (the wording is being rewritten and is not final).
 */
export function PrivacyNotice({
  notice,
  draft,
}: {
  notice: PrivacyNoticeContent;
  draft: boolean;
}) {
  return (
    <div className="container max-w-4xl py-6 md:py-10">
      <div className="space-y-6">
        <h1 className="text-3xl font-bold tracking-tight">Privacy notice</h1>
        <Separator />

        {draft ? (
          <div
            data-testid="privacy-draft-notice"
            className="flex items-start gap-3 rounded-md border border-amber-300 bg-amber-100 p-4 text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-50"
          >
            <TriangleAlert
              aria-hidden="true"
              className="mt-0.5 size-5 shrink-0"
            />
            <p>
              This privacy notice is a draft and is being rewritten by the data
              protection officer.
            </p>
          </div>
        ) : null}

        {notice.map((section) => (
          <section
            key={section.id}
            aria-labelledby={`privacy-${section.id}`}
            className="space-y-3"
          >
            <h2 id={`privacy-${section.id}`} className="text-2xl font-semibold">
              {section.heading}
            </h2>
            {section.blocks.map((block, index) => (
              <Block key={index} block={block} />
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
