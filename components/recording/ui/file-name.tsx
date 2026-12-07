import { cn } from "@/lib/recording/utils";

// DIAAT-459: cut in the middle, not at the end, as recordings of one case
// differ at the end of their names. The two halves are only what is seen: the
// whole name is one piece of text for screen readers.
const KEPT_END = 16;

export function FileName({
  name,
  className,
}: {
  name: string;
  className?: string;
}) {
  const characters = Array.from(name);
  if (characters.length <= KEPT_END * 2) {
    return (
      <span className={cn("truncate", className)} title={name}>
        {name}
      </span>
    );
  }
  return (
    <span className={cn("inline-flex min-w-0", className)} title={name}>
      <span className="sr-only">{name}</span>
      <span aria-hidden="true" className="truncate">
        {characters.slice(0, -KEPT_END).join("")}
      </span>
      <span aria-hidden="true" className="shrink-0">
        {characters.slice(-KEPT_END).join("")}
      </span>
    </span>
  );
}
