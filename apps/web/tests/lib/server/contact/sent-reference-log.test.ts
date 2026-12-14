import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  SENT_REFERENCE_CAUSES,
  reportSentReferenceUnread,
} from "@/lib/server/contact/sent-reference-log";

import {
  ACME_ORGANIZATION,
  BETA_ORGANIZATION,
  LEMNARIA_ORGANIZATION,
} from "../../../support/test-organizations";

/** The module keeps its once-per-cause memo for the life of the process, so each test reads it from a graph of its own. */
async function freshLog(): Promise<{
  reportSentReferenceUnread: typeof reportSentReferenceUnread;
}> {
  vi.resetModules();
  return import("@/lib/server/contact/sent-reference-log");
}

let error: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  error = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("reportSentReferenceUnread", () => {
  it("lists exactly the three causes the plan names", () => {
    expect([...SENT_REFERENCE_CAUSES]).toEqual([
      "store-error",
      "deadline",
      "unexpected",
    ]);
  });

  it.each(SENT_REFERENCE_CAUSES)(
    "writes one line for %s: the label, then the event, the organization and the cause and nothing else",
    async (cause) => {
      (await freshLog()).reportSentReferenceUnread({
        organizationId: LEMNARIA_ORGANIZATION,
        cause,
      });

      expect(error.mock.calls).toEqual([
        [
          "[sent-reference]",
          JSON.stringify({
            event: "sent-reference-unread",
            organizationId: LEMNARIA_ORGANIZATION,
            cause,
          }),
        ],
      ]);
    },
  );

  it("writes one line per cause for an organization, and none for a cause already written for it", async () => {
    const log = await freshLog();

    for (const cause of [...SENT_REFERENCE_CAUSES, ...SENT_REFERENCE_CAUSES]) {
      log.reportSentReferenceUnread({
        organizationId: LEMNARIA_ORGANIZATION,
        cause,
      });
    }

    expect(error).toHaveBeenCalledTimes(SENT_REFERENCE_CAUSES.length);
  });

  it("writes a cause outside the list as unexpected, so a free-text cause cannot reach the log", async () => {
    const log = await freshLog();

    log.reportSentReferenceUnread({
      organizationId: LEMNARIA_ORGANIZATION,
      cause: "postgres://owner:Zq7Secret@host/db" as never,
    });

    expect(error.mock.calls).toEqual([
      [
        "[sent-reference]",
        JSON.stringify({
          event: "sent-reference-unread",
          organizationId: LEMNARIA_ORGANIZATION,
          cause: "unexpected",
        }),
      ],
    ]);
  });

  it("does not throw when the console does", async () => {
    const log = await freshLog();
    error.mockImplementation(() => {
      throw new Error("the console is closed");
    });

    expect(() => {
      log.reportSentReferenceUnread({
        organizationId: LEMNARIA_ORGANIZATION,
        cause: "deadline",
      });
    }).not.toThrow();
  });
});

describe("reportSentReferenceUnread across organizations (C3.3)", () => {
  it("does not let A's first line of a cause hide B's first line of that cause", async () => {
    const log = await freshLog();

    log.reportSentReferenceUnread({
      organizationId: ACME_ORGANIZATION,
      cause: "deadline",
    });
    log.reportSentReferenceUnread({
      organizationId: BETA_ORGANIZATION,
      cause: "deadline",
    });

    expect(organizationsOfLines()).toEqual([
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
  });

  it("still suppresses A's second line of a cause after B has written its own", async () => {
    const log = await freshLog();

    for (const organizationId of [
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]) {
      log.reportSentReferenceUnread({ organizationId, cause: "deadline" });
    }

    expect(organizationsOfLines()).toEqual([
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
  });

  it("names the organization it was written for, whichever organization wrote it", async () => {
    const log = await freshLog();

    log.reportSentReferenceUnread({
      organizationId: ACME_ORGANIZATION,
      cause: "store-error",
    });
    log.reportSentReferenceUnread({
      organizationId: BETA_ORGANIZATION,
      cause: "unexpected",
    });

    expect(parsedLines()).toEqual([
      {
        event: "sent-reference-unread",
        organizationId: ACME_ORGANIZATION,
        cause: "store-error",
      },
      {
        event: "sent-reference-unread",
        organizationId: BETA_ORGANIZATION,
        cause: "unexpected",
      },
    ]);
  });

  it("holds the organization id and nothing a failure said: the line has exactly the event, organization and cause", async () => {
    const log = await freshLog();

    log.reportSentReferenceUnread({
      organizationId: ACME_ORGANIZATION,
      cause: "store-error",
    });

    expect(Object.keys(parsedLines()[0] ?? {})).toEqual([
      "event",
      "organizationId",
      "cause",
    ]);
  });
});

function parsedLines(): Record<string, unknown>[] {
  return error.mock.calls.map(
    ([, line]) => JSON.parse(String(line)) as Record<string, unknown>,
  );
}

function organizationsOfLines(): unknown[] {
  return parsedLines().map((line) => line.organizationId);
}
