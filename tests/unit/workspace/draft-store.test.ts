import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveDraftError } from "@/lib/live-draft-errors";

// DIAAT-554, D30, DIAAT-558, DIAAT-559 (workspace-26): the two places the dictation workspace keeps
// the judge's work. The live draft's own API is tested in live-draft-api.test.ts; here the seam
// calls it, and a hearing's store fails as the live draft does (so autosave's retry and alerts hold).

const h = vi.hoisted(() => ({
  getLiveDraft: vi.fn(),
  putLiveDraft: vi.fn(),
  deleteLiveDraft: vi.fn(),
}));
vi.mock("@/lib/auth-utils", () => ({
  getAuthToken: vi.fn().mockResolvedValue("tok"),
}));
vi.mock("@/lib/jurisdiction-session", () => ({
  jurisdictionHeaders: () => ({ "X-Jurisdiction": "IAC" }),
}));
vi.mock("@/lib/live-draft-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/live-draft-api")>()),
  getLiveDraft: h.getLiveDraft,
  putLiveDraft: h.putLiveDraft,
  deleteLiveDraft: h.deleteLiveDraft,
}));

import {
  hearingWorkspaceStore,
  liveDraftStore,
} from "@/lib/workspace/draft-store";

const ID = "6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f";
const TRANSCRIPT = {
  background: [{ speaker: "J", text: "hello", timestamp: 1 }],
} as never;
const FORM = { notes: "<p>n</p>" } as never;

const mockFetch = vi.fn();
beforeEach(() => {
  vi.stubGlobal("fetch", mockFetch);
});
afterEach(() => {
  mockFetch.mockReset();
  vi.unstubAllGlobals();
});

function reply(
  status: number,
  body: unknown = null,
  contentType = "application/json"
) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => contentType },
    json: async () => body,
  };
}

const NOTHING_SAVED = () =>
  reply(404, { detail: { code: "no_workspace", message: "none" } });

describe("liveDraftStore", () => {
  it("reads, writes and deletes the user's live draft through the live-draft API", async () => {
    h.getLiveDraft.mockResolvedValue({
      transcript: {},
      form_data: {},
      saved_at: "t",
    });
    h.putLiveDraft.mockResolvedValue(undefined);
    h.deleteLiveDraft.mockResolvedValue(undefined);
    expect(liveDraftStore.kind).toBe("live");
    await expect(liveDraftStore.get()).resolves.toMatchObject({
      saved_at: "t",
    });
    await liveDraftStore.put(TRANSCRIPT, FORM);
    await liveDraftStore.delete();
    expect(h.getLiveDraft).toHaveBeenCalledWith();
    expect(h.putLiveDraft).toHaveBeenCalledWith(TRANSCRIPT, FORM);
    expect(h.deleteLiveDraft).toHaveBeenCalledWith();
  });
});

describe("hearingWorkspaceStore", () => {
  const store = hearingWorkspaceStore(ID);

  it("is a hearing's own store", () => {
    expect(store.kind).toBe("hearing");
  });

  it("reads the hearing's saved work from its workspace route, with the tab's jurisdiction", async () => {
    mockFetch.mockResolvedValueOnce(
      reply(200, {
        hearing_id: ID,
        transcript: { background: [] },
        form_data: { notes: "<p>x</p>" },
        revision: 3,
        saved_at: "2026-12-20T10:00:00Z",
      })
    );
    const saved = await store.get();
    expect(saved).toEqual({
      transcript: { background: [] },
      form_data: { notes: "<p>x</p>" },
      saved_at: "2026-12-20T10:00:00Z",
      revision: 3,
    });
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe(`/api/hearing-records/${ID}/workspace`);
    expect(init.headers["X-Jurisdiction"]).toBe("IAC");
    expect(init.headers.Authorization).toBe("Bearer tok");
  });

  it("does not save a template the page started by itself, and does save an answer to it", async () => {
    const own = hearingWorkspaceStore(ID);
    const template = { id: "t1", revision: "r1", values: {} };
    mockFetch.mockResolvedValueOnce(
      reply(200, { transcript: TRANSCRIPT, form_data: FORM, saved_at: "x" })
    );
    await own.get();
    await own.put(TRANSCRIPT, { notes: "<p>n</p>", template } as never);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    mockFetch.mockResolvedValue(reply(200, { revision: 2 }));
    const answered = { ...template, values: { Reference: "PA/1" } };
    await own.put(TRANSCRIPT, {
      notes: "<p>n</p>",
      template: answered,
    } as never);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    // The judge clears it again: that is a change to what is held.
    await own.put(TRANSCRIPT, { notes: "<p>n</p>", template } as never);
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it("is null for a hearing with nothing saved yet (the API's no_workspace)", async () => {
    mockFetch.mockResolvedValueOnce(
      reply(404, { detail: { code: "no_workspace", message: "none" } })
    );
    await expect(store.get()).resolves.toBeNull();
  });

  it("is an error, never null, for a 404 that is not no_workspace (the switch is off) or any other failure", async () => {
    mockFetch.mockResolvedValueOnce(
      reply(404, { detail: { code: "hearing_records_off", message: "off" } })
    );
    await expect(store.get()).rejects.toMatchObject({
      kind: "server",
      status: 404,
    });
    mockFetch.mockResolvedValueOnce(reply(401));
    await expect(store.get()).rejects.toMatchObject({
      kind: "auth",
      status: 401,
    });
    mockFetch.mockResolvedValueOnce(reply(500));
    await expect(store.get()).rejects.toMatchObject({
      kind: "server",
      status: 500,
    });
    mockFetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(store.get()).rejects.toBeInstanceOf(LiveDraftError);
  });

  it("saves the transcript and form data as octet-stream JSON; the first save looks again for another window's and names no revision", async () => {
    const store = hearingWorkspaceStore(ID);
    mockFetch.mockResolvedValueOnce(NOTHING_SAVED());
    mockFetch.mockResolvedValueOnce(reply(200, { revision: 0, saved_at: "t" }));
    await store.put(TRANSCRIPT, FORM);
    expect(mockFetch.mock.calls[0][1].method).toBeUndefined();
    const [url, init] = mockFetch.mock.calls[1];
    expect(url).toBe(`/api/hearing-records/${ID}/workspace`);
    expect(init.method).toBe("PUT");
    expect(init.headers["Content-Type"]).toBe("application/octet-stream");
    expect(JSON.parse(init.body)).toEqual({
      transcript: TRANSCRIPT,
      form_data: FORM,
    });
  });

  it("fails a save as a classified live-draft error, so the autosave's retry and alerts apply", async () => {
    const store = hearingWorkspaceStore(ID);
    mockFetch.mockImplementation(async (_url, init) =>
      init.method === "PUT" ? (answers.shift() ?? reply(500)) : NOTHING_SAVED()
    );
    const answers = [reply(403, null, "text/html"), reply(401)];
    await expect(store.put(TRANSCRIPT, FORM)).rejects.toMatchObject({
      kind: "server",
      status: 403,
    });
    await expect(store.put(TRANSCRIPT, FORM)).rejects.toMatchObject({
      kind: "auth",
    });
    // Refused as changed elsewhere every time it is tried: given to the autosave's own retry.
    answers.push(reply(409), reply(409), reply(409));
    await expect(store.put(TRANSCRIPT, FORM)).rejects.toMatchObject({
      kind: "server",
      status: 409,
    });
    expect(answers).toEqual([]);
  });

  it("clears the hearing's saved work; nothing saved (404) is not a failure", async () => {
    mockFetch.mockResolvedValueOnce(reply(204));
    await expect(store.delete()).resolves.toBeUndefined();
    expect(mockFetch.mock.calls[0][1].method).toBe("DELETE");
    mockFetch.mockResolvedValueOnce(reply(404));
    await expect(store.delete()).resolves.toBeUndefined();
    mockFetch.mockResolvedValueOnce(reply(500));
    await expect(store.delete()).rejects.toMatchObject({
      kind: "server",
      status: 500,
    });
  });

  describe("does not write what the hearing already holds", () => {
    const answers = {
      template: { id: "t1", values: { A: "1" }, revision: "r1" },
    } as unknown as typeof FORM;
    /** The same work with its keys in another order, as the API's JSON column gives them back. */
    const stored = {
      hearing_id: ID,
      transcript: TRANSCRIPT,
      form_data: { template: { revision: "r1", values: { A: "1" }, id: "t1" } },
      revision: 3,
      saved_at: "t",
    };
    const saves = () =>
      mockFetch.mock.calls.filter(([, init]) => init.method === "PUT").length;

    it("after opening it, until something changes", async () => {
      const opened = hearingWorkspaceStore(ID);
      mockFetch.mockResolvedValueOnce(reply(200, stored));
      await opened.get();
      await opened.put(TRANSCRIPT, answers);
      expect(saves()).toBe(0);
      mockFetch.mockResolvedValue(reply(200, { revision: 4, saved_at: "t" }));
      await opened.put(TRANSCRIPT, FORM);
      expect(saves()).toBe(1);
      await opened.put(TRANSCRIPT, FORM);
      expect(saves()).toBe(1);
      // Back to what it was when opened: that is a change from what is held now.
      await opened.put(TRANSCRIPT, answers);
      expect(saves()).toBe(2);
    });

    it("but writes it after a save that failed, and after the work was cleared", async () => {
      const opened = hearingWorkspaceStore(ID);
      mockFetch.mockResolvedValueOnce(reply(200, stored));
      await opened.get();
      mockFetch.mockResolvedValueOnce(reply(500));
      await expect(opened.put(TRANSCRIPT, FORM)).rejects.toBeInstanceOf(
        LiveDraftError
      );
      mockFetch.mockResolvedValue(reply(200, { revision: 4, saved_at: "t" }));
      await opened.put(TRANSCRIPT, answers);
      expect(saves()).toBe(2);
      mockFetch.mockResolvedValueOnce(reply(204));
      await opened.delete();
      mockFetch.mockResolvedValueOnce(NOTHING_SAVED());
      await opened.put(TRANSCRIPT, answers);
      expect(saves()).toBe(3);
    });

    it("and writes the first work of a hearing that has none", async () => {
      const opened = hearingWorkspaceStore(ID);
      mockFetch.mockResolvedValueOnce(
        reply(404, { detail: { code: "no_workspace", message: "none" } })
      );
      await opened.get();
      mockFetch.mockResolvedValueOnce(NOTHING_SAVED());
      mockFetch.mockResolvedValueOnce(reply(200, { revision: 0 }));
      await opened.put(TRANSCRIPT, FORM);
      expect(saves()).toBe(1);
    });
  });

  describe("one hearing open in two windows", () => {
    type Work = { transcript: unknown; form_data: Record<string, unknown> };
    let row: (Work & { revision: number }) | null;
    let loseTheAnswer: boolean;
    let puts: number;
    const answer = (values: Record<string, string>, notes = "") =>
      ({ notes, template: { id: "t1", values } }) as never;
    const said = (text: string) => [{ speaker: "J", text, timestamp: 1 }];
    const stored = () =>
      row?.form_data as {
        notes?: string;
        template?: { id: string; values: unknown };
      };

    beforeEach(() => {
      row = null;
      loseTheAnswer = false;
      puts = 0;
      // The API's own rule: a save that names a revision is written only over that revision.
      mockFetch.mockImplementation(async (_url, init) => {
        if (init.method === "DELETE") {
          row = null;
          return reply(204);
        }
        if (init.method !== "PUT") {
          return row ? reply(200, { ...row, saved_at: "t" }) : NOTHING_SAVED();
        }
        puts += 1;
        const { base_revision, ...work } = JSON.parse(init.body);
        if (base_revision !== undefined && base_revision !== row?.revision) {
          return reply(409, { detail: { code: "workspace_changed" } });
        }
        row = { ...work, revision: row ? row.revision + 1 : 0 };
        if (loseTheAnswer) {
          loseTheAnswer = false;
          throw new TypeError("Failed to fetch");
        }
        return reply(200, { revision: row?.revision, saved_at: "t" });
      });
    });

    async function twoWindows() {
      const told = [vi.fn(), vi.fn()];
      const windows = told.map((tell) => hearingWorkspaceStore(ID, tell));
      for (const w of windows) await w.get();
      return { a: windows[0], b: windows[1], told };
    }

    it("keeps the answers a decision restore stored, once the page shows them, and says nothing (DIAAT-543)", async () => {
      const told = vi.fn();
      const page = hearingWorkspaceStore(ID, told);
      await page.get();
      await page.put(
        {} as never,
        answer({ Party1: "B Jones", Ref: "R" }, "<p>n</p>")
      );
      // The restore writes the version's answers on the server (a new revision), then the page shows
      // them in Details (`applyStoredAnswers`) and its autosave writes what it holds.
      if (!row) throw new Error("no row");
      row = {
        ...row,
        form_data: answer({ Party1: "A Smith", Ref: "R" }, "<p>n</p>"),
        revision: row.revision + 1,
      };
      await page.put(
        {} as never,
        answer({ Party1: "A Smith", Ref: "R" }, "<p>n</p>")
      );
      expect(stored().template?.values).toEqual({
        Party1: "A Smith",
        Ref: "R",
      });
      expect(stored().notes).toBe("<p>n</p>");
      expect(told).not.toHaveBeenCalled();
    });

    it("takes a restore's stored answers as its own baseline, so an answer another window changed since is kept", async () => {
      const page = hearingWorkspaceStore(ID);
      await page.get();
      await page.put({} as never, answer({ Party1: "B Jones", Ref: "R" }));
      if (!row) throw new Error("no row");
      // The restore stores the version's answers; then another window changes Party1 again.
      row = {
        ...row,
        form_data: answer({ Party1: "C Brown", Ref: "R" }),
        revision: row.revision + 2,
      };
      // The page shows the restored answers (A Smith), which the server had stored already.
      page.adoptAnswers?.({ Party1: "A Smith" });
      await page.put({} as never, answer({ Party1: "A Smith", Ref: "R" }));

      expect(stored().template?.values).toEqual({
        Party1: "C Brown",
        Ref: "R",
      });
    });

    it("keeps what each answered, from the very first save, and says so once", async () => {
      const { a, b, told } = await twoWindows();
      await a.put({} as never, answer({ Reference: "R", Name: "Ms A" }));
      await b.put(
        {} as never,
        answer({ Reference: "R", Name: "", Rep: "Mr B" })
      );
      expect(stored().template?.values).toEqual({
        Reference: "R",
        Name: "Ms A",
        Rep: "Mr B",
      });
      expect(told[1]).toHaveBeenCalledTimes(1);
      // The next save of the same page still does not take the other's answer away.
      await b.put(
        {} as never,
        answer({ Reference: "R", Name: "", Rep: "Mr B K" })
      );
      expect(stored().template?.values).toEqual({
        Reference: "R",
        Name: "Ms A",
        Rep: "Mr B K",
      });
      expect(told[1]).toHaveBeenCalledTimes(1);
      expect(told[0]).not.toHaveBeenCalled();
    });

    it("keeps the sections each dictated, and the notes one wrote", async () => {
      row = {
        transcript: { "box:Background": said("one") },
        form_data: { notes: "<p>n</p>" },
        revision: 5,
      };
      const { a, b } = await twoWindows();
      await a.put(
        { "box:Background": said("one"), "box:Evidence": said("two") } as never,
        { notes: "<p>n</p>" } as never
      );
      await b.put(
        { "box:Background": said("one more") } as never,
        { notes: "<p>new</p>" } as never
      );
      expect(row?.transcript).toEqual({
        "box:Background": said("one more"),
        "box:Evidence": said("two"),
      });
      expect(stored().notes).toBe("<p>new</p>");
    });

    it("gives a part both changed to the last to save, and keeps an answer taken away", async () => {
      row = {
        transcript: {},
        form_data: answer({ Name: "Old", Rep: "X" }),
        revision: 1,
      };
      const { a, b } = await twoWindows();
      await a.put({} as never, answer({ Name: "First", Rep: "X" }));
      await b.put({} as never, answer({ Name: "Second" }));
      expect(stored().template?.values).toEqual({ Name: "Second" });
    });

    it("never puts one template's answers under another", async () => {
      row = { transcript: {}, form_data: answer({ Name: "Old" }), revision: 1 };
      const { a, b } = await twoWindows();
      await a.put({} as never, answer({ Name: "First" }));
      await b.put(
        {} as never,
        { notes: "", template: { id: "t2", values: { Issue: "Y" } } } as never
      );
      expect(stored().template).toEqual({ id: "t2", values: { Issue: "Y" } });
    });

    it("does not take its own save, whose answer was lost, for another window's", async () => {
      row = { transcript: {}, form_data: answer({ Name: "Old" }), revision: 1 };
      const { a, told } = await twoWindows();
      loseTheAnswer = true;
      await expect(
        a.put({} as never, answer({ Name: "Typed" }))
      ).rejects.toBeInstanceOf(LiveDraftError);
      expect(stored().template?.values).toEqual({ Name: "Typed" });
      // The judge puts it back before the retry: what is on the page is what is stored.
      await a.put({} as never, answer({ Name: "Old" }));
      expect(stored().template?.values).toEqual({ Name: "Old" });
      expect(told[0]).not.toHaveBeenCalled();
    });

    it("saves the whole page after the other window cleared the hearing", async () => {
      row = { transcript: {}, form_data: answer({ Name: "Old" }), revision: 1 };
      const { a, b } = await twoWindows();
      await a.delete();
      await b.put({} as never, answer({ Name: "Old", Rep: "New" }));
      expect(stored().template?.values).toEqual({ Name: "Old", Rep: "New" });
    });

    it("costs one window working alone nothing more than its saves", async () => {
      row = { transcript: {}, form_data: answer({ Name: "Old" }), revision: 1 };
      const alone = hearingWorkspaceStore(ID);
      await alone.get();
      for (const name of ["A", "B", "C"]) {
        await alone.put({} as never, answer({ Name: name }));
      }
      expect(puts).toBe(3);
      expect(mockFetch).toHaveBeenCalledTimes(4);
    });
  });

  it("names the hearing in the path, encoded", async () => {
    mockFetch.mockResolvedValueOnce(reply(204));
    await hearingWorkspaceStore("a b/c").delete();
    expect(mockFetch.mock.calls[0][0]).toBe(
      "/api/hearing-records/a%20b%2Fc/workspace"
    );
  });
});
