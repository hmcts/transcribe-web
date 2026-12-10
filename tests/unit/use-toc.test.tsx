import {
  act,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TableOfContents } from "@/components/help/table-of-contents";
import { useToc } from "@/hooks/use-toc";

// Help's sections appear and disappear while it is open (dictation guidance follows the runtime flag), so the
// table of contents reads the headings again when the content changes, not only when it first renders.

beforeEach(() => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    }
  );
});
afterEach(() => vi.unstubAllGlobals());

let setShown: (value: boolean) => void;
function Page() {
  const [shown, set] = useState(true);
  setShown = set;
  return (
    <>
      <TableOfContents contentId="content" />
      <main id="content">
        <h2 id="privacy">Privacy</h2>
        {shown && <h3 id="live-transcription">Live Transcription</h3>}
      </main>
    </>
  );
}

const linkNames = () =>
  screen
    .getAllByRole("link")
    .filter((link) => link.getAttribute("href")?.startsWith("#"))
    .map((link) => link.textContent)
    .sort();

describe("TableOfContents", () => {
  it("drops the links of sections that went away, and adds those that appeared", async () => {
    render(<Page />);
    await waitFor(() => expect(linkNames()).toEqual(["Live Transcription", "Privacy"]));

    act(() => setShown(false)); // dictation switched off: its headings are gone
    await waitFor(() => expect(linkNames()).toEqual(["Privacy"]));

    act(() => setShown(true)); // and on again
    await waitFor(() => expect(linkNames()).toEqual(["Live Transcription", "Privacy"]));
  });
});

let observer: FakeIntersectionObserver | undefined;

class FakeIntersectionObserver {
  readonly callback: IntersectionObserverCallback;
  readonly options?: IntersectionObserverInit;
  readonly observed: Element[] = [];
  readonly unobserved: Element[] = [];
  readonly disconnect = vi.fn();

  constructor(
    callback: IntersectionObserverCallback,
    options?: IntersectionObserverInit
  ) {
    this.callback = callback;
    this.options = options;
    observer = this;
  }

  observe(element: Element) {
    this.observed.push(element);
  }

  unobserve(element: Element) {
    this.unobserved.push(element);
  }
}

function reachTopOfView(target: Element, isIntersecting = true) {
  act(() =>
    observer?.callback(
      [{ target, isIntersecting } as IntersectionObserverEntry],
      observer as unknown as IntersectionObserver
    )
  );
}

function placeAt(element: Element, top: number) {
  element.getBoundingClientRect = () => ({ top }) as DOMRect;
}

const byId = (id: string) => document.getElementById(id) as HTMLElement;

describe("useToc, as the help page's table of contents uses it", () => {
  let content: HTMLElement;
  const renderToc = (contentId = "help-content") =>
    renderHook(() => useToc({ contentId, targetSelectors: "h2, h3" }));

  beforeEach(() => {
    observer = undefined;
    vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
    content = document.createElement("main");
    content.id = "help-content";
    content.innerHTML = `
      <h2 id="recording">Recording</h2>
      <p id="recording-intro">Start and stop.</p>
      <ul id="recording-steps"><li>Allow the microphone</li></ul>
      <h3 id="uploading">Uploading</h3>
      <p id="uploading-intro">Choose a file.</p>
      <h4 id="formats">Formats</h4>
      <h2 id="privacy">Privacy</h2>
      <p id="privacy-intro">What is kept.</p>`;
    document.body.append(content);
  });

  afterEach(() => {
    content.remove();
    window.history.replaceState(null, "", "/");
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("lists the headings its selectors match, in page order, with their text and level", () => {
    const { result } = renderToc();

    expect(result.current.headings).toEqual([
      { id: "recording", text: "Recording", level: 2 },
      { id: "uploading", text: "Uploading", level: 3 },
      { id: "privacy", text: "Privacy", level: 2 },
    ]);
    expect(result.current.activeId).toBe("");
  });

  it("leaves out headings with no text, and gives one without an id an id made from its text", () => {
    content.insertAdjacentHTML(
      "afterbegin",
      '<h2 id="empty"></h2><h3>Getting started</h3>'
    );

    const { result } = renderToc();

    expect(result.current.headings).toEqual([
      { id: "Getting%20started", text: "Getting started", level: 3 },
      { id: "recording", text: "Recording", level: 2 },
      { id: "uploading", text: "Uploading", level: 3 },
      { id: "privacy", text: "Privacy", level: 2 },
    ]);
    expect(content.querySelector("h3")?.id).toBe("Getting%20started");
  });

  it("watches each heading, and the elements between it and the next heading, at the top tenth of the view", () => {
    renderToc();

    expect(observer?.observed).toEqual(
      [
        "recording",
        "recording-intro",
        "recording-steps",
        "uploading",
        "uploading-intro",
        "formats",
        "privacy",
      ].map(byId)
    );
    expect(observer?.options).toEqual({
      rootMargin: "0px 0px -90%",
      threshold: 0,
      root: null,
    });
  });

  it("makes a heading active when it reaches the top of the view, and keeps it while others leave", () => {
    const { result } = renderToc();

    reachTopOfView(byId("uploading"));
    expect(result.current.activeId).toBe("uploading");

    reachTopOfView(byId("privacy"), false);
    expect(result.current.activeId).toBe("uploading");
  });

  it("makes the nearest heading active when other content reaches the top of the view", () => {
    const { result } = renderToc();
    placeAt(byId("recording"), 100);
    placeAt(byId("uploading"), 700);
    placeAt(byId("privacy"), 1400);

    placeAt(byId("recording-steps"), 300);
    reachTopOfView(byId("recording-steps"));
    expect(result.current.activeId).toBe("recording");

    placeAt(byId("uploading-intro"), 760);
    reachTopOfView(byId("uploading-intro"));
    expect(result.current.activeId).toBe("uploading");
  });

  it("makes the earlier heading active when two are as near", () => {
    const { result } = renderToc();
    placeAt(byId("recording"), 100);
    placeAt(byId("uploading"), 700);
    placeAt(byId("privacy"), 1400);

    placeAt(byId("formats"), 1050);
    reachTopOfView(byId("formats"));

    expect(result.current.activeId).toBe("uploading");
  });

  it("stops watching the elements when it unmounts", () => {
    const { unmount } = renderToc();
    const watched = [...(observer?.observed ?? [])];

    unmount();

    expect(observer?.unobserved).toEqual(watched);
  });

  it("stops watching the content for changes, and drops a pending re-read, when it unmounts", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const disconnect = vi.spyOn(MutationObserver.prototype, "disconnect");
    const { unmount } = renderToc();
    content.append(document.createElement("section"));
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(1);

    unmount();

    expect(disconnect).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("scrolls to the section named in the address's hash when it first renders", () => {
    window.history.replaceState(null, "", "#uploading");
    const scrollIntoView = vi.fn();
    byId("uploading").scrollIntoView = scrollIntoView;

    renderToc();

    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: "start" });
  });

  it("does not scroll, or fail, when the hash names nothing on the page", () => {
    window.history.replaceState(null, "", "#gone");
    const scrollIntoView = vi.fn();
    byId("uploading").scrollIntoView = scrollIntoView;

    const { result } = renderToc();

    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(result.current.headings).toHaveLength(3);
  });

  it("reads the headings again when a section nested in the content changes", async () => {
    const section = document.createElement("section");
    content.append(section);
    const { result } = renderToc();

    section.innerHTML = '<h3 id="retention">Retention</h3>';

    await waitFor(() =>
      expect(result.current.headings.map((heading) => heading.id)).toEqual([
        "recording",
        "uploading",
        "privacy",
        "retention",
      ])
    );
  });

  it("lists and watches nothing when the content is not on the page", () => {
    const { result } = renderToc("missing-content");

    expect(result.current.headings).toEqual([]);
    expect(observer).toBeUndefined();
  });

  it("warns, and lists nothing, where the browser has no IntersectionObserver", () => {
    vi.unstubAllGlobals();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const { result } = renderToc();

    expect(warn).toHaveBeenCalledExactlyOnceWith(
      "IntersectionObserver is not supported by your browser."
    );
    expect(result.current.headings).toEqual([]);
  });
});
