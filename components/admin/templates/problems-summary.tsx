"use client";

import type React from "react";
import type { ControlTarget, ProblemLink } from "@/lib/template-problems";

/**
 * The problems summary of the Fields step (DIAAT-563 T-4, S-6.7, S-6.9, templates-31): a region
 * with the warning border, the number of things to fix and one link per problem, in the API's
 * words, that selects its box and moves focus to the control that fixes it (WCAG 2.4.3; the
 * link's address is the id of that control, so it names where it goes).
 *
 * It is not a live region and not an alert, so nothing is announced when it appears with the
 * page. It takes focus (`tabIndex` -1) after a refused save, and when an upload left problems
 * (the Fields step asks for it), so a person who cannot see it lands on it.
 */
export function ProblemsSummary({
  problems,
  targetOf,
  onGo,
  summaryRef,
}: {
  problems: ProblemLink[];
  /** Where the link of a problem goes. */
  targetOf: (problem: ProblemLink) => ControlTarget;
  onGo: (problem: ProblemLink) => void;
  summaryRef?: React.Ref<HTMLDivElement>;
}) {
  if (problems.length === 0) return null;
  return (
    <div
      ref={summaryRef}
      role="region"
      aria-labelledby="template-problems"
      tabIndex={-1}
      data-slot="problems-summary"
      className="rounded-md border-[3px] border-[color:var(--bn-warning,#a35a05)] p-3 text-sm focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[color:var(--bn-focus,hsl(var(--ring)))]"
    >
      <h2 id="template-problems" className="mb-1.5 text-[15px] font-semibold">
        {problems.length} thing{problems.length === 1 ? "" : "s"} to fix before
        this can be tested or go live
      </h2>
      <ul className="list-disc pl-5">
        {problems.map((problem, index) => (
          <li key={`${index}:${problem.message}`}>
            <a
              href={`#${targetOf(problem).ids[0]}`}
              data-setting={problem.setting}
              className="underline underline-offset-2 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[color:var(--bn-focus,hsl(var(--ring)))]"
              onClick={(event) => {
                event.preventDefault();
                onGo(problem);
              }}
            >
              {problem.message}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
