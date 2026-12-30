// These values get baked into the build
const preset: Partial<Record<string, string>> = {
  NEXT_PUBLIC_API_URL:
    process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000",
  NEXT_PUBLIC_MAX_RECORDING_MINUTES:
    process.env.NEXT_PUBLIC_MAX_RECORDING_MINUTES || "125",
  NEXT_PUBLIC_PREPOPULATE_LOCAL_TRANSCRIPT:
    process.env.NEXT_PUBLIC_PREPOPULATE_LOCAL_TRANSCRIPT || "false",
  NEXT_PUBLIC_DICTATION_ENABLED: process.env.NEXT_PUBLIC_DICTATION_ENABLED,
  // The single support contact (D21): an email address or an https link.
  // Unset means lib/support-contact.ts uses its default address.
  NEXT_PUBLIC_SUPPORT_CONTACT: process.env.NEXT_PUBLIC_SUPPORT_CONTACT,
  // The redesign (DIAAT-547): the deploy-time default of the one redesign switch, off unless "true"
  // (lib/flags/redesign-flags.ts). The nine page flags follow it and have no variable of their own.
  // Literal references, so `next dev` inlines them too.
  NEXT_PUBLIC_REDESIGN: process.env.NEXT_PUBLIC_REDESIGN,
  // The seven flags that each need a sign-off (D1, D8, D30/D38, D32, D33, D34): off unless "true", and each
  // is on only while NEXT_PUBLIC_REDESIGN is "true" too.
  NEXT_PUBLIC_UNION_ROLES: process.env.NEXT_PUBLIC_UNION_ROLES,
  NEXT_PUBLIC_DECISION_TAB: process.env.NEXT_PUBLIC_DECISION_TAB,
  NEXT_PUBLIC_HEARING_RECORDS: process.env.NEXT_PUBLIC_HEARING_RECORDS,
  NEXT_PUBLIC_TRANSCRIPT_EXPORT: process.env.NEXT_PUBLIC_TRANSCRIPT_EXPORT,
  NEXT_PUBLIC_TEMPLATE_VERSIONING: process.env.NEXT_PUBLIC_TEMPLATE_VERSIONING,
  // Live translation's deploy-time default; the runtime flag `live_translation` decides once read.
  NEXT_PUBLIC_LIVE_TRANSLATION: process.env.NEXT_PUBLIC_LIVE_TRANSLATION,
  // Local development only: the translation service's WebSocket on its own port.
  // Unset, the page connects to this origin's /translation/ws (Caddy).
  NEXT_PUBLIC_TRANSLATION_WS_URL: process.env.NEXT_PUBLIC_TRANSLATION_WS_URL,
  // Local development only: sign in as a seeded persona (see isDevLoginMode).
  NEXT_PUBLIC_DEV_LOGIN: process.env.NEXT_PUBLIC_DEV_LOGIN,
  // Live dictation health and autosave (DIAAT-297, DIAAT-296). Next.js inlines
  // only literal process.env.NEXT_PUBLIC_* references into browser code, so
  // without these a value set in .env would not reach the browser outside
  // start.js (e.g. `next dev`). Unset means the caller's own default.
  NEXT_PUBLIC_NO_SPEECH_WARNING_SECONDS:
    process.env.NEXT_PUBLIC_NO_SPEECH_WARNING_SECONDS,
  NEXT_PUBLIC_SPEECH_COLLAPSE_THRESHOLD:
    process.env.NEXT_PUBLIC_SPEECH_COLLAPSE_THRESHOLD,
  NEXT_PUBLIC_SPEECH_COLLAPSE_WINDOW_SECONDS:
    process.env.NEXT_PUBLIC_SPEECH_COLLAPSE_WINDOW_SECONDS,
  NEXT_PUBLIC_AUTOSAVE_FAILURE_ALERT_THRESHOLD:
    process.env.NEXT_PUBLIC_AUTOSAVE_FAILURE_ALERT_THRESHOLD,
  NEXT_PUBLIC_LIVE_DRAFT_EXPIRY_WARNING_AFTER_HOURS:
    process.env.NEXT_PUBLIC_LIVE_DRAFT_EXPIRY_WARNING_AFTER_HOURS,
};

export function getEnv(key: `NEXT_PUBLIC_${string}`): string | undefined {
  if (
    typeof window !== "undefined" &&
    (window as any).__ENV?.[key] !== undefined
  ) {
    return (window as any).__ENV[key];
  } else if (process.env[key] !== undefined) {
    return process.env[key];
  } else if (preset[key] !== undefined) {
    return preset[key];
  } else {
    return undefined;
  }
}
