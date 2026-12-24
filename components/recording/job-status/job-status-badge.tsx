import { Badge } from "@/components/ui/badge";
import type { JobStatus } from "@/lib/recording/types";

const STATUS_CONFIG: Record<
  JobStatus,
  {
    label: string;
    variant:
      | "default"
      | "secondary"
      | "destructive"
      | "green"
      | "amber"
      | "outline";
  }
> = {
  PENDING: { label: "Pending", variant: "secondary" },
  PROCESSING: { label: "Processing…", variant: "amber" },
  COMPLETED: { label: "Completed", variant: "green" },
  FAILED: { label: "Failed", variant: "destructive" },
};

interface JobStatusBadgeProps {
  status: JobStatus;
  label?: string;
}

export function JobStatusBadge({ status, label }: JobStatusBadgeProps) {
  if (label) return <Badge variant="secondary">{label}</Badge>;
  const config = STATUS_CONFIG[status];
  return <Badge variant={config.variant}>{config.label}</Badge>;
}
