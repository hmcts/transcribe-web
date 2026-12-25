import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { ErrorSummary } from "@/components/ui/error-summary";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useFieldErrors } from "@/hooks/use-field-errors";

// Radix radio buttons measure themselves; jsdom has no ResizeObserver.
beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {
        /* nothing to measure in jsdom */
      }
      unobserve() {
        /* nothing to measure in jsdom */
      }
      disconnect() {
        /* nothing to measure in jsdom */
      }
    }
  );
});

function Form({ onSubmitted }: { onSubmitted?: () => void }) {
  const { errors, idFor, show, clear, summary, attempt, hasErrors } =
    useFieldErrors<"ref" | "date" | "kind">(["ref", "date", "kind"]);
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const found: Record<string, string> = {};
        if (!data.get("ref")) found.ref = "Enter a case reference";
        if (!data.get("date")) found.date = "Enter a date";
        if (!data.get("kind")) found.kind = "Choose a type";
        show(found);
        if (Object.keys(found).length === 0) onSubmitted?.();
      }}
    >
      <ErrorSummary
        errors={summary}
        intro="Fix these before you continue:"
        focusKey={attempt}
      />
      <Field id={idFor("ref")} label="Case reference" error={errors.ref}>
        {(c) => <Input name="ref" {...c} onChange={() => clear("ref")} />}
      </Field>
      <Field id={idFor("date")} label="Date" error={errors.date}>
        {(c) => <Input name="date" {...c} />}
      </Field>
      <Field group id={idFor("kind")} label="Type" error={errors.kind}>
        <RadioGroup name="kind">
          <RadioGroupItem value="a" aria-label="Type A" />
          <RadioGroupItem value="b" aria-label="Type B" />
        </RadioGroup>
      </Field>
      {/* never disabled to block submission (AC-X7) */}
      <button type="submit">Continue</button>
      <output data-testid="flag">{String(hasErrors)}</output>
    </form>
  );
}

describe("ErrorSummary (AC-X7)", () => {
  it("renders nothing without errors", () => {
    const { container } = render(<ErrorSummary errors={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it("is an alert with a heading, an intro and a link per error", () => {
    render(
      <ErrorSummary
        errors={[
          { id: "a", message: "Enter a name" },
          { id: "b", message: "Enter a date" },
        ]}
        intro="Fix these:"
      />
    );
    const box = screen.getByRole("alert");
    expect(box.getAttribute("tabindex")).toBe("-1");
    expect(box.className).toContain("border-[3px]");
    expect(
      screen.getByRole("heading", { name: "There's a problem" })
    ).toBeTruthy();
    expect(box.textContent).toContain("Fix these:");
    const links = screen.getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["#a", "#b"]);
  });

  it("takes focus when it appears", () => {
    const { rerender } = render(<ErrorSummary errors={[]} />);
    rerender(<ErrorSummary errors={[{ id: "a", message: "Enter a name" }]} />);
    expect(document.activeElement).toBe(screen.getByRole("alert"));
  });

  it("takes focus again when focusKey changes", () => {
    const errors = [{ id: "a", message: "Enter a name" }];
    const { rerender } = render(<ErrorSummary errors={errors} focusKey={1} />);
    (document.activeElement as HTMLElement).blur();
    rerender(<ErrorSummary errors={errors} focusKey={2} />);
    expect(document.activeElement).toBe(screen.getByRole("alert"));
  });

  it("each link focuses its field and does not follow the hash", () => {
    render(
      <>
        <ErrorSummary errors={[{ id: "name", message: "Enter a name" }]} />
        <input id="name" aria-label="Name" />
      </>
    );
    const event = fireEvent.click(
      screen.getByRole("link", { name: "Enter a name" })
    );
    expect(event).toBe(false); // preventDefault was called
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
  });

  it("a link to a group focuses the first control inside it", () => {
    render(
      <>
        <ErrorSummary errors={[{ id: "kind", message: "Choose a type" }]} />
        <fieldset id="kind">
          <button type="button">First</button>
          <button type="button">Second</button>
        </fieldset>
      </>
    );
    fireEvent.click(screen.getByRole("link", { name: "Choose a type" }));
    expect(document.activeElement).toBe(screen.getByText("First"));
  });
});

describe("useFieldErrors with Field and ErrorSummary", () => {
  it("validates on submit: the summary lists every error in order and takes focus", async () => {
    const user = userEvent.setup();
    render(<Form />);
    // the submit button is enabled before and after (no disabling to block submission)
    const submit = screen.getByRole("button", { name: "Continue" });
    expect((submit as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByRole("alert")).toBeNull();

    await user.click(submit);

    const summary = screen.getByRole("alert");
    expect(document.activeElement).toBe(summary);
    expect(screen.getAllByRole("link").map((l) => l.textContent)).toEqual([
      "Enter a case reference",
      "Enter a date",
      "Choose a type",
    ]);
    // and inline text too, not colour alone
    expect(
      screen.getByLabelText("Case reference").getAttribute("aria-invalid")
    ).toBe("true");
    expect(screen.getAllByText(/Error:/).length).toBe(3);
    expect((submit as HTMLButtonElement).disabled).toBe(false);
  });

  it("the summary link goes to the control and every href has a matching id", async () => {
    const user = userEvent.setup();
    render(<Form />);
    await user.click(screen.getByRole("button", { name: "Continue" }));
    for (const link of screen.getAllByRole("link")) {
      const id = (link.getAttribute("href") ?? "").slice(1);
      expect(document.getElementById(id), `no element #${id}`).not.toBeNull();
    }
    await user.click(screen.getByRole("link", { name: "Enter a date" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Date"));
    await user.click(screen.getByRole("link", { name: "Choose a type" }));
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Type A");
  });

  it("clearing one field's error removes it from the summary", async () => {
    const user = userEvent.setup();
    render(<Form />);
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await user.type(screen.getByLabelText("Case reference"), "x");
    expect(screen.getAllByRole("link")).toHaveLength(2);
    expect(
      screen.getByLabelText("Case reference").hasAttribute("aria-invalid")
    ).toBe(false);
  });

  it("a valid submit shows no summary", async () => {
    const user = userEvent.setup();
    let sent = 0;
    render(<Form onSubmitted={() => (sent += 1)} />);
    await user.type(screen.getByLabelText("Case reference"), "A1");
    await user.type(screen.getByLabelText("Date"), "1 2 2026");
    await user.click(screen.getByLabelText("Type A"));
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(sent).toBe(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("flag").textContent).toBe("false");
  });

  it("focusFirstInvalid called right after show, in one handler, focuses the first invalid control", () => {
    function Inline() {
      const { errors, idFor, show, focusFirstInvalid } = useFieldErrors<
        "a" | "b"
      >(["a", "b"]);
      const [round, setRound] = useState(0);
      return (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            // first submit: both invalid; second: only B
            show(
              round === 0 ? { b: "Enter B", a: "Enter A" } : { b: "Enter B" }
            );
            focusFirstInvalid();
            setRound((n) => n + 1);
          }}
        >
          <Field id={idFor("a")} label="A" error={errors.a}>
            {(c) => <Input {...c} />}
          </Field>
          <Field id={idFor("b")} label="B" error={errors.b}>
            {(c) => <Input {...c} />}
          </Field>
          <button type="submit">Check</button>
        </form>
      );
    }
    render(<Inline />);
    fireEvent.click(screen.getByText("Check"));
    expect(document.activeElement).toBe(screen.getByLabelText("A"));
    fireEvent.click(screen.getByText("Check"));
    expect(document.activeElement).toBe(screen.getByLabelText("B"));
  });
});
