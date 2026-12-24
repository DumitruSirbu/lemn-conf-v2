import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ReducedCspReport } from "@/lib/server/csp/csp-report";
import { CSP_REPORT_WINDOW_MINUTES } from "@/lib/server/rate-limit/limit-policy";

import {
  ACME_ORGANIZATION,
  BETA_ORGANIZATION,
} from "../../../support/test-organizations";

// M18 W7 D3 and C3.3 for the `[csp]` lines: each names the organization it was written for, and a line written once
// for an organization, event and cause never hides another organization's first line of the same kind.

const NOON = new Date("2026-07-15T12:20:00Z");
const NEXT_WINDOW = new Date(
  NOON.getTime() + CSP_REPORT_WINDOW_MINUTES * 60_000,
);
const RECORD: ReducedCspReport = {
  directive: "script-src-elem",
  blocked: "inline",
  source: "self",
  line: 1,
  page: "/[locale]/s/[token]",
  locale: "ro",
  origin: "own",
  disposition: "enforce",
  status: 200,
};

type Log = typeof import("@/lib/server/csp/csp-report-log");

/** The module keeps its memos for the life of the process, so each test reads it from a graph of its own. */
async function freshLog(): Promise<Log> {
  vi.resetModules();
  return import("@/lib/server/csp/csp-report-log");
}

let warn: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  error = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function linesOf(spy: ReturnType<typeof vi.spyOn>): Record<string, unknown>[] {
  return spy.mock.calls.map(
    ([, line]) => JSON.parse(String(line)) as Record<string, unknown>,
  );
}

function organizationsOf(spy: ReturnType<typeof vi.spyOn>): unknown[] {
  return linesOf(spy).map((line) => line.organizationId);
}

describe("every `[csp]` line", () => {
  it("names the organization it was written for, with the key order event, organization, then the rest", async () => {
    const log = await freshLog();

    log.reportCspViolation({
      organizationId: ACME_ORGANIZATION,
      record: RECORD,
    });
    log.reportCspReportLimited({
      organizationId: ACME_ORGANIZATION,
      instant: NOON,
    });
    log.reportCspReportUnavailable({
      organizationId: BETA_ORGANIZATION,
      cause: "judgement-failed",
    });
    log.reportCspReportUnstored({
      organizationId: BETA_ORGANIZATION,
      cause: "deadline",
    });

    expect(warn.mock.calls).toEqual([
      [
        "[csp]",
        JSON.stringify({
          event: "csp-violation",
          organizationId: ACME_ORGANIZATION,
          ...RECORD,
        }),
      ],
      [
        "[csp]",
        JSON.stringify({
          event: "csp-report-limited",
          organizationId: ACME_ORGANIZATION,
        }),
      ],
    ]);
    expect(error.mock.calls).toEqual([
      [
        "[csp]",
        JSON.stringify({
          event: "csp-report-unavailable",
          organizationId: BETA_ORGANIZATION,
          cause: "judgement-failed",
        }),
      ],
      [
        "[csp]",
        JSON.stringify({
          event: "csp-report-unstored",
          organizationId: BETA_ORGANIZATION,
          cause: "deadline",
        }),
      ],
    ]);
  });

  it("writes every accepted report's line, for the organization that received it, however many there are", async () => {
    const log = await freshLog();

    for (const organizationId of [
      ACME_ORGANIZATION,
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]) {
      log.reportCspViolation({ organizationId, record: RECORD });
    }

    expect(organizationsOf(warn)).toEqual([
      ACME_ORGANIZATION,
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
  });
});

describe("the once-written csp lines are one for each organization, event and cause (C3.3)", () => {
  it("keeps A's first unavailable line from hiding B's, and still suppresses A's second", async () => {
    const log = await freshLog();

    for (const organizationId of [
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]) {
      log.reportCspReportUnavailable({
        organizationId,
        cause: "judgement-failed",
      });
    }

    expect(organizationsOf(error)).toEqual([
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
  });

  it("keeps A's first unstored line from hiding B's, and still suppresses A's second", async () => {
    const log = await freshLog();

    for (const organizationId of [
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]) {
      log.reportCspReportUnstored({ organizationId, cause: "store-failed" });
    }

    expect(organizationsOf(error)).toEqual([
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
  });

  it("keeps an unavailable line from hiding an unstored line that names the same cause, for one organization", async () => {
    const log = await freshLog();

    log.reportCspReportUnavailable({
      organizationId: ACME_ORGANIZATION,
      cause: "store-failed",
    });
    log.reportCspReportUnstored({
      organizationId: ACME_ORGANIZATION,
      cause: "store-failed",
    });

    expect(linesOf(error).map((line) => line.event)).toEqual([
      "csp-report-unavailable",
      "csp-report-unstored",
    ]);
  });

  it("keeps A's limited line of a window from hiding B's, and still suppresses A's second in that window", async () => {
    const log = await freshLog();

    for (const organizationId of [
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]) {
      log.reportCspReportLimited({ organizationId, instant: NOON });
    }

    expect(organizationsOf(warn)).toEqual([
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
  });

  it("writes A's limited line again in the next window, and B's second window is still its own", async () => {
    const log = await freshLog();

    log.reportCspReportLimited({
      organizationId: ACME_ORGANIZATION,
      instant: NOON,
    });
    log.reportCspReportLimited({
      organizationId: ACME_ORGANIZATION,
      instant: NEXT_WINDOW,
    });
    log.reportCspReportLimited({
      organizationId: BETA_ORGANIZATION,
      instant: NEXT_WINDOW,
    });

    expect(organizationsOf(warn)).toEqual([
      ACME_ORGANIZATION,
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
  });
});

describe("the csp lines hold nothing a failure said", () => {
  it("writes a cause outside either list as its closed fallback, with the organization", async () => {
    const log = await freshLog();

    log.reportCspReportUnavailable({
      organizationId: ACME_ORGANIZATION,
      cause: "postgres://owner:Zq7Secret@host/db" as never,
    });

    expect(error.mock.calls).toEqual([
      [
        "[csp]",
        JSON.stringify({
          event: "csp-report-unavailable",
          organizationId: ACME_ORGANIZATION,
          cause: "judgement-failed",
        }),
      ],
    ]);
  });
});
