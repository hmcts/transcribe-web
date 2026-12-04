// transcribe-api's job ids. Next.js decodes a route's [jobId], so a route checks
// it before it goes into an API path.
export function isJobId(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value
  );
}
