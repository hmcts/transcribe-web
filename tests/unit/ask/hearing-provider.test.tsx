import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AskHearingProvider } from "@/components/workspace/ask/ask-hearing-provider";
import { useAsk } from "@/components/workspace/ask/ask-provider";
import { flags, stubMedia } from "./ask-flags";

const nav = vi.hoisted(() => ({
  params: {} as { hearingId?: string | string[] },
}));
vi.mock("next/navigation", () => ({ useParams: () => nav.params }));
vi.mock("@/providers/runtime-flags", async () =>
  (await import("./ask-flags")).askFlagsMock()
);

let seen: string | null | undefined;
function Probe() {
  seen = useAsk().hearingId;
  return null;
}
const mount = () =>
  render(
    <AskHearingProvider>
      <Probe />
    </AskHearingProvider>
  );

beforeEach(() => {
  stubMedia();
  nav.params = {};
  seen = undefined;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AskHearingProvider", () => {
  it("holds the hearing id of the route while the flag is on", () => {
    nav.params = { hearingId: "abc" };
    mount();
    expect(seen).toBe("abc");
  });

  it("holds the word current for the live draft", () => {
    nav.params = { hearingId: "current" };
    mount();
    expect(seen).toBe("current");
  });

  it("holds no hearing with the flag off, so every action does nothing", () => {
    flags.assistant = false;
    nav.params = { hearingId: "abc" };
    mount();
    expect(seen).toBeNull();
  });

  it("holds none on a route with no hearing id", () => {
    mount();
    expect(seen).toBeNull();
  });

  it("takes the first of a catch-all segment", () => {
    nav.params = { hearingId: ["abc", "x"] };
    mount();
    expect(seen).toBe("abc");
  });

  it("stays in the tree when the flag flips (so a recording under it is never remounted)", () => {
    nav.params = { hearingId: "abc" };
    const view = mount();
    flags.assistant = false;
    view.rerender(
      <AskHearingProvider>
        <Probe />
      </AskHearingProvider>
    );
    expect(seen).toBeNull();
  });
});
