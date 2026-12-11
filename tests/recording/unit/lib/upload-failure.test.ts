import { describe, expect, it } from "vitest";
import {
  SUBMIT_UNCONFIRMED_ERROR,
  TOO_LARGE_ERROR,
  UPLOAD_FAILED_ERROR,
} from "@/lib/recording/upload-contract";
import {
  failureFromResponse,
  NO_ANSWER,
  SIGNED_OUT,
  shortReference,
  spokenReference,
  TOO_MANY,
  UNAVAILABLE,
} from "@/lib/recording/upload-failure";

// DIAAT-460: what /api/upload's answer means for the judge.
describe("failureFromResponse", () => {
  const TOO_LONG =
    "The recording is 5 hours long. Recordings can be at most 4 hours.";

  it.each([
    400, 403, 404, 413, 422,
  ])("shows the route's own words about the file or the hearing (%i)", (status) => {
    expect(failureFromResponse(status, { error: TOO_LONG })).toEqual({
      kind: "refused",
      title: "The recording has not been added",
      message: TOO_LONG,
      retry: false,
      showReference: false,
    });
  });

  it.each([
    [422, UPLOAD_FAILED_ERROR],
    [403, UPLOAD_FAILED_ERROR],
    [413, TOO_LARGE_ERROR],
  ])("keeps the route's fixed words for a failure that is not about the file to itself (%i)", (status, error) => {
    expect(failureFromResponse(status, { error })).toBe(UNAVAILABLE);
  });

  it("asks a judge whose session has ended to sign in again", () => {
    expect(failureFromResponse(401, { error: "Not signed in" })).toBe(
      SIGNED_OUT
    );
  });

  it("says to wait after too many uploads in an hour", () => {
    expect(failureFromResponse(429, { error: UPLOAD_FAILED_ERROR })).toBe(
      TOO_MANY
    );
  });

  it.each([
    400, 409, 500, 502, 503,
  ])("says to try again later for any other answer of the route's (%i)", (status) => {
    expect(
      failureFromResponse(status, {
        error: UPLOAD_FAILED_ERROR,
        request_id: "3f2a9c1b-7d4e-4b8a-9c2d-1e5f6a7b8c9d",
      })
    ).toBe(UNAVAILABLE);
  });

  it("looks for the recording when the route could not tell whether it was added", () => {
    expect(failureFromResponse(502, { error: SUBMIT_UNCONFIRMED_ERROR })).toBe(
      NO_ANSWER
    );
  });

  it.each([
    ["no body", undefined],
    ["null", null],
    ["an empty error", { error: " " }],
    ["a body that is not the route's", { message: "Bad gateway" }],
  ])("cannot tell from %s whether the recording arrived", (_label, body) => {
    expect(failureFromResponse(502, body)).toBe(NO_ANSWER);
  });

  it.each([
    [
      409,
      {
        detail: {
          code: "context_changed",
          message: "Your access has changed.",
        },
      },
    ],
    [403, { detail: { code: "user_deactivated" } }],
    [403, { code: "context_required", error: "Choose a jurisdiction" }],
  ])("leaves a refusal about who the user is to the access notice (%i)", (status, body) => {
    expect(failureFromResponse(status, body)).toBeNull();
  });
});

describe("the upload's reference", () => {
  const reference = "3f2a9c1b-7d4e-4b8a-9c2d-1e5f6a7b8c9d";

  it("is shown as its first 8 characters, in two groups", () => {
    expect(shortReference(reference)).toBe("3F2A 9C1B");
  });

  it("is read out a character at a time", () => {
    expect(spokenReference(reference)).toBe("3 F 2 A 9 C 1 B");
  });
});
