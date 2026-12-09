import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  RESULTS_PER_PAGE,
  type SearchResultLine,
  TranscriptSearch,
} from "@/components/recording/transcript/transcript-search";

type Props = ComponentProps<typeof TranscriptSearch>;

function lines(count: number): SearchResultLine[] {
  return Array.from({ length: count }, (_, place) => ({
    key: `day-1:s${place}:0`,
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
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("searches for what was typed, by Enter or the button", async () => {
    const user = userEvent.setup();
    const { props } = renderStrip();

    await user.type(field(), "court{Enter}");
    expect(props.onSearch).toHaveBeenLastCalledWith("court");

    await user.click(screen.getByRole("button", { name: "Search" }));
    expect(props.onSearch).toHaveBeenCalledTimes(2);
  });

  it("searches in the page, without sending the form", async () => {
    const user = userEvent.setup();
    const { props } = renderStrip();
    await user.type(field(), "court");

    expect(fireEvent.submit(form())).toBe(false);
    expect(props.onSearch).toHaveBeenCalledWith("court");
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

  it("does not step back with Shift+Enter once the query is changed", async () => {
    const user = userEvent.setup();
    const { props, update } = renderStrip();
    await user.type(field(), "court{Enter}");
    update({ query: "court", total: 3, current: 0 });

    await user.type(field(), "s");
    await user.keyboard("{Shift>}{Enter}{/Shift}");

    expect(props.onStep).not.toHaveBeenCalled();
    expect(props.onSearch).toHaveBeenCalledTimes(1);
  });

  it("searches again for a query that found nothing, rather than stepping", async () => {
    const user = userEvent.setup();
    const { props, update } = renderStrip();
    await user.type(field(), "zebra{Enter}");
    update({ query: "zebra", total: 0 });

    await user.type(field(), "{Enter}");
    await user.keyboard("{Shift>}{Enter}{/Shift}");

    expect(props.onSearch).toHaveBeenCalledTimes(2);
    expect(props.onSearch).toHaveBeenLastCalledWith("zebra");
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

  it("clears the field and the search, and closes the list of results", async () => {
    const user = userEvent.setup();
    const { props, update } = renderStrip();
    await user.type(field(), "court{Enter}");
    update({ query: "court", total: 3, current: 0 });
    await user.click(screen.getByRole("button", { name: "Show all results" }));

    await user.click(screen.getByRole("button", { name: "Clear" }));

    expect(props.onClear).toHaveBeenCalledTimes(1);
    expect((field() as HTMLInputElement).value).toBe("");
    update({ query: null, total: 0, current: null });
    await user.type(field(), "court{Enter}");
    update({ query: "court", total: 3, current: 0 });
    expect(screen.queryByRole("list", { name: "Search results" })).toBeNull();
  });

  it("shows no list while a search has found nothing, and shows it again once it finds some", async () => {
    const user = userEvent.setup();
    const { update } = renderStrip({ query: "court", total: 3, current: 0 });
    await user.click(screen.getByRole("button", { name: "Show all results" }));

    await user.type(field(), "zebra{Enter}");
    update({ query: "zebra", total: 0, current: null, complete: false });
    expect(screen.queryByRole("list", { name: "Search results" })).toBeNull();

    update({ query: "zebra", total: 1, current: null, complete: true });
    expect(
      within(screen.getByRole("list", { name: "Search results" })).getAllByRole(
        "listitem"
      )
    ).toHaveLength(1);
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

    const list = () => screen.getByRole("list", { name: "Search results" });
    expect(within(list()).getAllByRole("listitem")).toHaveLength(
      RESULTS_PER_PAGE
    );
    const third = within(list()).getAllByRole("button")[2];
    expect(third.getAttribute("aria-current")).toBe("true");
    expect(
      within(list())
        .getAllByRole("button")
        .filter((line) => line.hasAttribute("aria-current"))
    ).toEqual([third]);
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

  it("lists one page of results again for a new search", async () => {
    const user = userEvent.setup();
    const { update } = renderStrip({
      query: "court",
      total: RESULTS_PER_PAGE * 2,
      current: 0,
    });
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    await user.click(
      screen.getByRole("button", { name: `Show ${RESULTS_PER_PAGE} more` })
    );

    await user.type(field(), "courts{Enter}");
    update({ query: "courts", total: RESULTS_PER_PAGE * 2, current: 0 });

    expect(
      within(screen.getByRole("list", { name: "Search results" })).getAllByRole(
        "listitem"
      )
    ).toHaveLength(RESULTS_PER_PAGE);
  });

  it("keeps focus on a result as results from before it arrive", async () => {
    const user = userEvent.setup();
    const line = (key: string, label: string, place: number) => ({
      key,
      place,
      label,
      before: "",
      match: "court",
      after: "",
    });
    const day9 = "Day 9 · 0:24 · Judge";
    const { props, update } = renderStrip({
      query: "court",
      total: 1,
      complete: false,
      lines: () => [line("day-9:s1:0", day9, 0)],
    });
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    within(screen.getByRole("list", { name: "Search results" }))
      .getByRole("button")
      .focus();

    update({
      total: 2,
      lines: () => [
        line("day-1:s1:0", "Day 1 · 0:13 · Judge", 0),
        line("day-9:s1:0", day9, 1),
      ],
    });
    await user.keyboard("{Enter}");

    expect(document.activeElement?.textContent).toContain(day9);
    expect(props.onChoose).toHaveBeenCalledWith(1);
  });

  it("moves focus to the first of the results Show more adds", async () => {
    const user = userEvent.setup();
    renderStrip({ query: "court", total: RESULTS_PER_PAGE + 50, current: 0 });
    await user.click(screen.getByRole("button", { name: "Show all results" }));

    await user.click(screen.getByRole("button", { name: "Show 50 more" }));

    const lines = within(
      screen.getByRole("list", { name: "Search results" })
    ).getAllByRole("button");
    expect(document.activeElement).toBe(lines[RESULTS_PER_PAGE]);
  });

  it("puts focus in the field when Try again or Clear is used, as each takes itself away", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    renderStrip({
      query: "court",
      total: 3,
      current: 0,
      problems: [
        { key: "failed", text: "Day 2 could not be searched.", onRetry },
      ],
    });

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalled();
    expect(document.activeElement).toBe(field());

    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(document.activeElement).toBe(field());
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

  it("has its status region before a search, so the first words put in it are read out", () => {
    const { update } = renderStrip();
    const region = screen.getByRole("status");

    update({
      query: "a",
      valid: false,
      announcement: "Enter at least 2 letters or numbers.",
    });

    expect(screen.getByRole("status")).toBe(region);
    expect(region.textContent).toBe("Enter at least 2 letters or numbers.");
  });
});
