import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IndexedDBBackup, isBackupFor } from "@/lib/indexeddb-backup";

// ─── Minimal IndexedDB fake ───────────────────────────────────────────────────

function makeStore(records: Map<string, any>) {
  return {
    put: (value: any) =>
      makeRequest(undefined, () => records.set(value.id, value)),
    get: (id: string) => makeRequest(records.get(id) ?? null),
    getAll: () => makeRequest(Array.from(records.values())),
    delete: (id: string) => makeRequest(undefined, () => records.delete(id)),
    createIndex: vi.fn(),
  };
}

function makeRequest(result: any, sideEffect?: () => void) {
  const req: any = { onsuccess: null, onerror: null };
  setTimeout(() => {
    sideEffect?.();
    req.result = result;
    req.onsuccess?.({ target: req });
  }, 0);
  return req;
}

function makeDB(records: Map<string, any>) {
  const storeNames = { contains: vi.fn(() => true) };
  const store = makeStore(records);
  return {
    objectStoreNames: storeNames,
    transaction: () => ({ objectStore: () => store }),
    close: vi.fn(),
  };
}

function setupIndexedDB(records = new Map<string, any>()) {
  const db = makeDB(records);
  const openReq: any = {
    onsuccess: null,
    onerror: null,
    onupgradeneeded: null,
  };
  setTimeout(() => {
    openReq.result = db;
    openReq.onsuccess?.();
  }, 0);

  vi.stubGlobal("indexedDB", { open: vi.fn(() => openReq) });

  return { db, records };
}

function makeFailingRequest(error: { message: string } | null) {
  const req: any = { onsuccess: null, onerror: null };
  setTimeout(() => {
    req.error = error;
    req.onerror?.({ target: req });
  }, 0);
  return req;
}

function makeConnection(
  store: unknown,
  names = ["audioBackups", "audioChunks"]
) {
  const objectStore = vi.fn(() => store);
  return {
    objectStoreNames: { contains: (name: string) => names.includes(name) },
    transaction: vi.fn(() => ({ objectStore })),
    objectStore,
    close: vi.fn(),
  };
}

function openInTurn(connections: unknown[], upgrade?: unknown) {
  let opened = 0;
  const open = vi.fn(() => {
    const connection = connections[opened++];
    const req: any = { onsuccess: null, onerror: null, onupgradeneeded: null };
    setTimeout(() => {
      if (upgrade) req.onupgradeneeded?.({ target: { result: upgrade } });
      req.result = connection;
      req.onsuccess?.();
    }, 0);
    return req;
  });
  vi.stubGlobal("indexedDB", { open });
  return open;
}

function refuseToOpen(error: { message: string } | null) {
  vi.stubGlobal("indexedDB", { open: vi.fn(() => makeFailingRequest(error)) });
}

function makeUpgradingDatabase(existing: string[]) {
  const indexes = new Map<string, ReturnType<typeof vi.fn>>();
  const db = {
    objectStoreNames: { contains: (name: string) => existing.includes(name) },
    createObjectStore: vi.fn((name: string) => {
      const createIndex = vi.fn();
      indexes.set(name, createIndex);
      return { createIndex };
    }),
  };
  return { db, indexesOf: (name: string) => indexes.get(name)?.mock.calls };
}

const BACKUP = {
  id: "b1",
  blob: new Blob(["audio"]),
  fileName: "rec.webm",
  timestamp: 1_700_000_000_000,
  mimeType: "audio/webm",
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("IndexedDBBackup.generateBackupId", () => {
  it("returns a string starting with 'backup_'", () => {
    const id = IndexedDBBackup.generateBackupId();
    expect(id.startsWith("backup_")).toBe(true);
  });

  it("generates unique IDs on successive calls", () => {
    const a = IndexedDBBackup.generateBackupId();
    const b = IndexedDBBackup.generateBackupId();
    expect(a).not.toBe(b);
  });

  it("joins the time to up to nine base-36 digits of a random number", () => {
    vi.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);
    vi.spyOn(Math, "random").mockReturnValue(0.123456789);

    expect(IndexedDBBackup.generateBackupId()).toBe(
      "backup_1700000000000_4fzzzxjyl"
    );
  });
});

describe("IndexedDBBackup CRUD", () => {
  let db: IndexedDBBackup;

  beforeEach(() => {
    setupIndexedDB();
    db = new IndexedDBBackup();
  });

  it("saveAudioBackup resolves without error", async () => {
    const backup = {
      id: "b1",
      blob: new Blob(["audio"]),
      fileName: "rec.webm",
      timestamp: Date.now(),
      mimeType: "audio/webm",
    };
    await expect(db.saveAudioBackup(backup)).resolves.toBeUndefined();
  });

  it("getAudioBackup returns the saved backup", async () => {
    const records = new Map([["b1", { id: "b1", fileName: "rec.webm" }]]);
    setupIndexedDB(records);
    db = new IndexedDBBackup();
    const result = await db.getAudioBackup("b1");
    expect(result?.id).toBe("b1");
  });

  it("getAudioBackup returns null for missing id", async () => {
    setupIndexedDB(new Map());
    db = new IndexedDBBackup();
    const result = await db.getAudioBackup("missing");
    expect(result).toBeNull();
  });

  it("getAllAudioBackups returns all records", async () => {
    const records = new Map([
      ["b1", { id: "b1" }],
      ["b2", { id: "b2" }],
    ]);
    setupIndexedDB(records);
    db = new IndexedDBBackup();
    const result = await db.getAllAudioBackups();
    expect(result.length).toBe(2);
  });

  it("deleteAudioBackup resolves without error", async () => {
    const records = new Map([["b1", { id: "b1" }]]);
    setupIndexedDB(records);
    db = new IndexedDBBackup();
    await expect(db.deleteAudioBackup("b1")).resolves.toBeUndefined();
  });
});

describe("isBackupFor (DIAAT-334)", () => {
  it("offers a backup back only in the jurisdiction it was recorded in", () => {
    const recordedInET = { ...BACKUP, jurisdiction: "ET" };

    expect(isBackupFor(recordedInET, "ET")).toBe(true);
    expect(isBackupFor(recordedInET, "IAC")).toBe(false);
  });

  it("takes a backup from before jurisdictions as the IAC's", () => {
    expect(isBackupFor(BACKUP, "IAC")).toBe(true);
    expect(isBackupFor(BACKUP, "ET")).toBe(false);
  });
});

describe("IndexedDBBackup opening the database", () => {
  it("opens version 4 of AudioBackupDB once, for every operation after", async () => {
    const records = new Map<string, any>();
    const open = openInTurn([makeConnection(makeStore(records))]);
    const backups = new IndexedDBBackup();

    await backups.init();
    await backups.saveAudioBackup(BACKUP);
    await expect(backups.getAudioBackup("b1")).resolves.toBe(BACKUP);
    await expect(backups.getAllAudioBackups()).resolves.toEqual([BACKUP]);
    await backups.deleteAudioBackup("b1");

    expect(records.size).toBe(0);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith("AudioBackupDB", 4);
  });

  it("rejects with the browser's reason when it cannot be opened, and logs it", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    refuseToOpen({ message: "The connection was blocked." });

    const error = await new IndexedDBBackup().init().catch((e) => e);

    expect(error).toEqual(
      new Error("Failed to open IndexedDB: The connection was blocked.")
    );
    expect(consoleError).toHaveBeenCalledWith("[IndexedDB] Open error:", error);
  });

  it("calls the reason unknown when the browser gives none", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    refuseToOpen(null);

    await expect(new IndexedDBBackup().init()).rejects.toEqual(
      new Error("Failed to open IndexedDB: Unknown error")
    );
  });

  it("creates the backups and chunks stores, with their indexes, in a new database", async () => {
    const upgrade = makeUpgradingDatabase([]);
    openInTurn([makeConnection(makeStore(new Map()))], upgrade.db);

    await new IndexedDBBackup().init();

    expect(upgrade.db.createObjectStore.mock.calls).toEqual([
      ["audioBackups", { keyPath: "id" }],
      ["audioChunks", { keyPath: ["id", "chunkIndex"] }],
    ]);
    expect(upgrade.indexesOf("audioBackups")).toEqual([
      ["timestamp", "timestamp", { unique: false }],
    ]);
    expect(upgrade.indexesOf("audioChunks")).toEqual([
      ["id", "id", { unique: false }],
      ["timestamp", "timestamp", { unique: false }],
    ]);
  });

  it("adds only the chunks store to a database that has the backups store", async () => {
    const upgrade = makeUpgradingDatabase(["audioBackups"]);
    openInTurn([makeConnection(makeStore(new Map()))], upgrade.db);

    await new IndexedDBBackup().init();

    expect(upgrade.db.createObjectStore.mock.calls).toEqual([
      ["audioChunks", { keyPath: ["id", "chunkIndex"] }],
    ]);
  });

  it("creates no store in a database that has both", async () => {
    const upgrade = makeUpgradingDatabase(["audioBackups", "audioChunks"]);
    openInTurn([makeConnection(makeStore(new Map()))], upgrade.db);

    await new IndexedDBBackup().init();

    expect(upgrade.db.createObjectStore).not.toHaveBeenCalled();
  });
});

describe("IndexedDBBackup with a database missing the backups store", () => {
  function reopening(records: Map<string, any>) {
    const stale = makeConnection(makeStore(new Map()), ["audioChunks"]);
    const fresh = makeConnection(makeStore(records));
    const open = openInTurn([stale, fresh]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    return (mode: IDBTransactionMode) => {
      expect(warn).toHaveBeenCalledWith(
        "[IndexedDB] Object store not found, reinitializing database..."
      );
      expect(stale.close).toHaveBeenCalledTimes(1);
      expect(stale.transaction).not.toHaveBeenCalled();
      expect(open).toHaveBeenCalledTimes(2);
      expect(fresh.transaction).toHaveBeenCalledWith(["audioBackups"], mode);
      expect(fresh.objectStore).toHaveBeenCalledWith("audioBackups");
    };
  }

  it("reopens it to save the backup", async () => {
    const records = new Map<string, any>();
    const expectReopened = reopening(records);

    await new IndexedDBBackup().saveAudioBackup(BACKUP);

    expectReopened("readwrite");
    expect(records.get("b1")).toBe(BACKUP);
  });

  it("reopens it to get the backup", async () => {
    const expectReopened = reopening(new Map([["b1", BACKUP]]));

    await expect(new IndexedDBBackup().getAudioBackup("b1")).resolves.toBe(
      BACKUP
    );
    expectReopened("readonly");
  });

  it("reopens it to list the backups", async () => {
    const expectReopened = reopening(new Map([["b1", BACKUP]]));

    await expect(new IndexedDBBackup().getAllAudioBackups()).resolves.toEqual([
      BACKUP,
    ]);
    expectReopened("readonly");
  });

  it("reopens it to delete the backup", async () => {
    const records = new Map<string, any>([["b1", BACKUP]]);
    const expectReopened = reopening(records);

    await new IndexedDBBackup().deleteAudioBackup("b1");

    expectReopened("readwrite");
    expect(records.has("b1")).toBe(false);
  });
});

describe("IndexedDBBackup when a request fails", () => {
  function failing(error: { message: string } | null) {
    const fail = () => makeFailingRequest(error);
    openInTurn([
      makeConnection({ put: fail, get: fail, getAll: fail, delete: fail }),
    ]);
    return new IndexedDBBackup();
  }

  it("rejects a save", async () => {
    await expect(
      failing({ message: "The quota has been exceeded." }).saveAudioBackup(
        BACKUP
      )
    ).rejects.toEqual(new Error("Failed to save audio backup"));
  });

  it("rejects a get", async () => {
    await expect(
      failing({ message: "The transaction was aborted." }).getAudioBackup("b1")
    ).rejects.toEqual(new Error("Failed to get audio backup"));
  });

  it("rejects a listing with the browser's reason, and logs it", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    const error = await failing({ message: "The transaction was aborted." })
      .getAllAudioBackups()
      .catch((e) => e);

    expect(error).toEqual(
      new Error("Failed to get all audio backups: The transaction was aborted.")
    );
    expect(consoleError).toHaveBeenCalledWith(
      "[IndexedDB] Get all error:",
      error
    );
  });

  it("rejects a listing as for an unknown reason when the browser gives none", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(failing(null).getAllAudioBackups()).rejects.toEqual(
      new Error("Failed to get all audio backups: Unknown error")
    );
  });

  it("rejects a delete, naming the backup, and logs it", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    const error = await failing({ message: "The transaction was aborted." })
      .deleteAudioBackup("b1")
      .catch((e) => e);

    expect(error).toEqual(
      new Error("Failed to delete audio backup with id: b1")
    );
    expect(consoleError).toHaveBeenCalledWith(
      "[IndexedDB] Delete error:",
      error
    );
  });
});

describe("IndexedDBBackup when the database gives no store or request", () => {
  const OPERATIONS = [
    [
      "save",
      (backups: IndexedDBBackup) => backups.saveAudioBackup(BACKUP),
      "Failed to save audio backup",
    ],
    [
      "get",
      (backups: IndexedDBBackup) => backups.getAudioBackup("b1"),
      "Failed to get audio backup",
    ],
    [
      "listing",
      (backups: IndexedDBBackup) => backups.getAllAudioBackups(),
      "Failed to get all audio backups",
    ],
    [
      "delete",
      (backups: IndexedDBBackup) => backups.deleteAudioBackup("b1"),
      "Failed to delete audio backup",
    ],
  ] as const;

  it.each(
    OPERATIONS
  )("rejects a %s when there is no store", async (_, run, message) => {
    openInTurn([makeConnection(undefined)]);

    await expect(run(new IndexedDBBackup())).rejects.toEqual(
      new Error(message)
    );
  });

  it.each(
    OPERATIONS
  )("rejects a %s when the store makes no request", async (_, run, message) => {
    const none = () => undefined;
    openInTurn([
      makeConnection({ put: none, get: none, getAll: none, delete: none }),
    ]);

    await expect(run(new IndexedDBBackup())).rejects.toEqual(
      new Error(message)
    );
  });

  it("lists no backups when the browser returns no result", async () => {
    openInTurn([makeConnection({ getAll: () => makeRequest(undefined) })]);

    await expect(new IndexedDBBackup().getAllAudioBackups()).resolves.toEqual(
      []
    );
  });
});
