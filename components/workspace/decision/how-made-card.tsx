import Link from "next/link";
import { tabHref } from "@/lib/workspace/tabs";

// DIAAT-540 (P:2890-2892): the rail card that says how the document is made, in four steps, and that the
// margin labels and colours are on screen only. Plain wording, so it is true of every template; the
// links go to the two places the judge's words come from.

const LINK = "underline underline-offset-2";

export function HowMadeCard({
  templateName,
  hearingId,
}: {
  templateName: string;
  hearingId: string;
}) {
  return (
    <section
      aria-labelledby="decision-how-made-heading"
      data-slot="decision-how-made"
      className="rounded-lg border bg-card p-4"
    >
      <h2
        id="decision-how-made-heading"
        className="mb-2 text-[15.5px] font-semibold"
      >
        How this document is made
      </h2>
      <ol className="m-0 list-decimal pl-[18px] text-sm leading-[1.7] text-muted-foreground">
        <li>
          Your administrator uploaded the <b>{templateName}</b> Word file. Each
          box in it is filled by one field.
        </li>
        <li>
          Your answers in{" "}
          <Link className={LINK} href={tabHref(hearingId, "details")}>
            Details
          </Link>{" "}
          fill the question boxes.
        </li>
        <li>
          Your{" "}
          <Link className={LINK} href={tabHref(hearingId, "notes")}>
            Notes
          </Link>{" "}
          fill the dictated sections.
        </li>
        <li>BenchNotes fills the rest from the legal wording.</li>
      </ol>
      <p className="mt-2.5 text-xs text-muted-foreground">
        The margin labels and colours are only on screen. They aren&apos;t in
        the Word document.
      </p>
    </section>
  );
}
