import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import YourDetailsPage from "@/app/your-details/page";
import { PreferredNamePrompt } from "@/components/account/preferred-name-prompt";
import { nameProblem, PREFERRED_NAME_MAX } from "@/lib/judge-name";
import { toastStore } from "@/lib/toast";
import { expectAlsoOnPage } from "./toast-content-on-page";

// How the judge's name appears on hearing documents: Your details, and the
// question asked the first time they record.

const settings = vi.hoisted(() => ({
  user: null as {
    id?: string;
    email: string;
    preferred_name?: string | null;
  } | null,
  loading: false,
  update: vi.fn(),
}));
vi.mock("@/providers/user-settings", () => ({
  useUserSettings: () => ({
    user: settings.user,
    loading: settings.loading,
    updateUserSettings: settings.update,
  }),
}));

/** The kit's error summary (`data-slot`), or null while there is none. */
function summaryBox(required?: true): HTMLElement;
function summaryBox(required: false): HTMLElement | null;
function summaryBox(required = true) {
  const box = document.querySelector<HTMLElement>(
    '[data-slot="error-summary"]'
  );
  if (required && !box) throw new Error("No error summary on the page");
  return box;
}

const toasts = () => toastStore.getSnapshot();

const EMAIL = "DDJ.Gareth.McMahon@ejudiciary.net";

beforeEach(() => {
  settings.user = { id: "u1", email: EMAIL, preferred_name: null };
  settings.loading = false;
  settings.update.mockReset();
  settings.update.mockImplementation(
    async (updates: { preferred_name: string }) => {
      settings.user = { email: EMAIL, ...settings.user, ...updates };
      return settings.user;
    }
  );
  toastStore.reset();
  window.sessionStorage.clear();
  document.title = "BenchNotes";
});

describe("Your details", () => {
  it("starts with the name from their email until they have saved one", () => {
    render(<YourDetailsPage />);
    expect(screen.getByRole("heading", { name: "Your details" })).toBeTruthy();
    expect(
      (screen.getByLabelText("Name on hearing documents") as HTMLInputElement)
        .value
    ).toBe("G McMahon");
    expect(
      screen.getByText(/documents already made do not change/)
    ).toBeTruthy();
  });

  it("shows the saved name, and saves a change tidied to one line", async () => {
    settings.user = { id: "u1", email: EMAIL, preferred_name: "G McMahon" };
    const user = userEvent.setup();
    render(<YourDetailsPage />);
    const name = screen.getByLabelText(
      "Name on hearing documents"
    ) as HTMLInputElement;
    expect(name.value).toBe("G McMahon");

    await user.clear(name);
    await user.type(name, "  District Judge   Gareth McMahon ");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(settings.update).toHaveBeenCalledWith({
        preferred_name: "District Judge Gareth McMahon",
      })
    );
    expect(toasts().map((t) => [t.kind, t.message])).toEqual([
      [
        "success",
        "Saved. Your hearings will show your name as District Judge Gareth McMahon.",
      ],
    ]);
    expect(name.value).toBe("District Judge Gareth McMahon");
  });

  it("will not save a blank name, and says why", async () => {
    const user = userEvent.setup();
    render(<YourDetailsPage />);
    const name = screen.getByLabelText("Name on hearing documents");
    await user.clear(name);
    await user.click(screen.getByRole("button", { name: "Save" }));

    // Said inline, and again in the summary above the card.
    expect(
      screen.getAllByText("Enter the name to show on hearing documents.")
    ).toHaveLength(2);
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(settings.update).not.toHaveBeenCalled();
  });

  it("says so when the name could not be saved", async () => {
    settings.update.mockRejectedValue(
      new Error("Your details could not be saved. Try again.")
    );
    const user = userEvent.setup();
    render(<YourDetailsPage />);
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0]?.kind).toBe("error");
    expect(toasts()[0]?.message).toBe(
      "Your details could not be saved. Try again."
    );
    // D24: an error stays until it is dismissed, and its words are on the page too, as an alert.
    expect(toasts()[0]?.duration).toBe(Number.POSITIVE_INFINITY);
    expectAlsoOnPage(screen, "Your details could not be saved. Try again.");
    expect(screen.getByRole("alert").textContent).toContain(
      "Your details could not be saved. Try again."
    );
  });

  it("shows the API's reason on the page as well as in the toast, and clears it when the next save starts", async () => {
    settings.update.mockRejectedValueOnce(
      new Error("The name is too long for the API.")
    );
    const user = userEvent.setup();
    render(<YourDetailsPage />);
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        "The name is too long for the API."
      )
    );
    expect(toasts()[0]?.message).toBe("The name is too long for the API.");

    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("is a card in the layout's main, not a second main or a second #main-content", () => {
    const { container } = render(<YourDetailsPage />);
    expect(container.querySelector("main")).toBeNull();
    expect(container.querySelector("#main-content")).toBeNull();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(
      screen.getByText(
        "How you appear on the documents BenchNotes makes for you."
      )
    ).toBeTruthy();
    expect(document.title).toBe("Your details – BenchNotes");
  });

  it("has no reset button: the name on the account cannot be restored from here", () => {
    settings.user = { id: "u1", email: EMAIL, preferred_name: "DJ McMahon" };
    render(<YourDetailsPage />);
    expect(
      screen.queryByRole("button", { name: /name on my account/i })
    ).toBeNull();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Save",
    ]);
  });

  it("on an empty save: summary with a link to the field, inline error, focus and an error title", async () => {
    const user = userEvent.setup();
    render(<YourDetailsPage />);
    const name = screen.getByLabelText("Name on hearing documents");
    await user.clear(name);
    await user.click(screen.getByRole("button", { name: "Save" }));

    const summary = summaryBox();
    expect(summary.getAttribute("role")).toBe("alert");
    const link = within(summary).getByRole("link", {
      name: "Enter the name to show on hearing documents.",
    });
    expect(link.getAttribute("href")).toBe(`#${name.id}`);
    // Inline, with a hidden "Error:" prefix, tied to the field.
    const inline = document.getElementById(
      name.getAttribute("aria-errormessage") ?? ""
    );
    expect(inline?.textContent).toBe(
      "Error: Enter the name to show on hearing documents."
    );
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(name.getAttribute("aria-describedby")).toContain(inline?.id);
    // The summary takes focus (AC-X7), under the kit's heading.
    expect(document.activeElement).toBe(summary);
    expect(
      within(summary).getByRole("heading", { name: "There's a problem" })
    ).toBeTruthy();
    expect(document.title).toBe("Error: Your details – BenchNotes");

    // A second Save that is still wrong takes focus again.
    await user.click(link);
    expect(document.activeElement).toBe(name);
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(document.activeElement).toBe(summary);

    // The summary link moves focus back to the field.
    (name as HTMLInputElement).blur();
    await user.click(link);
    expect(document.activeElement).toBe(name);

    // Fixing it clears the summary and the title.
    await user.type(name, "DJ McMahon");
    expect(summaryBox(false)).toBeNull();
    expect(document.title).toBe("Your details – BenchNotes");
  });

  it("refuses 201 characters with the live message and accepts 200", async () => {
    expect(PREFERRED_NAME_MAX).toBe(200);
    expect(nameProblem("a".repeat(200))).toBeNull();
    expect(nameProblem("a".repeat(201))).toBe(
      "The name must be 200 characters or fewer."
    );

    const user = userEvent.setup();
    render(<YourDetailsPage />);
    const name = screen.getByLabelText(
      "Name on hearing documents"
    ) as HTMLInputElement;
    expect(name.maxLength).toBe(200);
    // maxLength stops typing past 200, so set the value as a paste would.
    fireEvent.change(name, { target: { value: "a".repeat(201) } });
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(
      within(summaryBox()).getByText(
        "The name must be 200 characters or fewer."
      )
    ).toBeTruthy();
    expect(screen.getByRole("alert", { name: "" })).toBeTruthy();
    expect(settings.update).not.toHaveBeenCalled();
    expect(document.title).toBe("Error: Your details – BenchNotes");

    fireEvent.change(name, { target: { value: "a".repeat(200) } });
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(settings.update).toHaveBeenCalledWith({
        preferred_name: "a".repeat(200),
      })
    );
  });

  it("says which name is in use: the account's until one is saved, then the saved one", async () => {
    const { unmount } = render(<YourDetailsPage />);
    expect(screen.getByTestId("name-now").textContent).toBe(
      "Until you save one, we use the name on your account: G McMahon."
    );
    unmount();
    settings.user = { id: "u1", email: EMAIL, preferred_name: "DJ McMahon" };
    render(<YourDetailsPage />);
    expect(screen.getByTestId("name-now").textContent).toBe("Now: DJ McMahon.");
  });

  it("shows a loading state while their details load", () => {
    settings.user = null;
    settings.loading = true;
    render(<YourDetailsPage />);
    expect(screen.getByRole("status").textContent).toMatch(
      /Loading your details/
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says so when their details could not be loaded", () => {
    settings.user = null;
    render(<YourDetailsPage />);
    expect(screen.getByRole("alert").textContent).toMatch(
      /could not be loaded/
    );
  });
});

describe("the question the first time they record", () => {
  it("asks a judge who has not saved a name, starting with the one from their email", async () => {
    const user = userEvent.setup();
    render(<PreferredNamePrompt />);

    const dialog = await screen.findByRole("dialog", {
      name: "How should your name appear?",
    });
    const name = screen.getByLabelText(
      "Name on hearing documents"
    ) as HTMLInputElement;
    expect(name.value).toBe("G McMahon");
    expect(dialog.textContent).toMatch(/change it later in Your details/);

    await user.clear(name);
    await user.type(name, "DJ McMahon");
    await user.click(screen.getByRole("button", { name: "Save my name" }));

    await waitFor(() =>
      expect(settings.update).toHaveBeenCalledWith({
        preferred_name: "DJ McMahon",
      })
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("never opens over somebody typing, whose words would become their name: it is asked on the next tab", async () => {
    settings.user = null;
    const at = (place: string) => (
      <>
        <textarea aria-label="Your question" />
        <PreferredNamePrompt place={place} />
      </>
    );
    const user = userEvent.setup();
    const { rerender } = render(at("transcript"));
    const box = screen.getByLabelText<HTMLTextAreaElement>("Your question");
    await user.type(box, "Which words ");

    // Who they are is known now, in the middle of the question.
    settings.user = { id: "u1", email: EMAIL, preferred_name: null };
    rerender(at("transcript"));
    await user.keyboard("need checking?{Enter}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(box.value).toBe("Which words need checking?\n");
    expect(settings.update).not.toHaveBeenCalled();

    // Nor as they leave the box: it would take the click that follows.
    act(() => box.blur());
    rerender(at("transcript"));
    expect(screen.queryByRole("dialog")).toBeNull();

    rerender(at("notes"));
    expect(
      await screen.findByRole("dialog", {
        name: "How should your name appear?",
      })
    ).toBeTruthy();
  });

  it("is not asked of a judge who has saved a name, nor by an API that does not know the setting", () => {
    settings.user = { id: "u1", email: EMAIL, preferred_name: "DJ McMahon" };
    const { unmount } = render(<PreferredNamePrompt />);
    expect(screen.queryByRole("dialog")).toBeNull();
    unmount();

    settings.user = { id: "u1", email: EMAIL };
    render(<PreferredNamePrompt />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("can be put off: not asked again in this session, and nothing saved", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<PreferredNamePrompt />);
    await user.click(await screen.findByRole("button", { name: "Not now" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(settings.update).not.toHaveBeenCalled();
    unmount();
    render(<PreferredNamePrompt />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("puts it off for that user only: someone else signing in on the browser is asked", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<PreferredNamePrompt />);
    await user.click(await screen.findByRole("button", { name: "Not now" }));
    unmount();

    settings.user = {
      id: "u2",
      email: "Tribunal.Judge.Jones@ejudiciary.net",
      preferred_name: null,
    };
    render(<PreferredNamePrompt />);
    expect(
      await screen.findByRole("dialog", {
        name: "How should your name appear?",
      })
    ).toBeTruthy();
  });

  it("starts again for another user signed in while it is open, never with the first one's name", async () => {
    const { rerender } = render(<PreferredNamePrompt />);
    expect(
      (
        (await screen.findByLabelText(
          "Name on hearing documents"
        )) as HTMLInputElement
      ).value
    ).toBe("G McMahon");

    settings.user = {
      id: "u2",
      email: "Tribunal.Judge.Jones@ejudiciary.net",
      preferred_name: null,
    };
    rerender(<PreferredNamePrompt />);

    expect(
      (screen.getByLabelText("Name on hearing documents") as HTMLInputElement)
        .value
    ).not.toBe("G McMahon");
  });
});
