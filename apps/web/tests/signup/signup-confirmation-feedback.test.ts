import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  followableLoginUrl,
  focusTargetOf,
  isRetryOffered,
  resolutionOfConfirmation,
  resolutionOfRead,
  type AnswerContext,
  type Feedback,
} from "@/signup/signup-confirmation-feedback";
import { GAVE_UP_STATUS, type Answer } from "@/signup/signup-wire";

/**
 * M23 W5-S5, plan section 10: what the confirmation page makes of an answer. The rule that matters is one-sided: an
 * answer that cannot be placed after a confirmation was sent is `unsettled`, and never a notice that says nothing was
 * changed.
 */

const APEX = "tenants.example";
const CONTEXT: AnswerContext = {
  tenantApex: APEX,
  hasAttempted: false,
  nowMs: 0,
};
const AFTER_AN_ATTEMPT: AnswerContext = { ...CONTEXT, hasAttempted: true };
const LOGIN = `https://acme.${APEX}/ro/account/login`;

const answer = (status: number, body?: unknown, retryAfter = null): Answer => ({
  status,
  retryAfter,
  body,
});

describe("the confirmation's answers", () => {
  it("follows a login address under the apex", () => {
    expect(
      resolutionOfConfirmation(
        answer(200, { outcome: "go-to-login", loginUrl: LOGIN }),
        CONTEXT,
      ),
    ).toEqual({ kind: "go-to-login", loginUrl: LOGIN });
  });

  it("tells a service that was not there as such before an attempt, and as unsettled after one", () => {
    const unavailable = answer(503, { status: "unavailable" });

    expect(resolutionOfConfirmation(unavailable, CONTEXT)).toEqual({
      kind: "feedback",
      feedback: { kind: "unavailable" },
    });
    expect(resolutionOfConfirmation(unavailable, AFTER_AN_ATTEMPT)).toEqual({
      kind: "ended",
      ending: "unsettled",
    });
  });

  it("is unsettled for no answer, a request given up on, and every server error", () => {
    const unsettled = { kind: "ended", ending: "unsettled" };

    expect(resolutionOfConfirmation(undefined, CONTEXT)).toEqual(unsettled);
    expect(resolutionOfConfirmation(answer(GAVE_UP_STATUS), CONTEXT)).toEqual(
      unsettled,
    );
    fc.assert(
      fc.property(
        fc.integer({ min: 500, max: 599 }),
        fc.anything(),
        (status, body) => {
          const resolved = resolutionOfConfirmation(
            answer(status, body),
            CONTEXT,
          );
          const isOurUnavailable =
            status === 503 &&
            typeof body === "object" &&
            body !== null &&
            (body as { status?: unknown }).status === "unavailable";
          expect(resolved).toEqual(
            isOurUnavailable
              ? { kind: "feedback", feedback: { kind: "unavailable" } }
              : unsettled,
          );
        },
      ),
    );
  });

  it("is never an end for a 200 it cannot read: over any body, the page says unsettled and follows nothing", () => {
    fc.assert(
      fc.property(fc.anything(), (body) => {
        const resolved = resolutionOfConfirmation(answer(200, body), CONTEXT);
        if (resolved.kind === "go-to-login") {
          expect(followableLoginUrl(resolved.loginUrl, APEX)).toBe(
            resolved.loginUrl,
          );
        }
        expect(["ready", "go-to-login", "ended", "feedback"]).toContain(
          resolved.kind,
        );
      }),
    );
  });

  it("is a failed request, with the link kept, for a refusal below 500 that no word explains", () => {
    for (const status of [400, 403, 404, 413, 415]) {
      expect(
        resolutionOfConfirmation(answer(status, { status: "x" }), CONTEXT),
      ).toEqual({ kind: "feedback", feedback: { kind: "request-failed" } });
    }
  });
});

describe("the read's answers", () => {
  it("never ends the page for an answer it cannot place: the read changes nothing, so it is a request to repeat", () => {
    for (const read of [
      answer(200, { outcome: "x" }),
      answer(200, "text"),
      answer(500),
      answer(503, { status: "unsettled" }),
      answer(400, { status: "invalid-request" }),
    ]) {
      expect(resolutionOfRead(read, CONTEXT)).toEqual({
        kind: "feedback",
        feedback: { kind: "request-failed" },
      });
    }
  });

  it("is a lost connection for no answer, and a failed request for one given up on, since the connection is not known to be down", () => {
    expect(resolutionOfRead(undefined, CONTEXT)).toEqual({
      kind: "feedback",
      feedback: { kind: "unanswered" },
    });
    expect(resolutionOfRead(answer(GAVE_UP_STATUS), CONTEXT)).toEqual({
      kind: "feedback",
      feedback: { kind: "request-failed" },
    });
  });

  it("needs all three members of the summary to be text", () => {
    const ready = { outcome: "ready", displayName: "A", email: "b", host: "c" };

    expect(resolutionOfRead(answer(200, ready), CONTEXT).kind).toBe("ready");
    for (const member of ["displayName", "email", "host"]) {
      expect(
        resolutionOfRead(answer(200, { ...ready, [member]: 1 }), CONTEXT),
      ).toEqual({ kind: "feedback", feedback: { kind: "request-failed" } });
    }
  });
});

describe("the login address the page may follow", () => {
  it("is https, one label under the apex, with the account login's path and nothing else", () => {
    expect(followableLoginUrl(LOGIN, APEX)).toBe(LOGIN);
    for (const refused of [
      `http://acme.${APEX}/ro/account/login`,
      `https://acme.${APEX}./ro/account/login`,
      `https://${APEX}/ro/account/login`,
      `https://.${APEX}/ro/account/login`,
      `https://a.b.${APEX}/ro/account/login`,
      `https://a..${APEX}/ro/account/login`,
      `https://acme.${APEX}/ro/account/login#x`,
      `https://acme.${APEX}/ro/account/login/`,
      `https://acme.${APEX}/RO/account/login`,
      `https://acme.${APEX}//evil.example/ro/account/login`,
      `https://acme.${APEX}@evil.example/ro/account/login`,
      "javascript:alert(1)",
    ]) {
      expect(followableLoginUrl(refused, APEX), refused).toBeUndefined();
    }
  });
});

describe("a read after a confirmation was sent for the same link", () => {
  const ATTEMPTED: AnswerContext = { ...CONTEXT, hasAttempted: true };
  const UNAVAILABLE = answer(503, { status: "unavailable" });

  it("is unsettled for a service that was not there, since 'nothing changed' may be false", () => {
    expect(resolutionOfRead(UNAVAILABLE, ATTEMPTED)).toEqual({
      kind: "ended",
      ending: "unsettled",
    });
  });

  it("is still the plain notice for a link nobody sent a confirmation for", () => {
    expect(
      resolutionOfRead(UNAVAILABLE, { ...ATTEMPTED, hasAttempted: false }),
    ).toEqual({
      kind: "feedback",
      feedback: { kind: "unavailable" },
    });
  });

  it("keeps a limit as a limit: it claims nothing", () => {
    expect(
      resolutionOfRead(answer(429, { status: "rate-limited" }), ATTEMPTED).kind,
    ).toBe("feedback");
  });
});

describe("the terms a confirmation was refused for", () => {
  it("carry the version the server named, and only a version the page can send back", () => {
    expect(
      resolutionOfConfirmation(
        answer(409, { status: "terms-changed", consentVersion: "terms-2.0" }),
        CONTEXT,
      ),
    ).toEqual({
      kind: "feedback",
      feedback: { kind: "terms-changed", consentVersion: "terms-2.0" },
    });
    for (const consentVersion of [undefined, "", 7, null, "x".repeat(33)]) {
      expect(
        resolutionOfConfirmation(
          answer(409, { status: "terms-changed", consentVersion }),
          CONTEXT,
        ),
        String(consentVersion),
      ).toEqual({ kind: "feedback", feedback: { kind: "request-failed" } });
    }
  });
});

describe("an answer to a confirmation that only a read can give", () => {
  const READY_BODY = {
    outcome: "ready",
    displayName: "Acme",
    email: "ana@exemplu.md",
    host: `acme.${APEX}`,
  };

  it("is unsettled, never the bare form, while the same body to a read is the form", () => {
    expect(resolutionOfConfirmation(answer(200, READY_BODY), CONTEXT)).toEqual({
      kind: "ended",
      ending: "unsettled",
    });
    expect(resolutionOfRead(answer(200, READY_BODY), CONTEXT).kind).toBe(
      "ready",
    );
  });
});

describe("where focus goes and when the button offers a retry", () => {
  const CASES: readonly [Feedback, string, boolean][] = [
    [{ kind: "none" }, "nowhere", false],
    [
      {
        kind: "password-refused",
        issue: { field: "password", code: "PASSWORD_REQUIRED" },
      },
      "password",
      false,
    ],
    [{ kind: "consent-not-given" }, "consent", false],
    [{ kind: "terms-changed", consentVersion: "terms-2.0" }, "consent", false],
    [{ kind: "unavailable" }, "notice", true],
    [{ kind: "unanswered" }, "notice", true],
    [{ kind: "try-again" }, "notice", true],
    [{ kind: "request-failed" }, "notice", false],
    [{ kind: "rate-limited", notice: { kind: "unreadable" } }, "notice", false],
  ];

  it.each(CASES)("%j", (feedback, target, offersRetry) => {
    expect(focusTargetOf(feedback)).toBe(target);
    expect(isRetryOffered(feedback)).toBe(offersRetry);
  });
});
