import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ComponentProps, useEffect } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  RESULTS_PER_PAGE,
  type SearchResultLine,
  TranscriptSearchStrip as TranscriptSearch,
} from "@/components/workspace/transcript/search-strip";

type Props = ComponentProps<typeof TranscriptSearch>;

function lines(from: number, count: number): SearchResultLine[] {
  return Array.from({ length: count }, (_, line) => {
    const place = from + line;
    return {
      key: `day-1:s${place}:0`,
      place,
      label: `Day 1 · ${place}:00 · Judge`,
      before: "… sitting in ",
      match: "court",
      after: ` number ${place} …`,
    };
  });
}

const placeOf = (key: string) => Number(key.split(":")[1].slice(1));

// The lines of a search whose results are `results`, in order.
function listing(results: SearchResultLine[]) {
  const all = results.map((line, place) => ({ ...line, place }));
  return {
    total: all.length,
    lines: (from: number, count: number) => all.slice(from, from + count),
    placeOf: (key: string) => {
      const place = all.findIndex((line) => line.key === key);
      return place < 0 ? null : place;
    },
  };
}

function dayLine(day: number, n: number): SearchResultLine {
  return {
    key: `day-${day}:s${n}:0`,
    place: 0,
    label: `Day ${day} · ${n}:00 · Judge`,
    before: "",
    match: "court",
    after: "",
  };
}

const dayLines = (day: number, count: number) =>
  Array.from({ length: count }, (_, n) => dayLine(day, n));

const listedResults = () =>
  within(screen.getByRole("list", { name: "Search results" })).getAllByRole(
    "button"
  );

function stripProps(overrides: Partial<Props> = {}): Props {
  return {
    query: null,
    valid: true,
    total: 0,
    current: null,
    complete: true,
    problems: [],
    announcement: "",
    lines,
    placeOf,
    onSearch: vi.fn(),
    onStep: vi.fn(),
    onChoose: vi.fn(),
    onClear: vi.fn(),
    ...overrides,
  };
}

function renderStrip(overrides: Partial<Props> = {}) {
  const props = stripProps(overrides);
  const view = render(<TranscriptSearch {...props} />);
  return {
    props,
    update: (next: Partial<Props>) =>
      view.rerender(<TranscriptSearch {...props} {...next} />),
  };
}

const field = () =>
  screen.getByRole("searchbox", { name: "Search the transcript" });

const form = () =>
  screen.getByRole("search", { name: "Search the transcript" });

function AsSaveLands({ landed, then }: { landed: boolean; then: () => void }) {
  useEffect(() => {
    if (landed) then();
  }, [landed, then]);
  return <input aria-label="Elsewhere" />;
}

// AsSaveLands comes first, so its effect runs before the strip's in the
// commit that lands the save.
function renderAfter(then: () => void, results: SearchResultLine[]) {
  const props = stripProps({ query: "court", ...listing(results) });
  const view = render(
    <>
      <AsSaveLands landed={false} then={then} />
      <TranscriptSearch {...props} />
    </>
  );
  return (landed: SearchResultLine[]) =>
    view.rerender(
      <>
        <AsSaveLands landed then={then} />
        <TranscriptSearch {...props} {...listing(landed)} />
      </>
    );
}

describe("the transcript search strip", () => {
  it("offers only the field and the Search button before a search", () => {
    renderStrip();

    expect(field()).toBeDefined();
    expect(screen.getByRole("button", { name: "Search" })).toBeDefined();
    for (const name of ["Previous result", "Next result", "Clear search"]) {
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
    await user.click(screen.getByRole("button", { name: "Next result" }));
    expect(props.onStep).toHaveBeenLastCalledWith(1);
    await user.click(screen.getByRole("button", { name: "Previous result" }));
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

  it("searches again when Search is pressed, rather than stepping", async () => {
    const user = userEvent.setup();
    const { props, update } = renderStrip();
    await user.type(field(), "court{Enter}");
    update({ query: "court", total: 3, current: 0 });

    await user.click(screen.getByRole("button", { name: "Search" }));

    expect(props.onSearch).toHaveBeenCalledTimes(2);
    expect(props.onSearch).toHaveBeenLastCalledWith("court");
    expect(props.onStep).not.toHaveBeenCalled();
  });

  it.each([
    ["Chrome and Firefox send it, while composing", { isComposing: true }],
    ["Safari sends it, once the composition has ended", { keyCode: 229 }],
  ])("does not step with the Enter that ends a composition, as %s", async (_, enter) => {
    const user = userEvent.setup();
    const { props, update } = renderStrip();
    await user.type(field(), "court{Enter}");
    update({ query: "court", total: 3, current: 0 });

    fireEvent.keyDown(field(), { key: "Enter", ...enter });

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
      screen
        .getByRole("button", { name: "Previous result" })
        .hasAttribute("disabled")
    ).toBe(true);
    expect(
      screen
        .getByRole("button", { name: "Next result" })
        .hasAttribute("disabled")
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

    await user.click(screen.getByRole("button", { name: "Clear search" }));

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
  }, 30_000);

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
      complete: false,
      ...listing([line("day-9:s1:0", day9, 0)]),
    });
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    within(screen.getByRole("list", { name: "Search results" }))
      .getByRole("button")
      .focus();

    update(
      listing([
        line("day-1:s1:0", "Day 1 · 0:13 · Judge", 0),
        line("day-9:s1:0", day9, 1),
      ])
    );
    await user.keyboard("{Enter}");

    expect(document.activeElement?.textContent).toContain(day9);
    expect(props.onChoose).toHaveBeenCalledWith(1);
  });

  it("keeps the results it lists, and focus, as a page of results from before them arrives, and offers those", async () => {
    const user = userEvent.setup();
    const line = (day: number, n: number, place: number) => ({
      key: `day-${day}:s${n}:0`,
      place,
      label: `Day ${day} · ${n}:00 · Judge`,
      before: "",
      match: "court",
      after: "",
    });
    const day9 = Array.from({ length: RESULTS_PER_PAGE }, (_, n) =>
      line(9, n, n)
    );
    const { update } = renderStrip({
      query: "court",
      complete: false,
      ...listing(day9),
    });
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    const results = () =>
      within(screen.getByRole("list", { name: "Search results" })).getAllByRole(
        "button"
      );
    results()[RESULTS_PER_PAGE - 1].focus();

    update(
      listing([
        ...Array.from({ length: RESULTS_PER_PAGE + 5 }, (_, n) =>
          line(1, n, n)
        ),
        ...day9.map((each, n) => ({
          ...each,
          place: RESULTS_PER_PAGE + 5 + n,
        })),
      ])
    );

    expect(results()).toHaveLength(RESULTS_PER_PAGE);
    expect(results()[0].textContent).toContain("Day 9 · 0:00");
    expect(document.activeElement?.textContent).toContain(
      `Day 9 · ${RESULTS_PER_PAGE - 1}:00`
    );

    await user.click(
      screen.getByRole("button", { name: `Show ${RESULTS_PER_PAGE} earlier` })
    );
    expect(results()).toHaveLength(2 * RESULTS_PER_PAGE);
    expect(results()[0].textContent).toContain("Day 1 · 5:00");
    expect(document.activeElement).toBe(results()[0]);

    await user.click(screen.getByRole("button", { name: "Show 5 earlier" }));
    expect(results()).toHaveLength(2 * RESULTS_PER_PAGE + 5);
    expect(results()[0].textContent).toContain("Day 1 · 0:00");
    expect(screen.queryByRole("button", { name: /earlier$/ })).toBeNull();
  });

  it("lists one page again once the list is hidden and shown, however many it listed before", async () => {
    const user = userEvent.setup();
    renderStrip({ query: "court", total: RESULTS_PER_PAGE * 3, current: 0 });
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    await user.click(
      screen.getByRole("button", { name: `Show ${RESULTS_PER_PAGE} more` })
    );

    await user.click(screen.getByRole("button", { name: "Hide results" }));
    await user.click(screen.getByRole("button", { name: "Show all results" }));

    expect(listedResults()).toHaveLength(RESULTS_PER_PAGE);
  });

  it("keeps its page for the results still to come below once Show earlier adds those above", async () => {
    const user = userEvent.setup();
    const { update } = renderStrip({
      query: "court",
      complete: false,
      ...listing(dayLines(2, 50)),
    });
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    update(listing([...dayLines(1, 20), ...dayLines(2, 50)]));
    await user.click(screen.getByRole("button", { name: "Show 20 earlier" }));

    update(
      listing([...dayLines(1, 20), ...dayLines(2, 50), ...dayLines(3, 130)])
    );

    expect(listedResults()).toHaveLength(RESULTS_PER_PAGE + 20);
    expect(listedResults()[0].textContent).toContain("Day 1 · 0:00");
    expect(screen.getByRole("button", { name: "Show 80 more" })).toBeDefined();
  });

  it("lists from the start again once the list is hidden and shown", async () => {
    const user = userEvent.setup();
    const line = (n: number) => ({
      key: `day-2:s${n}:0`,
      place: n,
      label: `Day 2 · ${n}:00 · Judge`,
      before: "",
      match: "court",
      after: "",
    });
    const { update } = renderStrip({
      query: "court",
      complete: false,
      ...listing([line(0)]),
    });
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    update(
      listing([
        { ...line(0), key: "day-1:s0:0", label: "Day 1 · 0:00 · Judge" },
        { ...line(0), place: 1 },
      ])
    );
    expect(
      screen.getByRole("button", { name: "Show 1 earlier" })
    ).toBeDefined();

    await user.click(screen.getByRole("button", { name: "Hide results" }));
    await user.click(screen.getByRole("button", { name: "Show all results" }));

    const results = within(
      screen.getByRole("list", { name: "Search results" })
    ).getAllByRole("button");
    expect(results).toHaveLength(2);
    expect(results[0].textContent).toContain("Day 1 · 0:00");
  });

  it("keeps its place in the list when the first result it lists goes", async () => {
    const user = userEvent.setup();
    const line = (n: number, place = n) => ({
      key: `day-1:s${n}:0`,
      place,
      label: `Day 1 · ${n}:00 · Judge`,
      before: "",
      match: "court",
      after: "",
    });
    const all = Array.from({ length: RESULTS_PER_PAGE + 20 }, (_, n) =>
      line(n)
    );
    const { update } = renderStrip({
      query: "court",
      complete: false,
      ...listing(all.slice(RESULTS_PER_PAGE)),
    });
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    update(listing(all));
    expect(
      screen.getByRole("button", { name: `Show ${RESULTS_PER_PAGE} earlier` })
    ).toBeDefined();

    update(
      listing(
        all
          .filter((_, n) => n !== RESULTS_PER_PAGE)
          .map((each, place) => ({ ...each, place }))
      )
    );

    const results = within(
      screen.getByRole("list", { name: "Search results" })
    ).getAllByRole("button");
    expect(results[0].textContent).toContain(
      `Day 1 · ${RESULTS_PER_PAGE + 1}:00`
    );
  });

  it("keeps the result with focus where it is in the list as results come in among those listed, and offers those it moves up out of it", async () => {
    const user = userEvent.setup();
    const half = RESULTS_PER_PAGE / 2;
    const { update } = renderStrip({
      query: "court",
      complete: false,
      ...listing([...dayLines(1, half), ...dayLines(9, half)]),
    });
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    listedResults()[RESULTS_PER_PAGE - 10].focus();

    update(
      listing([
        ...dayLines(1, half),
        ...dayLines(5, RESULTS_PER_PAGE),
        ...dayLines(9, half),
      ])
    );

    expect(listedResults()).toHaveLength(RESULTS_PER_PAGE);
    expect(document.activeElement).toBe(listedResults()[RESULTS_PER_PAGE - 10]);
    expect(document.activeElement?.textContent).toContain(
      `Day 9 · ${half - 10}:00`
    );
    expect(
      screen.getByRole("button", { name: `Show ${RESULTS_PER_PAGE} earlier` })
    ).toBeDefined();
  });

  it("keeps the result with focus, and lists from the first result, as results before it go", async () => {
    const user = userEvent.setup();
    const { update } = renderStrip({
      query: "court",
      ...listing(dayLines(1, 10)),
    });
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    listedResults()[5].focus();

    update(listing(dayLines(1, 10).slice(3)));

    expect(listedResults()).toHaveLength(7);
    expect(listedResults()[0].textContent).toContain("Day 1 · 3:00");
    expect(document.activeElement?.textContent).toContain("Day 1 · 5:00");
  });

  it("keeps the last result before the one with focus where it is, and moves focus on to the next, as that one and results before the list go", async () => {
    const user = userEvent.setup();
    const half = RESULTS_PER_PAGE / 2;
    const { update } = renderStrip({
      query: "court",
      complete: false,
      ...listing([...dayLines(1, half), ...dayLines(9, half)]),
    });
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    listedResults()[RESULTS_PER_PAGE - 10].focus();
    const fifth = dayLines(5, RESULTS_PER_PAGE);
    update(listing([...dayLines(1, half), ...fifth, ...dayLines(9, half)]));
    expect(listedResults()[0].textContent).toContain(`Day 5 · ${half}:00`);

    update(
      listing([
        ...dayLines(1, half),
        ...fifth.slice(10),
        ...dayLines(9, half).filter((_, n) => n !== half - 10),
      ])
    );

    expect(listedResults()[0].textContent).toContain(`Day 5 · ${half}:00`);
    expect(document.activeElement).toBe(listedResults()[RESULTS_PER_PAGE - 10]);
    expect(document.activeElement?.textContent).toContain(
      `Day 9 · ${half - 9}:00`
    );
  });

  it("moves focus on to the result after the last one kept before it, as results before it go too", async () => {
    const user = userEvent.setup();
    const { update } = renderStrip({
      query: "court",
      ...listing(dayLines(1, 5)),
    });
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    listedResults()[2].focus();

    update(listing(dayLines(1, 5).filter((_, n) => n !== 0 && n !== 2)));

    expect(listedResults()).toHaveLength(3);
    expect(document.activeElement).toBe(listedResults()[1]);
    expect(document.activeElement?.textContent).toContain("Day 1 · 3:00");
  });

  it("starts the list at the first result after the one with focus still found, and moves focus there, once none up to it is", async () => {
    const user = userEvent.setup();
    const [alpha, bravo, charlie] = dayLines(1, 3);
    const { update } = renderStrip({
      query: "court",
      ...listing([alpha, bravo, charlie]),
    });
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    listedResults()[0].focus();
    update(listing([...dayLines(0, 2), alpha, bravo, charlie]));

    update(listing([bravo, charlie]));

    expect(listedResults()).toHaveLength(2);
    expect(document.activeElement).toBe(listedResults()[0]);
    expect(document.activeElement?.textContent).toContain("Day 1 · 1:00");
  });

  it("starts the list at the first result after its first still found, once a save takes that one away with no line in focus", async () => {
    const user = userEvent.setup();
    const [alpha, bravo, charlie] = dayLines(1, 3);
    const { update } = renderStrip({
      query: "court",
      ...listing([alpha, bravo, charlie]),
    });
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    field().focus();
    update(listing([dayLine(0, 0), alpha, bravo, charlie]));

    update(listing([bravo, charlie]));

    expect(listedResults()).toHaveLength(2);
    expect(listedResults()[0].textContent).toContain("Day 1 · 1:00");
  });

  it.each([
    0, 1,
  ])("moves focus from line %s to the result just before the lines listed, once a save takes them all and none is left after them", async (line) => {
    const user = userEvent.setup();
    const day2 = dayLines(2, 2);
    const { update } = renderStrip({ query: "court", ...listing(day2) });
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    listedResults()[line].focus();
    update(listing([...dayLines(1, 3), ...day2]));

    update(listing(dayLines(1, 3)));

    expect(listedResults()).toHaveLength(3);
    expect(document.activeElement).toBe(listedResults()[2]);
    expect(document.activeElement?.textContent).toContain("Day 1 · 2:00");
  });

  it("ends the list with the last result, and moves focus there, once a save takes every line listed and none is left from where it started", async () => {
    const user = userEvent.setup();
    const day2 = dayLines(2, 1);
    const day1 = dayLines(1, RESULTS_PER_PAGE + 50);
    const { update } = renderStrip({ query: "court", ...listing(day2) });
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    listedResults()[0].focus();
    update(listing([...day1, ...day2]));

    update(listing(day1));

    expect(listedResults()).toHaveLength(RESULTS_PER_PAGE);
    expect(listedResults()[0].textContent).toContain("Day 1 · 50:00");
    expect(document.activeElement?.textContent).toContain(
      `Day 1 · ${RESULTS_PER_PAGE + 49}:00`
    );
    expect(
      screen.getByRole("button", { name: "Show 50 earlier" })
    ).toBeDefined();
  });

  it("lists from the first result once results come in again after a save has taken them all", async () => {
    const user = userEvent.setup();
    const day2 = dayLines(2, 2);
    const { update } = renderStrip({ query: "court", ...listing(day2) });
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    update(listing([dayLine(1, 0), ...day2]));
    update(listing([]));

    update(listing(dayLines(3, 2)));

    expect(listedResults()).toHaveLength(2);
    expect(listedResults()[0].textContent).toContain("Day 3 · 0:00");
    expect(screen.queryByRole("button", { name: /earlier/ })).toBeNull();
  });

  it("leaves focus where something else puts it as a save takes away the result of the line with focus", async () => {
    const user = userEvent.setup();
    const land = renderAfter(
      () => screen.getByRole("textbox", { name: "Elsewhere" }).focus(),
      dayLines(1, 3)
    );
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    listedResults()[1].focus();

    land(dayLines(1, 3).filter((_, n) => n !== 1));

    expect(document.activeElement).toBe(
      screen.getByRole("textbox", { name: "Elsewhere" })
    );
  });

  it("leaves focus alone as a save lands, while the result of the line that had it is still there", async () => {
    const user = userEvent.setup();
    const land = renderAfter(
      () => (document.activeElement as HTMLElement | null)?.blur(),
      dayLines(1, 4)
    );
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    listedResults()[1].focus();

    land(dayLines(1, 4).filter((_, n) => n !== 3));

    expect(document.activeElement).toBe(document.body);
  });

  it("keeps its first result in place as results come in among those listed, once focus has left the list", async () => {
    const user = userEvent.setup();
    const { update } = renderStrip({
      query: "court",
      complete: false,
      ...listing([dayLine(1, 0), ...dayLines(9, 2)]),
    });
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    await user.click(listedResults()[2]);
    await user.click(field());

    update(listing([dayLine(1, 0), ...dayLines(5, 3), ...dayLines(9, 2)]));

    expect(listedResults()[0].textContent).toContain("Day 1 · 0:00");
    expect(screen.queryByRole("button", { name: /earlier$/ })).toBeNull();
  });

  it.each([
    ["moves focus", (button: HTMLElement) => userEvent.click(button)],
    [
      "leaves focus on a result, as Safari's does",
      async (button: HTMLElement) => {
        fireEvent.click(button);
      },
    ],
  ])("moves the list on with a click that %s", async (_, click) => {
    const user = userEvent.setup();
    const day9 = dayLines(9, RESULTS_PER_PAGE);
    const { update } = renderStrip({
      query: "court",
      complete: false,
      ...listing(day9),
    });
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    update(listing([...dayLines(1, 5), ...day9]));
    listedResults()[RESULTS_PER_PAGE - 1].focus();

    await click(screen.getByRole("button", { name: "Show 5 earlier" }));

    expect(listedResults()).toHaveLength(RESULTS_PER_PAGE + 5);
    expect(listedResults()[0].textContent).toContain("Day 1 · 0:00");

    listedResults()[RESULTS_PER_PAGE].focus();
    await click(screen.getByRole("button", { name: "Hide results" }));
    update(listing([...dayLines(0, 1), ...dayLines(1, 5), ...day9]));
    await click(screen.getByRole("button", { name: "Show all results" }));

    expect(listedResults()[0].textContent).toContain("Day 0 · 0:00");
  });

  it.each([
    [
      "on Search, where its click puts it",
      (button: HTMLElement) => userEvent.click(button),
      () => screen.getByRole("button", { name: "Search" }),
    ],
    [
      "in the field, as Safari's click leaves it on the result",
      async (button: HTMLElement) => {
        fireEvent.click(button);
      },
      field,
    ],
  ])("lists a search again from its first result when Search is clicked from a result, with focus %s", async (_, click, focused) => {
    const user = userEvent.setup();
    const { props, update } = renderStrip();
    await user.type(field(), "court{Enter}");
    const day9 = dayLines(9, RESULTS_PER_PAGE);
    update({ query: "court", complete: false, ...listing(day9) });
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    update(listing([...dayLines(1, 5), ...day9]));
    listedResults()[11].focus();

    await click(screen.getByRole("button", { name: "Search" }));
    update(listing([...dayLines(1, 5), ...day9]));

    expect(props.onSearch).toHaveBeenLastCalledWith("court");
    expect(document.activeElement).toBe(focused());
    expect(listedResults()[0].textContent).toContain("Day 1 · 0:00");
    expect(listedResults()).toHaveLength(RESULTS_PER_PAGE);
  });

  it("counts the results it offers above and below those it lists", async () => {
    const user = userEvent.setup();
    const day9 = dayLines(9, RESULTS_PER_PAGE + 50);
    const { update } = renderStrip({
      query: "court",
      complete: false,
      ...listing(day9),
    });
    await user.click(screen.getByRole("button", { name: "Show all results" }));

    update(listing([...dayLines(1, 5), ...day9]));

    expect(listedResults()[0].textContent).toContain("Day 9 · 0:00");
    expect(
      screen.getByRole("button", { name: "Show 5 earlier" })
    ).toBeDefined();
    expect(screen.getByRole("button", { name: "Show 50 more" })).toBeDefined();
  });

  it("lists from the first result again when every result it lists goes", async () => {
    const user = userEvent.setup();
    const { update } = renderStrip({
      query: "court",
      complete: false,
      ...listing(dayLines(9, 3)),
    });
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    update(listing([...dayLines(1, 5), ...dayLines(9, 3)]));
    expect(
      screen.getByRole("button", { name: "Show 5 earlier" })
    ).toBeDefined();

    update(listing(dayLines(1, 5)));

    expect(listedResults()).toHaveLength(5);
    expect(listedResults()[0].textContent).toContain("Day 1 · 0:00");
    expect(screen.queryByRole("button", { name: /earlier$/ })).toBeNull();
  });

  it("keeps focus on its button as the list is hidden with a click that leaves focus on a result, as Safari's does", async () => {
    const user = userEvent.setup();
    renderStrip({ query: "court", ...listing(dayLines(1, 3)) });
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    listedResults()[1].focus();

    fireEvent.click(screen.getByRole("button", { name: "Hide results" }));

    expect(screen.queryByRole("list", { name: "Search results" })).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Show all results" })
    );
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

  it("lists only as many more results as Show more offers while more come in", async () => {
    const user = userEvent.setup();
    const { update } = renderStrip({
      query: "court",
      total: RESULTS_PER_PAGE + 50,
      current: 0,
      complete: false,
    });
    await user.click(screen.getByRole("button", { name: "Show all results" }));

    await user.click(screen.getByRole("button", { name: "Show 50 more" }));
    update({ total: RESULTS_PER_PAGE + 100 });

    expect(listedResults()).toHaveLength(RESULTS_PER_PAGE + 50);
    expect(screen.getByRole("button", { name: "Show 50 more" })).toBeDefined();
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

    await user.click(screen.getByRole("button", { name: "Clear search" }));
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

// What the workspace's draw adds to the live strip (workspace-9, prototype 2426-2453). The live
// strip's logic is the suite above, run through this wrapper.
describe("the workspace's search strip", () => {
  it("is a search region named Search the transcript, with a hidden label and a placeholder", () => {
    renderStrip();

    const input = field() as HTMLInputElement;
    expect(form()).toBeDefined();
    expect(input.placeholder).toBe("Search the transcript");
    expect(input.getAttribute("autocomplete")).toBe("off");
    const label = document.querySelector(`label[for="${input.id}"]`);
    expect(label?.className).toContain("sr-only");
  });

  it("describes the field with how Enter works", () => {
    renderStrip();

    const input = field();
    const help = document.getElementById(
      input.getAttribute("aria-describedby") ?? ""
    );
    expect(help?.textContent).toBe(
      "Press Enter to search, then Enter for the next result and Shift+Enter for the previous one."
    );
    expect(help?.className).toContain("sr-only");
  });

  it("names what Previous, Next and Clear act on, without changing what they show", () => {
    renderStrip({
      query: "court",
      ...listing([dayLine(1, 1), dayLine(1, 2)]),
    });

    expect(
      screen.getByRole("button", { name: "Previous result" }).textContent
    ).toBe("Previous");
    expect(
      screen.getByRole("button", { name: "Next result" }).textContent
    ).toBe("Next");
    expect(
      screen.getByRole("button", { name: "Clear search" }).textContent
    ).toBe("Clear");
  });

  it("shows a too-short search as an error the field is described by, with an icon", () => {
    renderStrip({ query: "a", valid: false });

    const input = field();
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const message = screen.getByText("Enter at least 2 letters or numbers.");
    expect((input.getAttribute("aria-describedby") ?? "").split(" ")).toContain(
      message.id
    );
    expect(message.querySelector("svg[aria-hidden='true']")).not.toBeNull();
  });

  it("does not mark the field invalid for a valid search", () => {
    renderStrip({ query: "court", ...listing([dayLine(1, 1)]) });

    expect(field().getAttribute("aria-invalid")).toBeNull();
  });

  it("keeps Show all results with aria-expanded and aria-controls on the list", async () => {
    const user = userEvent.setup();
    renderStrip({ query: "court", ...listing([dayLine(1, 1), dayLine(2, 4)]) });

    const toggle = screen.getByRole("button", { name: "Show all results" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await user.click(toggle);

    const opened = screen.getByRole("button", { name: "Hide results" });
    expect(opened.getAttribute("aria-expanded")).toBe("true");
    const region = document.getElementById(
      opened.getAttribute("aria-controls") ?? ""
    );
    expect(
      region?.contains(screen.getByRole("list", { name: "Search results" }))
    ).toBe(true);
  });

  it("names the place of each result and marks the match with a mark that also has an underline", async () => {
    const user = userEvent.setup();
    renderStrip({
      query: "court",
      current: 1,
      ...listing([dayLine(1, 1), dayLine(2, 4)]),
    });
    await user.click(screen.getByRole("button", { name: "Show all results" }));

    const rows = listedResults();
    expect(rows[1].textContent).toContain("Day 2 · 4:00 · Judge");
    const mark = rows[1].querySelector("mark") as HTMLElement;
    expect(mark.textContent).toBe("court");
    // Yellow, plus an underline that does not depend on colour (S-3.5).
    expect(mark.className).toContain("bg-yellow-");
    expect(mark.className).toContain(":underline");
    expect(rows[1].getAttribute("aria-current")).toBe("true");
    expect(rows[0].getAttribute("aria-current")).toBeNull();
    // The current result is not told by tint alone.
    expect(rows[1].className).toContain("border-l-primary");
  });

  it("says how many of the results are listed when there are more", async () => {
    const user = userEvent.setup();
    const results = Array.from({ length: RESULTS_PER_PAGE + 30 }, (_, n) =>
      dayLine(1, n)
    );
    renderStrip({ query: "court", ...listing(results) });
    await user.click(screen.getByRole("button", { name: "Show all results" }));

    expect(
      screen.getByText(
        `Showing the first ${RESULTS_PER_PAGE} of ${results.length}.`
      )
    ).toBeDefined();
    expect(screen.getByRole("button", { name: "Show 30 more" })).toBeDefined();
  });

  it("does not say that when every result is listed", async () => {
    const user = userEvent.setup();
    renderStrip({ query: "court", ...listing([dayLine(1, 1), dayLine(1, 2)]) });
    await user.click(screen.getByRole("button", { name: "Show all results" }));

    expect(screen.queryByText(/^Showing/)).toBeNull();
  });

  it("steps with Enter and Shift+Enter in the field", async () => {
    const user = userEvent.setup();
    const { props } = renderStrip({
      query: "court",
      ...listing([dayLine(1, 1), dayLine(1, 2)]),
    });
    await user.type(field(), "court");

    await user.keyboard("{Enter}");
    expect(props.onStep).toHaveBeenLastCalledWith(1);
    await user.keyboard("{Shift>}{Enter}{/Shift}");
    expect(props.onStep).toHaveBeenLastCalledWith(-1);
    expect(props.onSearch).not.toHaveBeenCalled();
  });
});
