import { afterEach, describe, expect, it, vi } from "vitest";

import {
  availabilityOfAnswer,
  memberOf,
  postJson,
  SUBMIT_PATH,
  wordOf,
} from "@/signup/signup-wire";

// The browser's reading of an answer from the sign-up routes: plain functions and the one fetch, no React.

afterEach(() => {
  vi.unstubAllGlobals();
});

const answer = (status: number, body: unknown) => ({
  status,
  retryAfter: null,
  body,
});

describe("availabilityOfAnswer", () => {
  it.each(["available", "taken", "reserved", "invalid"])(
    "reads the route's word %s from a 200",
    (word) => {
      expect(availabilityOfAnswer(answer(200, { status: word }))).toBe(word);
    },
  );

  it.each([
    ["no answer at all", undefined],
    ["a 503", answer(503, { status: "available" })],
    ["a 429", answer(429, { status: "available" })],
    ["a word the route does not say", answer(200, { status: "free" })],
    ["a body that is not an object", answer(200, "available")],
    ["no body", answer(200, undefined)],
  ])("is unanswerable for %s", (_name, given) => {
    expect(availabilityOfAnswer(given)).toBe("unanswerable");
  });
});

describe("memberOf and wordOf", () => {
  it("reads only an own member of an object", () => {
    expect(memberOf({ status: "x" }, "status")).toBe("x");
    expect(memberOf({}, "toString")).toBeUndefined();
    expect(memberOf(null, "status")).toBeUndefined();
    expect(memberOf("status", "length")).toBeUndefined();
    expect(wordOf({ status: "taken" })).toBe("taken");
  });
});

describe("postJson", () => {
  it("posts JSON to the same origin and reads the status, the wait and the body", async () => {
    const fetchStub = vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ status: "check-inbox" }), {
          status: 202,
          headers: { "content-type": "application/json", "retry-after": "7" },
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchStub);

    const result = await postJson(SUBMIT_PATH, { a: 1 });

    expect(result).toEqual({
      status: 202,
      retryAfter: "7",
      body: { status: "check-inbox" },
    });
    expect(fetchStub).toHaveBeenCalledWith(
      SUBMIT_PATH,
      expect.objectContaining({
        method: "POST",
        body: '{"a":1}',
        referrerPolicy: "same-origin",
      }),
    );
  });

  it("answers undefined, and does not throw, when the request never got an answer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("offline"))),
    );

    await expect(postJson(SUBMIT_PATH, {})).resolves.toBeUndefined();
  });
});
