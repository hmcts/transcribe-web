import { render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-554, D2, D5, D20 (workspace-26): `/hearing/current` goes to the hearing its draft is linked
// to, and only a link that already exists. Nothing in this suite makes one except by writing the
// pointer itself, as the confirm flows of DIAAT-560 do.

const h = vi.hoisted(() => ({
  replace: vi.fn(),
  getRecord: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: h.replace }),
}));
vi.mock("@/lib/jurisdiction-session", () => ({
  getTabJurisdiction: () => "IAC",
}));
vi.mock("@/lib/hearings/records-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hearings/records-api")>()),
  getHearingRecord: h.getRecord,
}));

import { useLinkedDraftRedirect } from "@/components/workspace/use-linked-draft-redirect";
import { HearingRecordsError } from "@/lib/hearings/records-api";
import {
  forgetDraftLink,
  readDraftLink,
  rememberDraftLink,
} from "@/lib/workspace/draft-link";
import type { WorkspaceTab } from "@/lib/workspace/tabs";

const ID = "6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f";

type Props = {
  enabled?: boolean;
  settled?: boolean;
  holdsWork?: boolean;
  tab?: WorkspaceTab;
};
function Probe({
  enabled = true,
  settled = true,
  holdsWork = false,
  tab = "notes",
}: Props) {
  useLinkedDraftRedirect({ enabled, settled, holdsWork, tab });
  return null;
}

beforeEach(() => {
  h.replace.mockReset();
  h.getRecord.mockReset().mockResolvedValue({ hearing_id: ID });
  window.localStorage.clear();
});
afterEach(() => window.localStorage.clear());

describe("the redirect from /hearing/current", () => {
  it("goes to the hearing the draft is linked to, on the same tab, by replace", async () => {
    rememberDraftLink(ID, "IAC");
    render(<Probe tab="details" />);
    await waitFor(() =>
      expect(h.replace).toHaveBeenCalledWith(`/hearing/${ID}/details`)
    );
    expect(h.getRecord).toHaveBeenCalledWith(ID);
  });

  it("stays on current for a draft with no hearing yet, and asks for nothing", async () => {
    render(<Probe />);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(h.getRecord).not.toHaveBeenCalled();
    expect(h.replace).not.toHaveBeenCalled();
  });

  it("makes no link of its own: nothing is stored by looking", async () => {
    render(<Probe />);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(readDraftLink("IAC")).toBeNull();
    expect(window.localStorage.length).toBe(0);
  });

  it.each([
    ["hearing_records is off", { enabled: false }],
    ["the draft has not been looked for yet", { settled: false }],
    [
      "the page holds work (a recording, words, answers or an offered draft)",
      { holdsWork: true },
    ],
  ])("stays, and asks for nothing, while %s", async (_name, props) => {
    rememberDraftLink(ID, "IAC");
    render(<Probe {...props} />);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(h.getRecord).not.toHaveBeenCalled();
    expect(h.replace).not.toHaveBeenCalled();
  });

  it("decides once the draft has been looked for, not before", async () => {
    rememberDraftLink(ID, "IAC");
    const view = render(<Probe settled={false} />);
    expect(h.getRecord).not.toHaveBeenCalled();
    view.rerender(<Probe settled />);
    await waitFor(() => expect(h.replace).toHaveBeenCalledTimes(1));
  });

  it("does not move a page that began to hold work while the hearing was being asked for", async () => {
    rememberDraftLink(ID, "IAC");
    let answer: (value: unknown) => void = () => undefined;
    h.getRecord.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    const view = render(<Probe />);
    await waitFor(() => expect(h.getRecord).toHaveBeenCalled());
    view.rerender(<Probe holdsWork />);
    answer({ hearing_id: ID });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(h.replace).not.toHaveBeenCalled();
  });

  it("is single-use: the pointer is spent once followed, so a later brand-new draft on current stays on current", async () => {
    rememberDraftLink(ID, "IAC");
    const first = render(<Probe />);
    await waitFor(() => expect(h.replace).toHaveBeenCalledTimes(1));
    expect(readDraftLink("IAC")).toBeNull();
    first.unmount();
    // A second load of /hearing/current: the draft was deleted, nothing holds work.
    h.replace.mockClear();
    h.getRecord.mockClear();
    render(<Probe />);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(h.getRecord).not.toHaveBeenCalled();
    expect(h.replace).not.toHaveBeenCalled();
  });

  it("forgets a pointer left from an earlier draft when the page on current first holds work", async () => {
    rememberDraftLink(ID, "IAC");
    render(<Probe holdsWork />);
    await waitFor(() => expect(readDraftLink("IAC")).toBeNull());
    expect(h.getRecord).not.toHaveBeenCalled();
    expect(h.replace).not.toHaveBeenCalled();
  });

  it("keeps the pointer for a draft that has not been looked for yet", async () => {
    rememberDraftLink(ID, "IAC");
    render(<Probe settled={false} holdsWork />);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(readDraftLink("IAC")).toBe(ID);
  });

  it("forgets a link to a hearing that is not there or not the user's (404), and stays", async () => {
    rememberDraftLink(ID, "IAC");
    h.getRecord.mockRejectedValue(
      new HearingRecordsError("Hearing not found", 404)
    );
    render(<Probe />);
    await waitFor(() => expect(readDraftLink("IAC")).toBeNull());
    expect(h.replace).not.toHaveBeenCalled();
  });

  it("keeps the link and stays when the hearing could not be asked for (any other failure)", async () => {
    rememberDraftLink(ID, "IAC");
    h.getRecord.mockRejectedValue(new HearingRecordsError("Server error", 500));
    render(<Probe />);
    await waitFor(() => expect(h.getRecord).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(readDraftLink("IAC")).toBe(ID);
    expect(h.replace).not.toHaveBeenCalled();
  });

  it("asks once per load, however often it renders", async () => {
    rememberDraftLink(ID, "IAC");
    const view = render(<Probe />);
    await waitFor(() => expect(h.replace).toHaveBeenCalledTimes(1));
    view.rerender(<Probe tab="details" />);
    view.rerender(<Probe />);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(h.getRecord).toHaveBeenCalledTimes(1);
    forgetDraftLink("IAC");
  });
});
