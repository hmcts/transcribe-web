import { act, render } from "@testing-library/react";
import { useMemo } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  useProvideWorkspaceExtras,
  WorkspaceExtrasProvider,
} from "@/components/workspace/extras-context";
import {
  NOT_RECORDING_TITLE,
  useWorkspaceTitle,
} from "@/components/workspace/use-workspace-title";

// DIAAT-556, SD-22: one owner of document.title; the not-recording alarm outranks the tab title.

function Alarm({ on }: { on: boolean }) {
  const extras = useMemo(() => ({ alarm: on }), [on]);
  useProvideWorkspaceExtras(extras);
  return null;
}
function Title({ parts }: { parts: string[] }) {
  useWorkspaceTitle(parts);
  return null;
}
function Page({ tab, alarm }: { tab: string; alarm: boolean }) {
  return (
    <WorkspaceExtrasProvider>
      <Alarm on={alarm} />
      <Title parts={["Hearing", tab]} />
    </WorkspaceExtrasProvider>
  );
}

beforeEach(() => {
  document.title = "Before";
});
afterEach(() => {
  document.title = "";
});

describe("useWorkspaceTitle", () => {
  it("is <Hearing> – <Tab> – BenchNotes, unique per tab, with the product name BenchNotes", () => {
    const view = render(<Page tab="Notes" alarm={false} />);
    expect(document.title).toBe("Hearing – Notes – BenchNotes");
    view.rerender(<Page tab="Details" alarm={false} />);
    expect(document.title).toBe("Hearing – Details – BenchNotes");
  });

  it("is the not-recording alarm while the alarm is on, with the live words and em dash", () => {
    expect(NOT_RECORDING_TITLE).toBe("⚠ NOT RECORDING — check now");
    render(<Page tab="Notes" alarm={true} />);
    expect(document.title).toBe(NOT_RECORDING_TITLE);
  });

  it("keeps the alarm through a tab switch, and goes back to the tab's title when it ends", () => {
    const view = render(<Page tab="Notes" alarm={true} />);
    view.rerender(<Page tab="Details" alarm={true} />);
    expect(document.title).toBe(NOT_RECORDING_TITLE);
    view.rerender(<Page tab="Details" alarm={false} />);
    expect(document.title).toBe("Hearing – Details – BenchNotes");
    view.rerender(<Page tab="Notes" alarm={true} />);
    expect(document.title).toBe(NOT_RECORDING_TITLE);
  });

  it("puts back the title that was there when the workspace is left, whatever tabs it passed through", () => {
    const view = render(<Page tab="Notes" alarm={false} />);
    view.rerender(<Page tab="Details" alarm={false} />);
    view.rerender(<Page tab="Details" alarm={true} />);
    view.unmount();
    expect(document.title).toBe("Before");
  });

  it("sets the title again when something draws its own over it (Next does, on every client navigation)", async () => {
    render(<Page tab="Notes" alarm={false} />);
    const drawn = document.createElement("title");
    drawn.textContent = "BenchNotes";
    await act(async () => {
      document.head.prepend(drawn);
      await Promise.resolve();
    });
    expect(document.title).toBe("Hearing \u2013 Notes \u2013 BenchNotes");
    drawn.remove();
  });

  // document.title reads back with runs of spaces collapsed, so a title part with two
  // spaces never reads back as written. The check must compare like with like, or it writes for ever.
  it("settles, with a bounded number of writes, for a title part with repeated spaces", async () => {
    const writes: string[] = [];
    const descriptor = Object.getOwnPropertyDescriptor(
      Document.prototype,
      "title"
    );
    const real = descriptor?.set;
    Object.defineProperty(document, "title", {
      configurable: true,
      get: () => descriptor?.get?.call(document),
      set: (value: string) => {
        writes.push(value);
        // A runaway loop must fail this test, not hang it: stop writing after a cap.
        if (writes.length <= 50) real?.call(document, value);
      },
    });
    try {
      const view = render(
        <WorkspaceExtrasProvider>
          <Title parts={["Hearing  One", "Notes"]} />
        </WorkspaceExtrasProvider>
      );
      for (let i = 0; i < 20; i++) {
        await act(async () => {
          await Promise.resolve();
        });
      }
      expect(document.title).toBe("Hearing One \u2013 Notes \u2013 BenchNotes");
      // One write on mount; none from the observer.
      expect(writes.length).toBeLessThanOrEqual(2);
      // Something drawing its own title is still put right, once.
      const before = writes.length;
      const drawn = document.createElement("title");
      drawn.textContent = "BenchNotes";
      await act(async () => {
        document.head.prepend(drawn);
        await Promise.resolve();
      });
      for (let i = 0; i < 20; i++) {
        await act(async () => {
          await Promise.resolve();
        });
      }
      expect(document.title).toBe("Hearing One \u2013 Notes \u2013 BenchNotes");
      expect(writes.length - before).toBeLessThanOrEqual(2);
      drawn.remove();
      view.unmount();
    } finally {
      delete (document as unknown as { title?: string }).title;
    }
  });

  it("does not fight for the title once the workspace is left", async () => {
    const view = render(<Page tab="Notes" alarm={false} />);
    view.unmount();
    await act(async () => {
      document.title = "Another page";
      await Promise.resolve();
    });
    expect(document.title).toBe("Another page");
  });

  it("works with no workspace around it (no extras: no alarm)", () => {
    render(<Title parts={["Hearing", "Transcript"]} />);
    expect(document.title).toBe("Hearing – Transcript – BenchNotes");
  });

  it("does not touch a title that something else has set since", () => {
    const view = render(<Page tab="Notes" alarm={false} />);
    act(() => {
      document.title = "Somebody else";
    });
    view.unmount();
    expect(document.title).toBe("Somebody else");
  });
});
