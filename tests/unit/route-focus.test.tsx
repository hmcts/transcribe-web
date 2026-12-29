import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RouteFocus } from "@/components/shell/route-focus";

// DIAAT-550b (550: "given I move to a new page, then focus lands on its h1"; P:1785-1787).

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

function Page({ withHeading = true }: { withHeading?: boolean }) {
  return (
    <>
      <RouteFocus />
      <a href="/elsewhere">Elsewhere</a>
      <main id="main-content" tabIndex={-1}>
        {withHeading && <h1>Heading for {pathname}</h1>}
        <button type="button">Do it</button>
      </main>
    </>
  );
}

function navigate(to: string, rerender: (ui: React.ReactElement) => void) {
  pathname = to;
  rerender(<Page />);
}

beforeEach(() => {
  pathname = "/";
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("RouteFocus", () => {
  it("does nothing on first load", () => {
    render(<Page />);
    expect(document.activeElement).toBe(document.body);
  });

  it("moves focus to the new page's h1 when the path changes, without scrolling", () => {
    const { rerender } = render(<Page />);
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    navigate("/hearings", rerender);
    const h1 = document.querySelector("h1") as HTMLElement;
    expect(document.activeElement).toBe(h1);
    expect(h1.getAttribute("tabindex")).toBe("-1");
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    focus.mockRestore();
  });

  it("leaves focus where it is when it is inside an element marked data-keep-focus (the workspace's tab links)", () => {
    const { rerender } = render(
      <>
        <Page />
        <nav data-keep-focus="">
          <a href="/hearing/x/notes">Notes</a>
        </nav>
      </>
    );
    const link = document.querySelector("nav a") as HTMLElement;
    link.focus();
    pathname = "/hearing/x/notes";
    rerender(
      <>
        <Page />
        <nav data-keep-focus="">
          <a href="/hearing/x/notes">Notes</a>
        </nav>
      </>
    );
    expect(document.activeElement).toBe(link);
  });

  it("does not move focus when only the query changes (the path is the same)", () => {
    const { rerender } = render(<Page />);
    const button = document.querySelector("button") as HTMLElement;
    button.focus();
    rerender(<Page />); // ?tab=x: usePathname() is the same
    expect(document.activeElement).toBe(button);
  });

  it("does nothing when the URL has a hash", () => {
    const { rerender } = render(<Page />);
    window.history.replaceState(null, "", "/hearings#section");
    navigate("/hearings", rerender);
    expect(document.activeElement).toBe(document.body);
  });

  it("does nothing while a dialog is open", () => {
    const { rerender } = render(<Page />);
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("data-state", "open");
    document.body.appendChild(dialog);
    navigate("/hearings", rerender);
    expect(document.activeElement).toBe(document.body);
  });

  it("is not stopped by a closed dialog", () => {
    const { rerender } = render(<Page />);
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("data-state", "closed");
    document.body.appendChild(dialog);
    navigate("/hearings", rerender);
    expect(document.activeElement).toBe(document.querySelector("h1"));
  });

  it("goes to #main-content when the page has no h1", () => {
    const { rerender } = render(<Page />);
    pathname = "/coming-soon";
    rerender(<Page withHeading={false} />);
    expect(document.activeElement).toBe(
      document.getElementById("main-content")
    );
  });

  it("ignores an h1 that is hidden or inside a dialog", () => {
    const { rerender } = render(<Page withHeading={false} />);
    const main = document.getElementById("main-content") as HTMLElement;
    main.insertAdjacentHTML("afterbegin", '<h1 aria-hidden="true">Hidden</h1>');
    pathname = "/x";
    rerender(<Page withHeading={false} />);
    expect(document.activeElement).toBe(main);
  });

  it("moves on to the heading when a loading page shows it later, if focus is still on the main", async () => {
    const { rerender } = render(<Page withHeading={false} />);
    pathname = "/hearings";
    rerender(<Page withHeading={false} />);
    const main = document.getElementById("main-content") as HTMLElement;
    expect(document.activeElement).toBe(main);
    await act(async () => {
      main.insertAdjacentHTML("afterbegin", "<h1>Hearings</h1>");
      await Promise.resolve();
    });
    expect(document.activeElement).toBe(document.querySelector("h1"));
  });

  it("does not take focus from something the person moved to meanwhile", async () => {
    const { rerender } = render(<Page withHeading={false} />);
    pathname = "/hearings";
    rerender(<Page withHeading={false} />);
    const main = document.getElementById("main-content") as HTMLElement;
    const button = main.querySelector("button") as HTMLElement;
    button.focus();
    await act(async () => {
      main.insertAdjacentHTML("afterbegin", "<h1>Hearings</h1>");
      await Promise.resolve();
    });
    expect(document.activeElement).toBe(button);
  });

  it("stops waiting for a heading after a while", async () => {
    vi.useFakeTimers();
    const { rerender } = render(<Page withHeading={false} />);
    pathname = "/hearings";
    rerender(<Page withHeading={false} />);
    const main = document.getElementById("main-content") as HTMLElement;
    await act(async () => {
      vi.advanceTimersByTime(2500);
    });
    await act(async () => {
      main.insertAdjacentHTML("afterbegin", "<h1>Much later</h1>");
      await Promise.resolve();
    });
    expect(document.activeElement).toBe(main);
  });

  it("renders nothing", () => {
    const { container } = render(<RouteFocus />);
    expect(container.innerHTML).toBe("");
  });
});
