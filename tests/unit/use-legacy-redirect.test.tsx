import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import UploadPage from "@/app/upload/page";
import { LegacyRedirect } from "@/components/shell/legacy-redirect";
import {
  focusMainWhenArrived,
  useLegacyRedirect,
} from "@/hooks/use-legacy-redirect";

// DIAAT-553, D18: the shared client redirect for a legacy page.

const replace = vi.fn();
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push }) }));

let flags: {
  redesignManageLoaded: boolean;
  redesignManageSettled?: boolean;
  named: Record<string, boolean>;
} = {
  redesignManageLoaded: false,
  named: {},
};
vi.mock("@/providers/runtime-flags", () => ({
  useRuntimeFlags: () => flags,
}));
vi.mock("@/components/audio/upload/audio-uploader", () => ({
  default: () => <p>The old upload page</p>,
}));

function Page({
  to,
  when,
  oncePerLoad,
}: {
  to: string;
  when: string | null;
  oncePerLoad?: boolean;
}) {
  return (
    <LegacyRedirect to={to} when={when} oncePerLoad={oncePerLoad}>
      <p>The old page</p>
    </LegacyRedirect>
  );
}

function setAddress(address: string) {
  window.history.replaceState(null, "", address);
}

beforeEach(() => {
  replace.mockReset();
  push.mockReset();
  flags = { redesignManageLoaded: false, named: {} };
  setAddress("/decisions");
});
afterEach(() => {
  setAddress("/");
  vi.unstubAllEnvs();
});

describe("useLegacyRedirect", () => {
  it("does nothing before the flags have loaded, even if the deploy default is on", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    render(<Page to="/hearings?type=dictation" when="redesign_hearings" />);
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByText("The old page")).toBeTruthy();
  });

  it("renders the old page, and does not redirect, once the flags have loaded with the flag off", () => {
    flags = { redesignManageLoaded: true, named: { redesign_hearings: false } };
    render(<Page to="/hearings?type=dictation" when="redesign_hearings" />);
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByText("The old page")).toBeTruthy();
  });

  it("replaces, not pushes, once the flag is on, and renders nothing meanwhile", () => {
    flags = { redesignManageLoaded: true, named: { redesign_hearings: true } };
    render(<Page to="/hearings?type=dictation" when="redesign_hearings" />);
    expect(replace).toHaveBeenCalledExactlyOnceWith("/hearings?type=dictation");
    expect(push).not.toHaveBeenCalled();
    expect(screen.queryByText("The old page")).toBeNull();
  });

  it("keeps the query and the hash of the old address", () => {
    setAddress("/decisions?q=smith#row-4");
    flags = { redesignManageLoaded: true, named: { redesign_hearings: true } };
    render(<Page to="/hearings?type=dictation" when="redesign_hearings" />);
    expect(replace).toHaveBeenCalledExactlyOnceWith(
      "/hearings?type=dictation&q=smith#row-4"
    );
  });

  it("waits, then redirects, when the flags load with the flag on", () => {
    const view = render(<Page to="/account" when="redesign_manage" />);
    expect(replace).not.toHaveBeenCalled();
    flags = { redesignManageLoaded: true, named: { redesign_manage: true } };
    view.rerender(<Page to="/account" when="redesign_manage" />);
    expect(replace).toHaveBeenCalledExactlyOnceWith("/account");
  });

  it("sends once, however often it renders", () => {
    flags = { redesignManageLoaded: true, named: { redesign_hearings: true } };
    const view = render(<Page to="/hearings" when="redesign_hearings" />);
    view.rerender(<Page to="/hearings" when="redesign_hearings" />);
    view.rerender(<Page to="/hearings" when="redesign_hearings" />);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("shows the old page again when the flag is turned off after it was on (rollback), and redirects again when it is back on", () => {
    flags = { redesignManageLoaded: true, named: { redesign_hearings: true } };
    const view = render(<Page to="/hearings" when="redesign_hearings" />);
    expect(screen.queryByText("The old page")).toBeNull();

    flags = { redesignManageLoaded: true, named: { redesign_hearings: false } };
    view.rerender(<Page to="/hearings" when="redesign_hearings" />);
    expect(screen.getByText("The old page")).toBeTruthy();
    expect(replace).toHaveBeenCalledTimes(1);

    flags = { redesignManageLoaded: true, named: { redesign_hearings: true } };
    view.rerender(<Page to="/hearings" when="redesign_hearings" />);
    expect(replace).toHaveBeenCalledTimes(2);
  });

  it("redirects at once for a row with no flag, without waiting for the flags", () => {
    render(<Page to="/account" when={null} />);
    expect(replace).toHaveBeenCalledExactlyOnceWith("/account");
    expect(screen.queryByText("The old page")).toBeNull();
  });

  it("returns whether it is redirecting", () => {
    let seen: boolean | null = null;
    function Probe() {
      seen = useLegacyRedirect({
        to: "/x",
        when: "redesign_today",
      }).redirecting;
      return null;
    }
    render(<Probe />);
    expect(seen).toBe(false);
  });
});

describe("a page that can hold work (oncePerLoad)", () => {
  // A new element each time: React skips a re-render with the same one.
  const page = () => <Page to="/hearings" when="redesign_x" oncePerLoad />;
  const read = (on: boolean) => ({
    redesignManageLoaded: true,
    redesignManageSettled: true,
    named: { redesign_x: on },
  });

  it("waits for the first read, then redirects if the flag is on", () => {
    const view = render(page());
    expect(screen.getByText("The old page")).toBeTruthy();
    flags = read(true);
    view.rerender(page());
    expect(screen.queryByText("The old page")).toBeNull();
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("keeps the page, and what it holds, when the flag is turned on while it is open", () => {
    flags = read(false);
    const view = render(page());
    const old = screen.getByText("The old page");
    flags = read(true);
    view.rerender(page());
    expect(screen.getByText("The old page")).toBe(old);
    expect(replace).not.toHaveBeenCalled();
    // The next time the page is opened, it goes.
    view.unmount();
    render(page());
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("keeps the page for the load when the first read failed and a later one says on", () => {
    flags = {
      redesignManageLoaded: false,
      redesignManageSettled: true,
      named: {},
    };
    const view = render(page());
    flags = read(true);
    view.rerender(page());
    expect(screen.getByText("The old page")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });
});

describe("the upload page", () => {
  it("shows the old upload while redesign_add_recording is off", () => {
    setAddress("/upload");
    flags = {
      redesignManageLoaded: true,
      named: { redesign_add_recording: false },
    };
    render(<UploadPage />);
    expect(screen.getByText("The old upload page")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  // Not applied yet: /hearings/add-recording does not exist, so the page does not
  // redirect there even with the flag on (59468af; docs/route-map.md).
  it("stays on the old upload even when redesign_add_recording is on, because the new page does not exist yet", () => {
    setAddress("/upload?from=help");
    flags = {
      redesignManageLoaded: true,
      named: { redesign_add_recording: true },
    };
    render(<UploadPage />);
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByText("The old upload page")).toBeTruthy();
  });
});

describe("focusMainWhenArrived", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (cb: () => void) =>
      setTimeout(cb, 16)
    );
    document.body.innerHTML = '<main id="main-content"><h1>New</h1></main>';
    (document.activeElement as HTMLElement | null)?.blur();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  it("moves focus to main once the address is the destination's, and leaves no tabindex behind", async () => {
    setAddress("/decisions");
    focusMainWhenArrived("/hearings?type=dictation");
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(document.activeElement).toBe(document.body);

    setAddress("/hearings?type=dictation");
    await act(() => vi.advanceTimersByTimeAsync(100));
    const main = document.getElementById("main-content");
    expect(document.activeElement).toBe(main);
    main?.blur();
    expect(main?.hasAttribute("tabindex")).toBe(false);
  });

  it("does not take focus from something the new page focused itself", async () => {
    document.body.insertAdjacentHTML("beforeend", '<button id="b">B</button>');
    document.getElementById("b")?.focus();
    setAddress("/hearings");
    focusMainWhenArrived("/hearings");
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(document.activeElement?.id).toBe("b");
  });

  it("gives up if the destination never arrives", async () => {
    setAddress("/decisions");
    focusMainWhenArrived("/hearings");
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(document.activeElement).toBe(document.body);
    expect(vi.getTimerCount()).toBe(0);
  });
});
