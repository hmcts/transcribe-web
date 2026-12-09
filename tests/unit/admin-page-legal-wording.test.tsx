import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import AdminPage from "@/app/admin/page";
import type {
  AnonymityStatus,
  DocumentContent,
  HearingType,
  LegalFramework,
} from "@/lib/admin-api";
import { apiClient } from "@/lib/api-client";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import { prepareForJurisdictionSwitch } from "@/lib/jurisdiction-switch";
import { ME } from "../access-helpers";
import { DT } from "../jurisdiction-helpers";

// DIAAT-342, DIAAT-415: adding, editing and deleting the legal wording of the
// jurisdiction the admin tab works in.

vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(
    () => ME.legalTextManager
  )
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => jurisdictionContextValue(DT, [DT]),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
// The formatted text editor has its own tests (admin-editor.test.tsx). A text box
// stands in for it, reporting what is typed as the editor reports its markdown.
vi.mock("@/components/editor/admin-editor", () => ({
  AdminEditor: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (markdown: string) => void;
  }) => (
    <textarea
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));

import { toast } from "sonner";

const request = vi.mocked(apiClient.request);

// The sidebar asks whether the screen is a phone's.
beforeAll(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});
afterAll(() => {
  vi.unstubAllGlobals();
});

const hearingType = (id: string, title: string): HearingType => ({
  id,
  title,
  hearing_title: `${title} hearing`,
  hearing_description: `${title} description`,
});
const framework = (
  id: string,
  title: string,
  issues: string[] = []
): LegalFramework => ({ id, title, rank: 1, content: `${title} text`, issues });
const status = (id: string, title: string): AnonymityStatus => ({
  id,
  title,
  content: `${title} content`,
  identifier: `${id}_ref`,
  header: `${title} header`,
  order_header: `${title} order header`,
  order_text: `${title} order text`,
});
const wording = (over: Partial<DocumentContent> = {}): DocumentContent => ({
  jurisdiction: { code: "DT", name: "Decision Tribunal" },
  has_legal_wording: true,
  hearing_types: [hearingType("face_to_face", "Face to face")],
  legal_frameworks: [framework("credibility", "Credibility")],
  anonymity: { statuses: [status("granted", "Granted")] },
  ...over,
});

function changed<T extends { id: string }>(
  items: T[],
  method: string,
  id: string,
  sent: T
): T[] {
  if (method === "POST") return [...items, sent];
  if (method === "PUT")
    return items.map((item) => (item.id === id ? sent : item));
  return items.filter((item) => item.id !== id);
}

function serve(initial: DocumentContent) {
  let stored = initial;
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit) => {
      const method = options?.method ?? "GET";
      if (endpoint === "/admin/document-content") {
        return { data: stored, status: 200 };
      }
      const [, route, id = ""] =
        /^\/admin\/document-content\/([a-z-]+)(?:\/(\w+))?$/.exec(endpoint) ??
        [];
      const sent = options?.body ? JSON.parse(String(options.body)) : null;
      if (route === "hearing-types") {
        stored = {
          ...stored,
          hearing_types: changed(stored.hearing_types, method, id, sent),
        };
      } else if (route === "legal-frameworks") {
        stored = {
          ...stored,
          legal_frameworks: changed(stored.legal_frameworks, method, id, sent),
        };
      } else if (route === "anonymity-statuses") {
        stored = {
          ...stored,
          anonymity: {
            statuses: changed(stored.anonymity.statuses, method, id, sent),
          },
        };
      } else {
        throw new Error(`Unexpected ${method} ${endpoint}`);
      }
      return { data: sent, status: 200 };
    }
  );
}

function refuse(method: string, error: string, status: number) {
  const served = request.getMockImplementation() as typeof apiClient.request;
  request.mockImplementation(async (endpoint, options) =>
    options?.method === method ? { error, status } : served(endpoint, options)
  );
}

function holdUntilReleased(method: string) {
  const served = request.getMockImplementation() as typeof apiClient.request;
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  request.mockImplementation(async (endpoint, options) => {
    if (options?.method === method) await held;
    return served(endpoint, options);
  });
  return () => release();
}

const sentTo = (method: string) =>
  request.mock.calls
    .filter(([, options]) => options?.method === method)
    .map(([endpoint, options]) => [
      endpoint,
      JSON.parse(String(options?.body)),
    ]);

// The editors' labels are not tied to their fields: a field is found in its label's row.
function field(label: string, role = "textbox") {
  const row = screen.getByText(label, { selector: "label" })
    .parentElement as HTMLElement;
  return within(row).getByRole(role) as HTMLInputElement;
}

const issueBoxes = () =>
  within(
    screen.getByText("Issues / Questions", { selector: "label" })
      .parentElement as HTMLElement
  )
    .queryAllByRole("textbox")
    .filter((box): box is HTMLTextAreaElement => box.tagName === "TEXTAREA");

const issues = () => issueBoxes().map((box) => box.value);

const editorTitle = () => screen.getByRole("heading", { level: 1 }).textContent;

const saveButton = () =>
  screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;

beforeEach(() => {
  request.mockReset();
});

describe("Admin area: what the legal wording tab opens on", () => {
  it("opens on the first anonymity status when there is no hearing type or legal framework", async () => {
    serve(
      wording({
        has_legal_wording: false,
        hearing_types: [],
        legal_frameworks: [],
        anonymity: {
          statuses: [
            status("granted", "Granted"),
            status("refused", "Refused"),
          ],
        },
      })
    );
    render(<AdminPage />);

    expect(
      await screen.findByRole("heading", { level: 1, name: "Granted" })
    ).toBeTruthy();
    expect(field("Header").value).toBe("Granted header");
  });

  it("opens on nothing, and asks for a choice, when a jurisdiction on its own templates has no legal framework", async () => {
    serve(wording({ decision_template: false, legal_frameworks: [] }));
    render(<AdminPage />);

    expect(
      await screen.findByRole("heading", { name: "Select an item" })
    ).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });

  it("opens on nothing when there is nothing to edit", async () => {
    serve(
      wording({
        has_legal_wording: false,
        hearing_types: [],
        legal_frameworks: [],
        anonymity: { statuses: [] },
      })
    );
    render(<AdminPage />);

    expect(
      await screen.findByRole("heading", { name: "Select an item" })
    ).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });
});

describe("Admin area: adding a hearing type", () => {
  async function startNewHearingType() {
    serve(wording());
    const user = userEvent.setup();
    render(<AdminPage />);
    await user.click(
      await screen.findByRole("button", { name: "Add hearing type" })
    );
    expect(editorTitle()).toBe("New Hearing Type");
    return user;
  }

  it("refuses a new hearing type without both an ID and a title, and sends nothing", async () => {
    const user = await startNewHearingType();
    request.mockClear();

    await user.click(saveButton());
    await user.type(field("ID"), "remote");
    await user.click(saveButton());
    await user.clear(field("ID"));
    await user.type(field("Title"), "Remote");
    await user.click(saveButton());

    expect(vi.mocked(toast.error).mock.calls).toEqual([
      ["ID and Title are required"],
      ["ID and Title are required"],
      ["ID and Title are required"],
    ]);
    expect(request).not.toHaveBeenCalled();
    expect(editorTitle()).toBe("New Hearing Type");
  });

  it("creates the hearing type that was entered, then edits it as saved", async () => {
    const user = await startNewHearingType();

    await user.type(field("ID"), "remote_hearing");
    await user.type(field("Title"), "Remote hearing");
    await user.type(field("Hearing Title"), "Hearing by video");
    await user.type(field("Hearing Description"), "Held by video link");
    await user.click(saveButton());

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Created "Remote hearing"')
    );
    expect(sentTo("POST")).toEqual([
      [
        "/admin/document-content/hearing-types",
        {
          id: "remote_hearing",
          title: "Remote hearing",
          hearing_title: "Hearing by video",
          hearing_description: "Held by video link",
        },
      ],
    ]);
    await waitFor(() => expect(editorTitle()).toBe("Remote hearing"));
    expect(screen.queryByText("ID", { selector: "label" })).toBeNull();
    expect(screen.getByRole("button", { name: "Delete" })).toBeTruthy();
    expect(field("Hearing Title").value).toBe("Hearing by video");
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
  });

  it("says why a new hearing type was refused, and keeps what was entered", async () => {
    const user = await startNewHearingType();
    refuse("POST", "A hearing type with that ID already exists.", 409);

    await user.type(field("ID"), "face_to_face");
    await user.type(field("Title"), "Face to face again");
    await user.type(field("Hearing Title"), "Hearing");
    await user.type(field("Hearing Description"), "In person");
    await user.click(saveButton());

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "A hearing type with that ID already exists."
      )
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(editorTitle()).toBe("New Hearing Type");
    expect(field("ID").value).toBe("face_to_face");
    expect(saveButton().disabled).toBe(false);
  });

  it("stops a switch of jurisdiction only once something is entered", async () => {
    const user = await startNewHearingType();
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();

    await user.type(field("Hearing Title"), "Hearing");

    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "unsaved_changes",
    });
  });
});

describe("Admin area: editing a hearing type", () => {
  it("saves the description written in the formatted text editor", async () => {
    serve(wording());
    const user = userEvent.setup();
    render(<AdminPage />);
    const description = await screen.findByDisplayValue(
      "Face to face description"
    );

    await user.clear(description);
    await user.type(description, "Both parties attend in person");
    await user.click(saveButton());

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Saved "Face to face"')
    );
    expect(sentTo("PUT")).toEqual([
      [
        "/admin/document-content/hearing-types/face_to_face",
        {
          ...hearingType("face_to_face", "Face to face"),
          hearing_description: "Both parties attend in person",
        },
      ],
    ]);
  });
});

describe("Admin area: adding a legal framework", () => {
  async function startNewFramework() {
    serve(wording());
    const user = userEvent.setup();
    render(<AdminPage />);
    await user.click(
      await screen.findByRole("button", { name: "Add framework" })
    );
    expect(editorTitle()).toBe("New Legal Framework");
    return user;
  }

  it("refuses a new legal framework without both an ID and a title, and sends nothing", async () => {
    const user = await startNewFramework();
    request.mockClear();

    await user.click(saveButton());
    await user.type(field("Title"), "Fairness");
    await user.click(saveButton());
    await user.clear(field("Title"));
    await user.type(field("ID"), "fairness");
    await user.click(saveButton());

    expect(vi.mocked(toast.error).mock.calls).toEqual([
      ["ID and Title are required"],
      ["ID and Title are required"],
      ["ID and Title are required"],
    ]);
    expect(request).not.toHaveBeenCalled();
  });

  it("creates the legal framework that was entered, with its rank, text and issues, then edits it as saved", async () => {
    const user = await startNewFramework();

    await user.type(field("ID"), "fairness");
    await user.type(field("Title"), "Fairness");
    fireEvent.change(field("Rank", "spinbutton"), { target: { value: "3" } });
    await user.type(field("Content"), "The hearing must be fair.");
    await user.type(screen.getByLabelText("New issue"), "Was it fair?{Enter}");
    await user.click(saveButton());

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Created "Fairness"')
    );
    expect(sentTo("POST")).toEqual([
      [
        "/admin/document-content/legal-frameworks",
        {
          id: "fairness",
          title: "Fairness",
          rank: 3,
          content: "The hearing must be fair.",
          issues: ["Was it fair?"],
        },
      ],
    ]);
    await waitFor(() => expect(editorTitle()).toBe("Fairness"));
    expect(screen.queryByText("Rank", { selector: "label" })).toBeNull();
    expect(issues()).toEqual(["Was it fair?"]);
  });

  it("takes the rank as a whole number, and as 1 when it is left empty", async () => {
    await startNewFramework();
    const rank = field("Rank", "spinbutton");
    expect(rank.value).toBe("1");

    fireEvent.change(rank, { target: { value: "4.7" } });
    expect(rank.value).toBe("4");

    fireEvent.change(rank, { target: { value: "" } });
    expect(rank.value).toBe("1");
  });

  it("stops a switch of jurisdiction only once something is entered", async () => {
    const user = await startNewFramework();
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();

    await user.type(field("Content"), "Text");

    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "unsaved_changes",
    });
  });
});

describe("Admin area: a legal framework's issues", () => {
  async function openFramework(issueList: string[] = []) {
    serve(
      wording({
        legal_frameworks: [framework("credibility", "Credibility", issueList)],
      })
    );
    const user = userEvent.setup();
    render(<AdminPage />);
    await user.click(
      await screen.findByRole("button", { name: "Credibility" })
    );
    await screen.findByLabelText("New issue");
    return user;
  }

  it("adds the issue typed, trimmed, with Add or Enter, and empties the box for the next", async () => {
    const user = await openFramework();
    const box = screen.getByLabelText("New issue") as HTMLInputElement;

    await user.type(box, "  Is the account consistent?  ");
    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(issues()).toEqual(["Is the account consistent?"]);
    expect(box.value).toBe("");

    await user.type(box, "Is it plausible?");
    // Enter adds the issue and nothing else happens: the key press is taken.
    expect(fireEvent.keyDown(box, { key: "Enter" })).toBe(false);
    expect(issues()).toEqual([
      "Is the account consistent?",
      "Is it plausible?",
    ]);
    expect(box.value).toBe("");
    expect(screen.getByText("(a)")).toBeTruthy();
    expect(screen.getByText("(b)")).toBeTruthy();
  });

  it("adds nothing for an issue that is blank", async () => {
    const user = await openFramework();
    const box = screen.getByLabelText("New issue") as HTMLInputElement;

    await user.type(box, "   ");
    await user.click(screen.getByRole("button", { name: "Add" }));
    await user.type(box, "{Enter}");

    expect(issues()).toEqual([]);
    expect(box.value).toBe("   ");
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
  });

  it("edits an issue where it is, and removes one, keeping the rest in order", async () => {
    const user = await openFramework(["First?", "Second?", "Third?"]);

    await user.type(issueBoxes()[1], " Or not?");
    expect(issues()).toEqual(["First?", "Second? Or not?", "Third?"]);

    await user.click(screen.getByRole("button", { name: "Remove issue 1" }));
    expect(issues()).toEqual(["Second? Or not?", "Third?"]);
    expect(screen.queryByRole("button", { name: "Remove issue 3" })).toBeNull();
    expect(screen.queryByText("(c)")).toBeNull();
  });

  it("saves the framework with its issues trimmed, and then shows it as saved", async () => {
    const user = await openFramework(["First?"]);

    await user.type(issueBoxes()[0], "   ");
    await user.type(field("Content"), " Weigh it.");
    await user.click(saveButton());

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Saved "Credibility"')
    );
    expect(sentTo("PUT")).toEqual([
      [
        "/admin/document-content/legal-frameworks/credibility",
        {
          id: "credibility",
          title: "Credibility",
          rank: 1,
          content: "Credibility text Weigh it.",
          issues: ["First?"],
        },
      ],
    ]);
    // legalFrameworkSchema (lib/editor-contracts.ts) trims the issues before they are
    // sent; the form then shows what was saved, with nothing left unsaved.
    await waitFor(() => expect(issues()).toEqual(["First?"]));
    expect(request).toHaveBeenLastCalledWith(
      "/admin/document-content",
      undefined
    );
    expect(editorTitle()).toBe("Credibility");
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
  });

  it("holds Save, and a switch of jurisdiction, until the save is done", async () => {
    const user = await openFramework();
    const release = holdUntilReleased("PUT");

    await user.type(field("Content"), " More.");
    await user.click(saveButton());

    expect(saveButton().disabled).toBe(true);
    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "busy",
    });
    release();
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    expect(toast.success).toHaveBeenCalledWith('Saved "Credibility"');
  });

  it("says why a framework was not saved, and lets it be saved again", async () => {
    const user = await openFramework();
    refuse("PUT", "The legal framework text is too long.", 422);

    await user.type(field("Content"), " More.");
    await user.click(saveButton());

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "The legal framework text is too long."
      )
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(saveButton().disabled).toBe(false);
    expect(field("Content").value).toBe("Credibility text More.");
  });
});

describe("Admin area: an anonymity status", () => {
  async function openStatus() {
    serve(wording());
    const user = userEvent.setup();
    render(<AdminPage />);
    await user.click(await screen.findByRole("button", { name: "Granted" }));
    await waitFor(() => expect(editorTitle()).toBe("Granted"));
    return user;
  }

  it("saves its text, headers and order text to its own route, then reads the wording again", async () => {
    const user = await openStatus();

    await user.clear(field("Content"));
    await user.type(field("Content"), "Anonymity is granted.");
    await user.clear(field("Header"));
    await user.type(field("Header"), "  Anonymity  ");
    await user.clear(field("Order Header"));
    await user.type(field("Order Header"), "Order");
    await user.clear(field("Order Text"));
    await user.type(field("Order Text"), "No one may name the appellant.");
    const header = field("Header");
    request.mockClear();
    await user.click(saveButton());

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Saved "Granted"')
    );
    expect(sentTo("PUT")).toEqual([
      [
        "/admin/document-content/anonymity-statuses/granted",
        {
          id: "granted",
          title: "Granted",
          content: "Anonymity is granted.",
          identifier: "granted_ref",
          header: "Anonymity",
          order_header: "Order",
          order_text: "No one may name the appellant.",
        },
      ],
    ]);
    await waitFor(() =>
      expect(request).toHaveBeenLastCalledWith(
        "/admin/document-content",
        undefined
      )
    );
    // Read again with no loading state in between, so the editor is never replaced.
    expect(header.isConnected).toBe(true);
    expect(header.value).toBe("Anonymity");
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
  });

  it("holds Save, and a switch of jurisdiction, until the save is done", async () => {
    const user = await openStatus();
    const release = holdUntilReleased("PUT");

    await user.type(field("Header"), "!");
    await user.click(saveButton());

    expect(saveButton().disabled).toBe(true);
    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "busy",
    });
    release();
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    expect(toast.success).toHaveBeenCalledWith('Saved "Granted"');
  });

  it("says why it was not saved, and keeps the edits as unsaved", async () => {
    const user = await openStatus();
    refuse("PUT", "The order text is too long.", 422);

    await user.type(field("Order Text"), " And more.");
    await user.click(saveButton());

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("The order text is too long.")
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(saveButton().disabled).toBe(false);
    expect(field("Order Text").value).toBe("Granted order text And more.");
    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "unsaved_changes",
    });
  });
});

describe("Admin area: deleting a legal framework", () => {
  async function openDeleteOfDevaseelan(
    user: ReturnType<typeof userEvent.setup>
  ) {
    await user.click(await screen.findByRole("button", { name: "Devaseelan" }));
    await user.click(screen.getByRole("button", { name: "Delete" }));
    return screen.findByRole("alertdialog", {
      name: "Delete “Devaseelan”?",
    });
  }

  const dialogButton = (dialog: HTMLElement, name: string) =>
    within(dialog).getByRole("button", { name }) as HTMLButtonElement;

  beforeEach(() => {
    serve(
      wording({
        legal_frameworks: [
          framework("credibility", "Credibility"),
          framework("devaseelan", "Devaseelan"),
        ],
      })
    );
  });

  it("deletes the framework once confirmed, and opens on what is left", async () => {
    const user = userEvent.setup();
    render(<AdminPage />);
    const kept = await screen.findByRole("button", { name: "Credibility" });
    const dialog = await openDeleteOfDevaseelan(user);

    await user.click(dialogButton(dialog, "Delete"));

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Deleted "Devaseelan"')
    );
    expect(request).toHaveBeenCalledWith(
      "/admin/document-content/legal-frameworks/devaseelan",
      { method: "DELETE" }
    );
    await waitFor(() => expect(editorTitle()).toBe("Face to face"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.queryByRole("button", { name: "Devaseelan" })).toBeNull();
    // Read again with no loading state in between, so the list is never replaced.
    expect(kept.isConnected).toBe(true);
  });

  it("holds the dialog, and a switch of jurisdiction, until the delete is done", async () => {
    const release = holdUntilReleased("DELETE");
    const user = userEvent.setup();
    render(<AdminPage />);
    const dialog = await openDeleteOfDevaseelan(user);

    await user.click(dialogButton(dialog, "Delete"));

    expect(dialogButton(dialog, "Delete").disabled).toBe(true);
    expect(dialogButton(dialog, "Cancel").disabled).toBe(true);
    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "busy",
    });
    release();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
  });

  it("says why a delete failed, and offers it again", async () => {
    refuse("DELETE", "The legal framework is still in use.", 409);
    const user = userEvent.setup();
    render(<AdminPage />);
    const dialog = await openDeleteOfDevaseelan(user);

    await user.click(dialogButton(dialog, "Delete"));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "The legal framework is still in use."
      )
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toBe(dialog);
    expect(dialogButton(dialog, "Delete").disabled).toBe(false);
    expect(dialogButton(dialog, "Cancel").disabled).toBe(false);
  });
});
