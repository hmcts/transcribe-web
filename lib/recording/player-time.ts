/** A position in a recording as a clock: 2:05, or 1:02:05 from an hour on. */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = s.toString().padStart(2, "0");
  return h > 0 ? `${h}:${m.toString().padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Seconds a key moves the position by, or null for a key that does not move it. */
export function seekTargetForKey(
  key: string,
  position: number,
  duration: number
): number | null {
  const clamp = (time: number) => Math.min(duration, Math.max(0, time));
  switch (key) {
    case "ArrowRight":
    case "ArrowUp":
      return clamp(position + 10);
    case "ArrowLeft":
    case "ArrowDown":
      return clamp(position - 10);
    case "PageUp":
      return clamp(position + 60);
    case "PageDown":
      return clamp(position - 60);
    case "Home":
      return 0;
    case "End":
      return Math.max(0, duration);
    default:
      return null;
  }
}
