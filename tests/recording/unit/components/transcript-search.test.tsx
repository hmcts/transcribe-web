import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  RESULTS_PER_PAGE,
  type SearchResultLine,
  TranscriptSearch,
} from "@/components/recording/transcript/transcript-search";

// DIAAT-462: the strip under the player that searches the transcript and
// steps through the results.

type Props = ComponentProps<typeof TranscriptSearch>;

function lines(count: number): SearchResultLine[] {
  return Array.from({ length: count }, (_, place) => ({
    place,
    label: `Day 1 · ${place}:00 · Judge`,
    before: "… sitting in ",
    match: "court",
    after: ` number ${place} …`,
  }));
}

function renderStrip(overrides: Partial<Props> = {}) {
  const props: Props = {
    query: null,
    valid: true,
    total: 0,
    current: null,
    complete: true,
    problems: [],
    announcement: "",
    lines,
    onSearch: vi.fn(),
    onStep: vi.fn(),
    onChoose: vi.fn(),
    onClear: vi.fn(),
    ...overrides,
  };
  const view = render(<TranscriptSearch {...props} />);
  return {
    props,
    update: (next: Partial<Props>) =>
      view.rerender(<TranscriptSearch {...props} {...next} />),
  };
}

const field = () =>
  screen.getByRole("searchbox", { name: "Search the transcript" });
const form = () => screen.getByRole("search", { name: "Transcript" });

describe("the transcript search strip", () => {
  it("offers only the field and the Search button before a search", () => {
    renderStrip();

    expect(field()).toBeDefined();
    expect(screen.getByRole("button", { name: "Search" })).toBeDefined();
    for (const name of ["Previous", "Next", "Clear"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("searches for what was typed, by Enter or the button", async () => {
    const user = userEvent.setup();
    const { props } = renderStrip();

    await user.type(field(), "court{Enter}");
    expect(props.onSearch).toHaveBeenLastCalledWith("court");

    await user.click(screen.getByRole("button", { name: "Search" }));
    expect(props.onSearch).toHaveBeenCalledTimes(2);
  });

  it.each([
    [{ valid: false }, "Enter at least 2 letters or numbers."],
    [{ total: 0, complete: false }, "No results so far"],
    [{ total: 0, complete: true }, "No results found for “court”."],
    [{ total: 1, complete: true }, "1 result"],
    [{ total: 3, complete: false }, "3 results so far"],
    [{ total: 3, current: 1, complete: true }, "Result 2 of 3"],
    [{ total: 3, current: 0, complete: false }, "Result 1 of 3 so far"],
  ])("counts the results: %o", (state, text) => {
    renderStrip({ query: "court", ...state });

    expect(within(form()).getByText(text)).toBeDefined();
  });

  it("steps with Next and Previous, and with Enter and Shift+Enter once the query has results", async () => {
    const user = userEvent.setup();
    const { props, update } = renderStrip();
    await user.type(field(), "court{Enter}");
    update({ query: "court", total: 3, current: 0 });

    await user.type(field(), "{Enter}");
    expect(props.onStep).toHaveBeenLastCalledWith(1);
    await user.keyboard("{Shift>}{Enter}{/Shift}");
    expect(props.onStep).toHaveBeenLastCalledWith(-1);
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(props.onStep).toHaveBeenLastCalledWith(1);
    await user.click(screen.getByRole("button", { name: "Previous" }));
    expect(props.onStep).toHaveBeenLastCalledWith(-1);
    expect(props.onSearch).toHaveBeenCalledTimes(1);
  });

  it("searches again, rather than stepping, once the query is changed", async () => {
    const user = userEvent.setup();
    const { props, update } = renderStrip();
    await user.type(field(), "court{Enter}");
    update({ query: "court", total: 3, current: 0 });

    await user.type(field(), "s{Enter}");

    expect(props.onSearch).toHaveBeenLastCalledWith("courts");
    expect(props.onStep).not.toHaveBeenCalled();
  });

  it("cannot step with no results", () => {
    renderStrip({ query: "zebra", total: 0 });

    expect(
      screen.getByRole("button", { name: "Previous" }).hasAttribute("disabled")
    ).toBe(true);
    expect(
      screen.getByRole("button", { name: "Next" }).hasAttribute("disabled")
    ).toBe(true);
    expect(screen.queryByRole("button", { name: "Show all results" })).toBe(
      null
    );
  });

  it("clears the field and the search", async () => {
    const user = userEvent.setup();
    const { props, update } = renderStrip();
    await user.type(field(), "court{Enter}");
    update({ query: "court", total: 3, current: 0 });

    await user.click(screen.getByRole("button", { name: "Clear" }));

    expect(props.onClear).toHaveBeenCalledTimes(1);
    expect((field() as HTMLInputElement).value).toBe("");
  });

  it("lists the results a page at a time, and goes to the one chosen", async () => {
    const user = userEvent.setup();
    const total = RESULTS_PER_PAGE * 2 + 50;
    const { props } = renderStrip({ query: "court", total, current: 2 });

    const toggle = screen.getByRole("button", { name: "Show all results" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await user.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.textContent).toBe("Hide results");

    const list = () => screen.getByRole("list");
    expect(within(list()).getAllByRole("listitem")).toHaveLength(
      RESULTS_PER_PAGE
    );
    const third = within(list()).getAllByRole("button")[2];
    expect(third.getAttribute("aria-current")).toBe("true");
    expect(within(third).getByText("court").tagName).toBe("MARK");
    expect(within(third).getByText("Day 1 · 2:00 · Judge")).toBeDefined();

    await user.click(
      screen.getByRole("button", { name: `Show ${RESULTS_PER_PAGE} more` })
    );
    await user.click(screen.getByRole("button", { name: "Show 50 more" }));
    expect(within(list()).getAllByRole("listitem")).toHaveLength(total);
    expect(screen.queryByRole("button", { name: /^Show \d+ more$/ })).toBe(
      null
    );

    await user.click(within(list()).getAllByRole("button")[7]);
    expect(props.onChoose).toHaveBeenCalledWith(7);
  });

  it("shows how far the search has got", () => {
    renderStrip({
      query: "court",
      complete: false,
      progress: "Searching day 2 of 3…",
    });

    expect(screen.getByText("Searching day 2 of 3…")).toBeDefined();
  });

  it("says what could not be searched, with a way to try again", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    renderStrip({
      query: "court",
      total: 1,
      current: 0,
      problems: [
        { key: "a", text: "Day 2 could not be searched.", onRetry },
        { key: "b", text: "Day 3 is still being transcribed." },
      ],
    });

    expect(screen.getByText("Day 2 could not be searched.")).toBeDefined();
    expect(screen.getByText("Day 3 is still being transcribed.")).toBeDefined();
    const retries = screen.getAllByRole("button", { name: "Try again" });
    expect(retries).toHaveLength(1);
    await user.click(retries[0]);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("announces through a status region only while searching", () => {
    const { update } = renderStrip({ announcement: "Left over" });
    expect(screen.queryByRole("status")).toBeNull();

    update({
      query: "court",
      total: 3,
      current: 0,
      announcement: "Result 1 of 3, Day 1, 0:05, Judge",
    });
    expect(screen.getByRole("status").textContent).toBe(
      "Result 1 of 3, Day 1, 0:05, Judge"
    );
  });
});
