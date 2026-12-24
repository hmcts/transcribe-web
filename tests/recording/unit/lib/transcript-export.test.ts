import { describe, expect, it } from "vitest";
import {
  EXPORT_FAILED,
  EXPORT_NO_TRANSCRIPT,
  EXPORT_NOT_FOUND,
  EXPORT_TIMEOUT,
  EXPORT_TOO_LARGE,
  exportFailureMessage,
  FALLBACK_EXPORT_FILE_NAME,
  fileNameFromDisposition,
} from "@/lib/recording/transcript-export";
import { API_CONTENT_DISPOSITION } from "./transcript-export-contract";

describe("fileNameFromDisposition", () => {
  it("reads the full name from filename*, not the ASCII fallback", () => {
    expect(fileNameFromDisposition(API_CONTENT_DISPOSITION)).toBe(
      "Müller-Smith 12-3 transcript.docx"
    );
  });

  it("reads a plain quoted filename when there is no filename*", () => {
    expect(
      fileNameFromDisposition(
        'attachment; filename="IA-50123-2025 transcript.docx"'
      )
    ).toBe("IA-50123-2025 transcript.docx");
  });

  it("reads an unquoted filename", () => {
    expect(
      fileNameFromDisposition("attachment; filename=transcript.docx")
    ).toBe("transcript.docx");
  });

  it("falls back to the ASCII name when filename* has a bad escape", () => {
    expect(
      fileNameFromDisposition(
        "attachment; filename*=UTF-8''bad%E0%A4%A.docx; filename=\"ok.docx\""
      )
    ).toBe("ok.docx");
  });

  it("uses the fallback name when there is no header or no name in it", () => {
    expect(fileNameFromDisposition(null)).toBe(FALLBACK_EXPORT_FILE_NAME);
    expect(fileNameFromDisposition("attachment")).toBe(
      FALLBACK_EXPORT_FILE_NAME
    );
    expect(fileNameFromDisposition('attachment; filename=""')).toBe(
      FALLBACK_EXPORT_FILE_NAME
    );
  });

  it("never gives a folder, a hidden name or a control character", () => {
    expect(
      fileNameFromDisposition(
        "attachment; filename*=UTF-8''..%2F..%2Fetc%2Fpasswd"
      )
    ).toBe("-..-etc-passwd");
    expect(
      fileNameFromDisposition("attachment; filename*=UTF-8''..hidden.docx")
    ).toBe("hidden.docx");
    expect(
      fileNameFromDisposition("attachment; filename*=UTF-8''a%0Ab.docx")
    ).toBe("ab.docx");
    expect(fileNameFromDisposition("attachment; filename*=UTF-8''%2E%2E")).toBe(
      FALLBACK_EXPORT_FILE_NAME
    );
  });
});

describe("exportFailureMessage", () => {
  it.each([
    [404, undefined, EXPORT_NOT_FOUND],
    [404, "transcript_export_off", EXPORT_NOT_FOUND],
    [403, undefined, EXPORT_NOT_FOUND],
    [409, "no_transcript", EXPORT_NO_TRANSCRIPT],
    [413, "export_too_large", EXPORT_TOO_LARGE],
    [503, "export_timeout", EXPORT_TIMEOUT],
    [409, "context_changed", EXPORT_FAILED],
    [409, undefined, EXPORT_FAILED],
    [500, undefined, EXPORT_FAILED],
    [502, undefined, EXPORT_FAILED],
    [503, undefined, EXPORT_FAILED],
  ])("%i %s -> %s", (status, code, message) => {
    expect(exportFailureMessage(status, code)).toBe(message);
  });

  it("states the spec's words for a hearing with no transcript", () => {
    expect(EXPORT_NO_TRANSCRIPT).toBe(
      "This hearing has no transcript to export yet."
    );
    expect(EXPORT_FAILED).toBe(
      "The transcript could not be exported. Try again."
    );
  });
});
