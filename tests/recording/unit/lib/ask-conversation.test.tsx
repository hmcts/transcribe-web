import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COULD_NOT_FINISH } from "@/lib/ask/answer";
import { useAskConversation } from "@/lib/ask/use-ask-conversation";
import {
  answerAsItComes,
  answerResponse,
  apiSource,
  ndjson,
} from "../ask-fixtures";

// DIAAT-533: a conversation about one hearing, one question at a time.

const HEARING = "3f1d2c4b-0000-4000-8000-000000000001";

function conversation() {
  const announce = vi.fn();
  const onAnswered = vi.fn();
  const view = renderHook(() =>
    useAskConversation(HEARING, { announce, onAnswered })
  );
  return { ...view, announce, onAnswered };
}

function fetchGives(...responses: (Response | Error)[]) {
  const fetchMock = vi.fn();
  for (const response of responses) {
    if (response instanceof Error) fetchMock.mockRejectedValueOnce(response);
    else fetchMock.mockResolvedValueOnce(response);
  }
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe("a conversation about a hearing", () => {
  it("shows a question as searching, then the answer as it comes, then complete with its sources", async () => {
    const answer = answerAsItComes();
    fetchGives(answer.response);
    const { result, announce, onAnswered } = conversation();

    act(() => void result.current.ask("When did the lorry arrive?"));

    expect(result.current.turns).toEqual([
      expect.objectContaining({
        question: "When did the lorry arrive?",
        state: "searching",
        text: "",
      }),
    ]);
    expect(result.current.answering).toBe(true);
    expect(announce).toHaveBeenLastCalledWith("Searching");

    await act(async () => answer.say({ type: "text", text: "At six [1]" }));
    await waitFor(() =>
      expect(result.current.turns[0]).toMatchObject({
        state: "answering",
        text: "At six [1]",
      })
    );

    await act(async () => {
      answer.say({ type: "text", text: ", by the port [2]." });
      answer.say({ type: "sources", sources: [apiSource(1), apiSource(2)] });
      answer.say({ type: "done" });
    });
    await waitFor(() => expect(result.current.turns[0].state).toBe("done"));

    expect(result.current.turns[0]).toMatchObject({
      text: "At six [1], by the port [2].",
      sources: [
        expect.objectContaining({ n: 1 }),
        expect.objectContaining({ n: 2 }),
      ],
    });
    expect(result.current.answering).toBe(false);
    expect(announce).toHaveBeenLastCalledWith(
      "At six, by the port. 2 sources below."
    );
    expect(onAnswered).toHaveBeenCalledTimes(1);
  });

  it("keeps what an answer is, and shows the text the API gives in place of it", async () => {
    fetchGives(
      new Response(
        ndjson([
          { type: "text", text: "The ferry left at dawn." },
          { type: "tag", tag: "not_found" },
          { type: "replace", text: "Not here." },
          { type: "sources", sources: [] },
          { type: "done" },
        ])
      )
    );
    const { result, announce, onAnswered } = conversation();

    await act(async () => result.current.ask("When did the ferry leave?"));

    expect(result.current.turns).toEqual([
      {
        id: 1,
        question: "When did the ferry leave?",
        state: "done",
        text: "Not here.",
        sources: [],
        tag: "not_found",
      },
    ]);
    expect(onAnswered).toHaveBeenCalledWith(result.current.turns[0]);
    expect(announce).toHaveBeenLastCalledWith("Not here.");
  });

  it("shows an answer's tag while it's written", async () => {
    const answer = answerAsItComes();
    fetchGives(answer.response);
    const { result } = conversation();
    act(() => void result.current.ask("Is she credible?"));

    await act(async () => {
      answer.say({ type: "tag", tag: "for_you_to_decide" });
      answer.say({ type: "text", text: "That's for you [1]" });
    });

    await waitFor(() =>
      expect(result.current.turns[0]).toMatchObject({
        state: "answering",
        tag: "for_you_to_decide",
        text: "That's for you [1]",
      })
    );
  });

  it("says what it's told to after an answer", async () => {
    fetchGives(answerResponse(["At six [1]."], [apiSource(1)]));
    const { result, announce, onAnswered } = conversation();
    onAnswered.mockReturnValue("Playing Ms Ashby at 14:53");

    await act(async () => result.current.ask("Play her arrival"));

    expect(announce).toHaveBeenLastCalledWith(
      "At six. 1 source below. Playing Ms Ashby at 14:53"
    );
  });

  it("says one source below, or none, as the answer has", async () => {
    fetchGives(
      answerResponse(["Yes [1]."], [apiSource(1)]),
      answerResponse(["I couldn't find anything about that."])
    );
    const { result, announce } = conversation();

    await act(() => result.current.ask("Was it raised?"));
    expect(announce).toHaveBeenLastCalledWith("Yes. 1 source below.");

    await act(() => result.current.ask("Was the weather raised?"));
    expect(announce).toHaveBeenLastCalledWith(
      "I couldn't find anything about that."
    );
  });

  it("asks one question at a time", async () => {
    const answer = answerAsItComes();
    const fetchMock = fetchGives(answer.response);
    const { result } = conversation();

    act(() => void result.current.ask("First?"));
    act(() => void result.current.ask("Second?"));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.turns.map((turn) => turn.question)).toEqual([
      "First?",
    ]);
  });

  it("asks the next question once an answer is complete", async () => {
    const fetchMock = fetchGives(
      answerResponse(["Yes [1]."], [apiSource(1)]),
      answerResponse(["No [2]."], [apiSource(2)])
    );
    const { result } = conversation();

    await act(() => result.current.ask("First?"));
    await act(() => result.current.ask("Second?"));

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.turns.map((turn) => turn.state)).toEqual([
      "done",
      "done",
    ]);
  });

  it("says why an answer failed, with the API's words", async () => {
    fetchGives(
      new Response(
        `${JSON.stringify({ type: "text", text: "The lorry" })}\n${JSON.stringify({ type: "error", message: "The answer was too long to finish." })}\n`
      )
    );
    const { result, announce, onAnswered } = conversation();

    await act(() => result.current.ask("When?"));

    expect(result.current.turns[0]).toMatchObject({
      state: "failed",
      text: "The lorry",
      problem: "The answer was too long to finish.",
    });
    expect(announce).toHaveBeenLastCalledWith(
      "The answer was too long to finish."
    );
    expect(onAnswered).not.toHaveBeenCalled();
  });

  it("says why a question was refused, with the route's words", async () => {
    fetchGives(
      Response.json(
        { error: "You've asked a lot of questions. Try again later." },
        { status: 429 }
      )
    );
    const { result, announce } = conversation();

    await act(() => result.current.ask("When?"));

    expect(result.current.turns[0]).toMatchObject({
      state: "failed",
      problem: "You've asked a lot of questions. Try again later.",
    });
    expect(announce).toHaveBeenLastCalledWith(
      "You've asked a lot of questions. Try again later."
    );
  });

  it("says the answer couldn't be finished when the network fails", async () => {
    fetchGives(new TypeError("Failed to fetch"));
    const { result } = conversation();

    await act(() => result.current.ask("When?"));

    expect(result.current.turns[0]).toMatchObject({
      state: "failed",
      problem: COULD_NOT_FINISH,
    });
  });

  it("stops an answer where it is, with no sources, and takes nothing that comes after", async () => {
    const answer = answerAsItComes();
    const fetchMock = fetchGives(answer.response);
    const { result, announce, onAnswered } = conversation();
    act(() => void result.current.ask("When?"));
    await act(async () => answer.say({ type: "text", text: "The lorry" }));
    await waitFor(() => expect(result.current.turns[0].text).toBe("The lorry"));

    act(() => result.current.stop());

    expect(result.current.turns[0]).toMatchObject({
      state: "stopped",
      text: "The lorry",
      sources: [],
    });
    expect(result.current.answering).toBe(false);
    expect(announce).toHaveBeenLastCalledWith("Stopped");
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    await act(async () => {
      answer.say({ type: "text", text: " arrived [1]." });
      answer.say({ type: "sources", sources: [apiSource(1)] });
      answer.say({ type: "done" });
    });
    expect(result.current.turns[0]).toMatchObject({
      state: "stopped",
      text: "The lorry",
    });
    expect(onAnswered).not.toHaveBeenCalled();
  });

  it("does nothing when asked to stop with no answer being written", () => {
    const { result, announce } = conversation();

    act(() => result.current.stop());

    expect(announce).not.toHaveBeenCalled();
  });

  it("starts again with no questions, stopping an answer being written, which can't come back", async () => {
    const answer = answerAsItComes();
    const fetchMock = fetchGives(answer.response);
    const { result } = conversation();
    act(() => void result.current.ask("When?"));

    act(() => result.current.clear());

    expect(result.current.turns).toEqual([]);
    expect(result.current.answering).toBe(false);
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    await act(async () => {
      answer.say({ type: "text", text: "At six [1]." });
      answer.say({ type: "done" });
    });
    expect(result.current.turns).toEqual([]);
  });

  it("stops an answer being written when the page goes", () => {
    const answer = answerAsItComes();
    const fetchMock = fetchGives(answer.response);
    const { result, unmount } = conversation();
    act(() => void result.current.ask("When?"));

    unmount();

    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
  });
});

describe("a follow-up answered here (DIAAT-535)", () => {
  const PASSAGE = {
    n: 1,
    dayId: "day-1",
    day: "",
    segmentId: "day-1-s1",
    startTime: 3,
    speaker: "Speaker 1",
    text: "Passage 1.",
    checkWords: false,
  };

  it("is a complete turn at once, numbered after the last, with nothing asked of the API", () => {
    const fetchMock = fetchGives();
    const { result, announce, onAnswered } = conversation();

    act(() =>
      result.current.answerHere("play that", (id) => ({
        text: `Playing Speaker 1 at 0:03 [${id}].`,
        sources: [PASSAGE],
      }))
    );

    expect(result.current.turns).toEqual([
      {
        id: 1,
        question: "play that",
        state: "done",
        text: "Playing Speaker 1 at 0:03 [1].",
        sources: [PASSAGE],
      },
    ]);
    expect(result.current.answering).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
    expect(onAnswered).not.toHaveBeenCalled();
  });

  it("isn't answered while another answer is being written", () => {
    const answer = answerAsItComes();
    fetchGives(answer.response);
    const { result } = conversation();
    act(() => void result.current.ask("When did the lorry arrive?"));
    const compose = vi.fn(() => ({ text: "Playing", sources: [] }));

    act(() => result.current.answerHere("play that", compose));

    expect(compose).not.toHaveBeenCalled();
    expect(result.current.turns).toHaveLength(1);
  });
});
