import { Badge, type BadgeProps } from "@/components/ui/badge";

/**
 * The seven hearing statuses, one badge (DIAAT-550a, D3, P:1719-1722).
 *
 * This is the vocabulary and the look only. It maps nothing from the live statuses: that
 * is the status mapping table of DIAAT-549 (`lib/hearings/status.ts`). The word is always
 * shown with a dot, never colour alone (AC-X11), and nothing pulses (AC-X12).
 */
export const STATUS_ORDER = [
  "draft",
  "transcribing",
  "review",
  "drafting",
  "ready",
  "issued",
  "attention",
] as const;

export type StatusBadgeStatus = (typeof STATUS_ORDER)[number];

export const STATUS_LABELS: Record<StatusBadgeStatus, string> = {
  draft: "Draft",
  transcribing: "Transcribing",
  review: "Needs review",
  drafting: "Drafting decision",
  ready: "Ready to issue",
  issued: "Issued",
  attention: "Needs attention",
};

export const STATUS_VARIANTS: Record<
  StatusBadgeStatus,
  NonNullable<BadgeProps["variant"]>
> = {
  draft: "neutral",
  transcribing: "blue",
  review: "amber",
  drafting: "blue",
  ready: "green",
  issued: "outline",
  attention: "red",
};

export interface StatusBadgeProps
  extends Omit<BadgeProps, "variant" | "dot" | "children"> {
  status: StatusBadgeStatus;
  /**
   * Screen-reader-only text before the word, for example `"Status: "`, so a list of badges
   * reads "Status: Draft". Not shown. Include the trailing space.
   */
  srPrefix?: string;
}

export function StatusBadge({
  status,
  as = "span",
  srPrefix,
  ...props
}: StatusBadgeProps) {
  // A value outside the seven is a typing error; never render a blank badge.
  const known = status in STATUS_LABELS;
  const key: StatusBadgeStatus = known ? status : "draft";
  return (
    <Badge
      as={as}
      variant={STATUS_VARIANTS[key]}
      dot
      data-status={key}
      {...props}
    >
      {srPrefix ? <span className="sr-only">{srPrefix}</span> : null}
      {STATUS_LABELS[key]}
    </Badge>
  );
}
