import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DeleteJobButton } from "@/components/recording/jobs-table/delete-job-button";

const { toastSuccess, toastError } = vi.hoisted(() => ({
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: toastSuccess, error: toastError },
}));
vi.mock("@/lib/recording/base-path", () => ({
  apiPath: (p: string) => `http://localhost${p}`,
}));

describe("DeleteJobButton", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("opens a confirmation dialog before deleting", async () => {
    const user = userEvent.setup();
    render(
      <DeleteJobButton
        hearingId="job-1"
        caseReference="PA/1"
        onDeleted={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: /delete/i }));

    expect(await screen.findByRole("alertdialog")).toBeDefined();
    expect(screen.getByText(/permanently delete/i)).toBeDefined();
  });

  it("deletes and reports success on confirm", async () => {
    const user = userEvent.setup();
    const onDeleted = vi.fn();
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 204 });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <DeleteJobButton
        hearingId="job-1"
        caseReference="PA/1"
        onDeleted={onDeleted}
      />
    );

    await user.click(screen.getByRole("button", { name: /delete/i }));
    await user.click(screen.getByRole("button", { name: /^delete$/i }));

    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith("job-1"));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://localhost/api/hearings/job-1");
    expect(init.method).toBe("DELETE");
    expect(toastSuccess).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("reports an error and keeps the job on failure", async () => {
    const user = userEvent.setup();
    const onDeleted = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 502 })
    );

    render(
      <DeleteJobButton
        hearingId="job-1"
        caseReference="PA/1"
        onDeleted={onDeleted}
      />
    );

    await user.click(screen.getByRole("button", { name: /delete/i }));
    await user.click(screen.getByRole("button", { name: /^delete$/i }));

    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(onDeleted).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("does not let a click on the dialog overlay bubble to an ancestor handler", async () => {
    // The button renders inside a click-to-navigate table row. React replays
    // events through the component tree even across the dialog's portal, so a
    // click on the backdrop (overlay) must not reach the row's onClick.
    const user = userEvent.setup();
    const ancestorClick = vi.fn();
    render(
      <button type="button" onClick={ancestorClick}>
        <DeleteJobButton
          hearingId="job-1"
          caseReference="PA/1"
          onDeleted={vi.fn()}
        />
      </button>
    );

    await user.click(screen.getByRole("button", { name: /delete PA\/1/i }));
    const dialog = await screen.findByRole("alertdialog");
    const overlay = dialog.previousElementSibling as HTMLElement;
    expect(overlay).not.toBeNull();

    ancestorClick.mockClear();
    await user.click(overlay);

    expect(ancestorClick).not.toHaveBeenCalled();
  });

  it("does not let a click on Cancel or on the dialog itself reach the row", async () => {
    const user = userEvent.setup();
    const ancestorClick = vi.fn();
    render(
      <button type="button" onClick={ancestorClick}>
        <DeleteJobButton
          hearingId="job-1"
          caseReference="PA/1"
          onDeleted={vi.fn()}
        />
      </button>
    );

    await user.click(screen.getByRole("button", { name: /delete PA\/1/i }));
    const dialog = await screen.findByRole("alertdialog");
    ancestorClick.mockClear();
    await user.click(screen.getByText("Delete this record?"));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(ancestorClick).not.toHaveBeenCalled();
    await waitFor(() => expect(dialog.isConnected).toBe(false));
  });

  it("styles the confirm as the kit's solid danger button (AC-X13)", async () => {
    const user = userEvent.setup();
    render(
      <DeleteJobButton
        hearingId="job-1"
        caseReference="PA/1"
        onDeleted={vi.fn()}
      />
    );
    await user.click(screen.getByRole("button", { name: /delete PA\/1/i }));
    const confirm = await screen.findByRole("button", { name: /^delete$/i });
    expect(confirm.className).toContain("--bn-danger-solid");
  });

  // DIAAT-430: a hearing of several days goes with all its days.
  it("warns that every day of a hearing of several days will be deleted", async () => {
    const user = userEvent.setup();
    render(
      <DeleteJobButton
        hearingId="hearing-1"
        caseReference="PA/1"
        dayCount={3}
        onDeleted={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: /delete/i }));

    expect(await screen.findByRole("alertdialog")).toBeDefined();
    expect(
      screen.getByText(
        /permanently delete all 3 days of audio and their transcripts/i
      )
    ).toBeDefined();
  });

  it.each([
    1, 3,
  ])("says that notes and a decision saved with the hearing go too (%i days)", async (dayCount) => {
    const user = userEvent.setup();
    render(
      <DeleteJobButton
        hearingId="hearing-1"
        caseReference="PA/1"
        dayCount={dayCount}
        onDeleted={vi.fn()}
      />
    );
    await user.click(screen.getByRole("button", { name: /delete/i }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain(
      "Any notes and decision saved with this hearing are deleted too. This cannot be undone."
    );
  });

  it("keeps the one-recording wording for a one-day hearing", async () => {
    const user = userEvent.setup();
    render(
      <DeleteJobButton
        hearingId="hearing-1"
        caseReference="PA/1"
        dayCount={1}
        onDeleted={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: /delete/i }));

    expect(
      await screen.findByText(
        /permanently delete the audio file and transcript for/i
      )
    ).toBeDefined();
  });
});
