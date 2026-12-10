import { z } from "zod";

const NON_EMPTY_TEXT = z.string().trim().min(1);

export function normalizeOptionalEditorText(
  value: string | null | undefined
): string | null {
  if (value == null) {
    return null;
  }
  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}

export const liveTranscriptionSubmissionResponseSchema = z.object({
  blob_path: NON_EMPTY_TEXT,
  document_blob_path: NON_EMPTY_TEXT,
  document_download_url: NON_EMPTY_TEXT,
  transcription_id: NON_EMPTY_TEXT,
  message: NON_EMPTY_TEXT,
});

export type LiveTranscriptionSubmissionResponse = z.infer<
  typeof liveTranscriptionSubmissionResponseSchema
>;

export const submissionErrorResponseSchema = z
  .object({
    error: NON_EMPTY_TEXT.optional(),
    // A string, or the API's `{code, message}` refusal.
    detail: z
      .union([NON_EMPTY_TEXT, z.object({ message: NON_EMPTY_TEXT }).loose()])
      .optional(),
  })
  .refine(
    (value) => Boolean(value.error || value.detail),
    "Expected either an error or detail message"
  )
  .transform((value) => ({
    error:
      value.error ??
      (typeof value.detail === "string"
        ? value.detail
        : value.detail?.message) ??
      "Unknown error",
  }));
