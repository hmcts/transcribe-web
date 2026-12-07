import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ContentDisplay from "@/components/audio/upload/content-display";
import type { ContentDisplayProps } from "@/components/audio/upload/types";

function renderContent(overrides: Partial<ContentDisplayProps> = {}) {
  const props: ContentDisplayProps = {
    processingStatus: "idle",
    setProcessingStatus: vi.fn(),
    uploadError: null,
    audioBlob: null,
    startTranscription: vi.fn(),
    isUploadUrlReady: true,
    onRecordingStop: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  render(<ContentDisplay {...props} />);
  return props;
}

const discardButton = () => screen.queryByRole("button", { name: /discard/i });

describe("the upload page's content", () => {
  it("offers the upload form, and nothing to discard, before a file is chosen", () => {
    renderContent();

    expect(screen.getByText(/drag/i)).toBeTruthy();
    expect(discardButton()).toBeNull();
  });

  it("asks before discarding a chosen file, and closes once confirmed", () => {
    const { onClose } = renderContent({ audioBlob: new Blob(["audio"]) });

    fireEvent.click(discardButton() as HTMLElement);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText("Close Recorder?")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: /close and stop recording/i })
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows an upload in progress, and asks before discarding it", () => {
    const { onClose } = renderContent({
      processingStatus: { state: "uploading", progress: 40 },
    });

    expect(screen.getByLabelText("Loading")).toBeTruthy();
    fireEvent.click(discardButton() as HTMLElement);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText("Close Recorder?")).toBeTruthy();
  });

  it("closes at once while the recording is transcribing", () => {
    const { onClose } = renderContent({ processingStatus: "transcribing" });

    fireEvent.click(discardButton() as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("retries the transcription of a file whose upload failed", () => {
    const audioBlob = new Blob(["audio"]);
    const { startTranscription } = renderContent({
      audioBlob,
      uploadError: "Upload failed",
    });

    expect(screen.getByText("Error Processing Audio")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: /retry transcription/i })
    );
    expect(startTranscription).toHaveBeenCalledWith(audioBlob, null);
  });
});
