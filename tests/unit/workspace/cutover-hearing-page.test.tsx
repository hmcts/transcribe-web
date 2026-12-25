import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TranscriptPage from "@/app/recording/jobs/[jobId]/page";

// DIAAT-556, D18, SD-23 (workspace-23-cutover-links): `/recording/jobs/<id>` opens
// `/hearing/<id>/transcript` with `hearing_workspace` on, once, after the first flag read, and is
// the old page with it off. A flag that changes while the page is open moves nothing.

const h = vi.hoisted(() => ({
  replace: vi.fn(),
  read: false,
  workspace: false,
  fetch: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: h.replace, push: vi.fn() }),
}));
vi.mock("@/providers/runtime-flags", () => ({
  useFlagsRead: () => h.read,
  useHearingWorkspace: () => h.workspace,
}));
vi.mock("@/lib/recording/browser-fetch", () => ({
  recordingFetch: (...args: unknown[]) => h.fetch(...args),
}));
vi.mock("@/components/recording/transcript/hearing-detail-view", () => ({
  HearingDetailView: () => <p>the old hearing page</p>,
}));

async function draw(id = "abc-123") {
  const ui = await TranscriptPage({ params: Promise.resolve({ jobId: id }) });
  const view = render(ui);
  return {
    ...view,
    again: async () =>
      view.rerender(
        await TranscriptPage({
          params: Promise.resolve({ jobId: id }),
        })
      ),
  };
}

beforeEach(() => {
  h.replace.mockReset();
  h.read = true;
  h.workspace = false;
  h.fetch.mockReset().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ hearing: { id: "abc-123", days: [{}] } }),
  });
  window.history.replaceState(null, "", "/recording/jobs/abc-123");
});
afterEach(() => window.history.replaceState(null, "", "/"));

describe("/recording/jobs/<id>", () => {
  it("is the old page, loaded as before, with the flag off", async () => {
    await draw();
    expect(await screen.findByText("the old hearing page")).toBeTruthy();
    expect(h.replace).not.toHaveBeenCalled();
    expect(h.fetch).toHaveBeenCalledTimes(1);
  });

  it("goes to the workspace's transcript with the flag on, and draws and loads none of the old page", async () => {
    h.workspace = true;
    await draw();
    expect(h.replace).toHaveBeenCalledTimes(1);
    expect(h.replace).toHaveBeenCalledWith("/hearing/abc-123/transcript");
    expect(screen.queryByText("the old hearing page")).toBeNull();
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Opening the recording..."
      )
    );
    expect(h.fetch).not.toHaveBeenCalled();
  });

  it("keeps the query and the fragment of the old address", async () => {
    h.workspace = true;
    window.history.replaceState(null, "", "/recording/jobs/abc-123?day=2#top");
    await draw();
    expect(h.replace).toHaveBeenCalledWith(
      "/hearing/abc-123/transcript?day=2#top"
    );
  });

  it("shows the loading line, fetches nothing and redirects nothing until the flags have been read", async () => {
    h.read = false;
    h.workspace = true;
    const view = await draw();
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Loading the recording..."
      )
    );
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(screen.queryByText("the old hearing page")).toBeNull();
    expect(h.replace).not.toHaveBeenCalled();
    // The request writes a transcript.view audit row (parity risk 9): none before the read.
    expect(h.fetch).not.toHaveBeenCalled();

    // The first read says on: it goes, once, and the hearing is never requested.
    h.read = true;
    await view.again();
    expect(h.replace).toHaveBeenCalledTimes(1);
    await view.again();
    expect(h.replace).toHaveBeenCalledTimes(1);
    expect(h.fetch).not.toHaveBeenCalled();
  });

  it("with the flag off, requests the hearing once, and only after the first read", async () => {
    h.read = false;
    h.workspace = false;
    const view = await draw();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(h.fetch).not.toHaveBeenCalled();

    h.read = true;
    await view.again();
    expect(await screen.findByText("the old hearing page")).toBeTruthy();
    expect(h.fetch).toHaveBeenCalledTimes(1);
    await view.again();
    expect(h.fetch).toHaveBeenCalledTimes(1);
  });

  it("does not move when the flag is switched on while the page is open", async () => {
    const view = await draw();
    expect(await screen.findByText("the old hearing page")).toBeTruthy();
    h.workspace = true;
    await act(async () => view.again());
    expect(h.replace).not.toHaveBeenCalled();
    expect(screen.getByText("the old hearing page")).toBeTruthy();
  });

  it("does not bring the page back, or go again, when the flag is switched off after it redirected", async () => {
    h.workspace = true;
    const view = await draw();
    expect(h.replace).toHaveBeenCalledTimes(1);
    h.workspace = false;
    await act(async () => view.again());
    expect(h.replace).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("the old hearing page")).toBeNull();
  });

  it("rollback: with the flag off again, the next load shows the old page", async () => {
    h.workspace = true;
    const first = await draw();
    expect(h.replace).toHaveBeenCalledTimes(1);
    first.unmount();

    h.workspace = false;
    h.replace.mockReset();
    await draw();
    expect(await screen.findByText("the old hearing page")).toBeTruthy();
    expect(h.replace).not.toHaveBeenCalled();
  });

  it("a failed flag read is the old page", async () => {
    // `flagsRead` is true after a failed read, with `hearing_workspace` off.
    h.read = true;
    h.workspace = false;
    await draw();
    expect(await screen.findByText("the old hearing page")).toBeTruthy();
    expect(h.replace).not.toHaveBeenCalled();
  });
});
