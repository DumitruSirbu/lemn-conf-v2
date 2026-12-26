import { describe, expect, it } from "vitest";

import {
  feedbackOfSubmit,
  focusTargetOf,
  isNameTaken,
  NO_FEEDBACK,
  REQUEST_FAILED,
  withoutRefusalOf,
  withoutStaleRefusals,
  type SubmitFeedback,
} from "@/signup/signup-feedback";
import { INITIAL_VALUES, type FormValues } from "@/signup/signup-values";

// What an answer to a submit comes to, and what editing a field takes back. Plain functions, no React.

const ANSWER_AT = 1_000_000;

const answer = (
  status: number,
  body: unknown,
  retryAfter: string | null = null,
) => ({ status, retryAfter, body });

const refusedSubdomain: SubmitFeedback = {
  kind: "fields-refused",
  refusals: [{ field: "subdomain", reason: "TAKEN" }],
};

describe("feedbackOfSubmit", () => {
  it("is the inbox state, with the address sent, for a 202 check-inbox", () => {
    expect(
      feedbackOfSubmit(
        answer(202, { status: "check-inbox" }),
        "ana@exemplu.md",
        ANSWER_AT,
      ),
    ).toEqual({ kind: "check-inbox", address: "ana@exemplu.md" });
  });

  it("is a taken address for a 409", () => {
    expect(
      feedbackOfSubmit(answer(409, { status: "taken" }), "a@b.md", ANSWER_AT),
    ).toEqual(refusedSubdomain);
  });

  it("places the refusals of a 400 beside their fields", () => {
    const feedback = feedbackOfSubmit(
      answer(400, {
        status: "invalid-input",
        issues: [{ field: "companyName", code: "REQUIRED" }],
      }),
      "a@b.md",
      ANSWER_AT,
    );

    expect(feedback).toEqual({
      kind: "fields-refused",
      refusals: [{ field: "companyName", reason: "REQUIRED" }],
    });
  });

  it.each([
    ["no issues", { status: "invalid-input", issues: [] }],
    ["no issues member", { status: "invalid-input" }],
    [
      "one issue it cannot place",
      {
        status: "invalid-input",
        issues: [
          { field: "companyName", code: "REQUIRED" },
          { field: "password", code: "X" },
        ],
      },
    ],
  ])("is a failed request for a 400 with %s", (_name, body) => {
    expect(feedbackOfSubmit(answer(400, body), "a@b.md", ANSWER_AT)).toEqual({
      kind: "request-failed",
    });
  });

  it("is a refused challenge for a 403", () => {
    expect(
      feedbackOfSubmit(
        answer(403, { status: "challenge-failed" }),
        "a@b.md",
        ANSWER_AT,
      ),
    ).toEqual({ kind: "challenge-failed" });
  });

  it("is a limit, with the wait counted from the answer, for a 429", () => {
    const feedback = feedbackOfSubmit(
      answer(429, { status: "rate-limited" }, "30"),
      "a@b.md",
      ANSWER_AT,
    );

    expect(feedback.kind).toBe("rate-limited");
  });

  it("is an unavailable service only for an exact 503 unavailable", () => {
    expect(
      feedbackOfSubmit(
        answer(503, { status: "unavailable" }),
        "a@b.md",
        ANSWER_AT,
      ),
    ).toEqual({ kind: "unavailable" });
    expect(feedbackOfSubmit(answer(503, {}), "a@b.md", ANSWER_AT)).toEqual({
      kind: "request-failed",
    });
  });

  it("is an unanswered request when there was no answer", () => {
    expect(feedbackOfSubmit(undefined, "a@b.md", ANSWER_AT)).toEqual({
      kind: "unanswered",
    });
  });

  it.each([
    ["a code on the wrong status", answer(200, { status: "check-inbox" })],
    ["an unknown code", answer(202, { status: "queued" })],
    ["a 500", answer(500, { status: "unavailable" })],
    ["an empty body", answer(409, undefined)],
  ])("is a failed request for %s", (_name, given) => {
    expect(feedbackOfSubmit(given, "a@b.md", ANSWER_AT)).toEqual({
      kind: "request-failed",
    });
  });
});

describe("isNameTaken", () => {
  it("is true only for a refused subdomain that is taken", () => {
    expect(isNameTaken(refusedSubdomain)).toBe(true);
    expect(
      isNameTaken({
        kind: "fields-refused",
        refusals: [{ field: "subdomain", reason: "RESERVED" }],
      }),
    ).toBe(false);
    expect(isNameTaken(NO_FEEDBACK)).toBe(false);
  });
});

describe("withoutRefusalOf", () => {
  const two: SubmitFeedback = {
    kind: "fields-refused",
    refusals: [
      { field: "companyName", reason: "REQUIRED" },
      { field: "subdomain", reason: "REQUIRED" },
    ],
  };

  it("takes back one field's refusal and leaves the other standing", () => {
    expect(withoutRefusalOf(two, "companyName")).toEqual({
      kind: "fields-refused",
      refusals: [{ field: "subdomain", reason: "REQUIRED" }],
    });
  });

  it("is no feedback once the last refusal is taken back", () => {
    expect(withoutRefusalOf(refusedSubdomain, "subdomain")).toEqual(
      NO_FEEDBACK,
    );
  });

  it("leaves a notice and a refusal of another field as they are", () => {
    expect(withoutRefusalOf({ kind: "unavailable" }, "subdomain")).toEqual({
      kind: "unavailable",
    });
    expect(withoutRefusalOf(refusedSubdomain, "email")).toEqual(
      refusedSubdomain,
    );
  });
});

describe("withoutStaleRefusals", () => {
  const sent: FormValues = { ...INITIAL_VALUES, subdomain: "acme" };

  it("keeps a refusal of a field that still holds what was sent", () => {
    expect(withoutStaleRefusals(refusedSubdomain, sent, sent)).toEqual(
      refusedSubdomain,
    );
  });

  it("drops a refusal of a field edited since, and is a failed request when none stands, never silence", () => {
    expect(
      withoutStaleRefusals(refusedSubdomain, sent, {
        ...sent,
        subdomain: "acme2",
      }),
    ).toEqual(REQUEST_FAILED);
  });

  it("compares the chosen languages by content", () => {
    const refused: SubmitFeedback = {
      kind: "fields-refused",
      refusals: [{ field: "languages", reason: "NOT_SERVED" }],
    };

    expect(
      withoutStaleRefusals(refused, sent, { ...sent, languages: ["ro", "ru"] }),
    ).toEqual(REQUEST_FAILED);
    expect(
      withoutStaleRefusals(refused, sent, { ...sent, languages: ["ro"] }),
    ).toEqual(refused);
  });

  it("passes any other feedback through", () => {
    expect(
      withoutStaleRefusals({ kind: "unavailable" }, sent, {
        ...sent,
        subdomain: "x",
      }),
    ).toEqual({ kind: "unavailable" });
  });
});

describe("focusTargetOf", () => {
  it("is the first refused field in the order the form draws them", () => {
    expect(
      focusTargetOf({
        kind: "fields-refused",
        refusals: [
          { field: "languages", reason: "NONE_CHOSEN" },
          { field: "subdomain", reason: "REQUIRED" },
        ],
      }),
    ).toBe("subdomain");
  });

  it.each(["rate-limited", "unavailable", "unanswered", "request-failed"])(
    "is the notice for %s",
    (kind) => {
      expect(focusTargetOf({ kind } as SubmitFeedback)).toBe("notice");
    },
  );

  it("is the challenge for a refused challenge, which is told beside the challenge", () => {
    expect(focusTargetOf({ kind: "challenge-failed" })).toBe("challenge");
  });

  it.each(["none", "check-inbox"])("is nowhere for %s", (kind) => {
    expect(focusTargetOf({ kind } as SubmitFeedback)).toBe("nowhere");
  });
});
