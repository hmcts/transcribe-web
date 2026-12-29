import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  ACCESSIBILITY_STATEMENT,
  type Block,
  DRAFT_EYEBROW,
  DRAFT_NOTICE,
  type Inline,
  type Placeholder,
  STATEMENT_TITLE,
  statementView,
} from "@/lib/content/accessibility-statement";
import { supportContact } from "@/lib/support-contact";

// The mode comes from the environment at request time (lib/content/publication.ts),
// so the page must never be built once and reused.
export const dynamic = "force-dynamic";

// Shown as "Accessibility statement – BenchNotes" (title template in app/layout.tsx).
// A draft is not for search engines (D16); only the complete, published
// statement may be indexed.
export function generateMetadata(): Metadata {
  const view = statementView(ACCESSIBILITY_STATEMENT);
  return {
    title: "Accessibility statement",
    robots:
      view === "published"
        ? { index: true, follow: true }
        : { index: false, follow: false },
  };
}

/**
 * A gap in the statement, as text a person can read: "To complete: ..." and who
 * owns the answer. Not colour alone (WCAG 1.4.1); the border and the words
 * carry it.
 */
function Gap({ gap, inline }: { gap: Placeholder; inline?: boolean }) {
  const Tag = inline ? "span" : "div";
  return (
    <Tag
      data-placeholder={gap.id}
      className="rounded-md border border-dashed border-amber-600 bg-amber-50 px-2 py-1 text-amber-950 dark:border-amber-500 dark:bg-amber-950 dark:text-amber-50"
    >
      <strong>To complete:</strong> {gap.needs}{" "}
      <span>(Owner: {gap.owner}.)</span>
      {gap.draft ? (
        <Tag className={inline ? undefined : "mt-2 block"}>
          <em>Draft wording, not yet confirmed:</em> {gap.draft}
        </Tag>
      ) : null}
    </Tag>
  );
}

const LINK_CLASS = "underline underline-offset-4";

function Support() {
  const contact = supportContact();
  return contact.external ? (
    <a
      href={contact.href}
      target="_blank"
      rel="noopener noreferrer"
      className={LINK_CLASS}
    >
      {contact.label} <span className="sr-only">(opens in a new tab)</span>
    </a>
  ) : (
    <a href={contact.href} className={`${LINK_CLASS} break-all`}>
      {contact.label}
    </a>
  );
}

function InlineContent({ part }: { part: Inline }) {
  switch (part.type) {
    case "text":
      return <>{part.text}</>;
    case "bold":
      return <strong>{part.text}</strong>;
    case "link":
      return (
        <a href={part.href} className={LINK_CLASS}>
          {part.text}
        </a>
      );
    case "support":
      return <Support />;
    case "placeholder":
      return <Gap gap={part} inline />;
  }
}

function Inlines({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((part, at) => (
        // The content is fixed data; an index is its identity.
        <InlineContent key={at} part={part} />
      ))}
    </>
  );
}

function BlockContent({ block }: { block: Block }) {
  switch (block.type) {
    case "h2":
      return <h2 className="pt-2 text-2xl font-semibold">{block.text}</h2>;
    case "h3":
      return <h3 className="text-xl font-semibold">{block.text}</h3>;
    case "p":
      return (
        <p>
          <Inlines parts={block.content} />
        </p>
      );
    case "ul":
      return (
        <ul className="list-disc space-y-1 pl-6">
          {block.items.map((item, at) => (
            <li key={at}>
              <Inlines parts={item} />
            </li>
          ))}
        </ul>
      );
    case "placeholder":
      return <Gap gap={block} />;
  }
}

export default function AccessibilityStatementPage() {
  const view = statementView(ACCESSIBILITY_STATEMENT);
  // Unset or unrecognised: there is no statement here (D16). Nothing links to
  // it either (accessibilityStatementVisible()).
  if (view === "hidden") notFound();

  return (
    <div className="container max-w-3xl py-6 md:py-10">
      <div className="space-y-4 leading-relaxed">
        {view === "draft" ? (
          <p className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
            {DRAFT_EYEBROW}
          </p>
        ) : null}
        <h1 className="text-3xl font-bold tracking-tight">{STATEMENT_TITLE}</h1>
        {view === "draft" ? (
          <div
            data-testid="draft-notice"
            className="rounded-md border border-amber-600 bg-amber-50 p-4 text-amber-950 dark:border-amber-500 dark:bg-amber-950 dark:text-amber-50"
          >
            <strong>Draft.</strong> {DRAFT_NOTICE}
          </div>
        ) : null}
        {ACCESSIBILITY_STATEMENT.map((block, at) => (
          <BlockContent key={at} block={block} />
        ))}
      </div>
    </div>
  );
}
