import { CspReportStoreError } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CSP_REPORTS_PER_BLOCK_FIGURE } from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";
import { CSP_REPORT_PATH } from "@/lib/security-headers";

import { POST } from "../../../../src/app/api/csp-reports/route";
import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
  directoryWithFallback,
  directoryWithoutFallback,
  LEMNARIA,
  SUSPENDED_HOST,
} from "../../../lib/server/organization/directory-for-tests";
import {
  cspReportStoreOf,
  cspReportTablesOfTest,
  rateLimitStoreOf,
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";

/**
 * M18 W1b T-5, web half, on the fakes: a report received on one organization's host lands in that organization's ring
 * and advances only its cursor; every other ring and cursor is byte-identical; an unmapped host lands in the
 * fallback's; an organization with no cursor stores nothing and is answered as a store that failed is.
 */
const A_NETWORK = "192.0.2.77";
const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404";
const ORGANIZATIONS = [LEMNARIA, ACME, BETA];

const REPORT = JSON.stringify({
  "csp-report": {
    "document-uri": "https://shop.test/ro/s/Zq7ShareToken0123456789",
    "violated-directive": "script-src-elem",
    "effective-directive": "script-src-elem",
    disposition: "enforce",
    "blocked-uri": "inline",
    "line-number": 1,
    "status-code": 200,
  },
});

function reportRequest(): Request {
  return new Request(`https://shop.test${CSP_REPORT_PATH}`, {
    method: "POST",
    headers: {
      "content-type": "application/csp-report",
      "x-forwarded-for": A_NETWORK,
    },
    body: REPORT,
  });
}

/** Every organization's ring and cursor as bytes, so that "byte-identical" is a string comparison. */
function stateOfEveryRing(): Record<number, string> {
  return Object.fromEntries(
    ORGANIZATIONS.map(({ id }) => [
      id,
      JSON.stringify({
        cursor: cspReportTablesOfTest().lastNumberOf(id) ?? null,
        ring: cspReportTablesOfTest().heldBy(id),
      }),
    ]),
  );
}

function consoleLines() {
  return {
    warn: vi.spyOn(console, "warn").mockImplementation(() => undefined),
    error: vi.spyOn(console, "error").mockImplementation(() => undefined),
  };
}

function hasDigest(failure: unknown, digest: string): boolean {
  return (
    typeof failure === "object" &&
    failure !== null &&
    "digest" in failure &&
    failure.digest === digest
  );
}

/** Each of these organizations owns a cursor, as on the database once the owner has planted one for it (`0053` gave
 *  every organization its own); an organization without one stores nothing, and the last describe below is about that. */
function seedCursorsOfTheTwoTestOrganizations(): void {
  cspReportTablesOfTest().seedCursor(ACME.id);
  cspReportTablesOfTest().seedCursor(BETA.id);
}

beforeEach(() => {
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/csp-reports: the ring of the host that received the report (T-5)", () => {
  beforeEach(() => {
    seedCursorsOfTheTwoTestOrganizations();
    consoleLines();
  });

  it("keeps a report received on A's host in A's ring and advances only A's cursor, every other ring byte-identical", async () => {
    serveRequestsFrom(ACME_HOST);
    const before = stateOfEveryRing();

    const response = await POST(reportRequest());

    const after = stateOfEveryRing();
    expect(response.status).toBe(204);
    expect(cspReportTablesOfTest().lastNumberOf(ACME.id)).toBe(1);
    expect(cspReportTablesOfTest().heldBy(ACME.id)).toHaveLength(1);
    expect(after[ACME.id]).not.toBe(before[ACME.id]);
    expect(after[BETA.id]).toBe(before[BETA.id]);
    expect(after[LEMNARIA.id]).toBe(before[LEMNARIA.id]);
  });

  it("keeps a report received on B's host in B's ring, whatever A's ring holds", async () => {
    serveRequestsFrom(ACME_HOST);
    await POST(reportRequest());
    await POST(reportRequest());
    const beforeB = stateOfEveryRing();
    serveRequestsFrom(BETA_HOST);

    await POST(reportRequest());

    const after = stateOfEveryRing();
    expect(cspReportTablesOfTest().lastNumberOf(BETA.id)).toBe(1);
    expect(cspReportTablesOfTest().lastNumberOf(ACME.id)).toBe(2);
    expect(after[ACME.id]).toBe(beforeB[ACME.id]);
    expect(after[LEMNARIA.id]).toBe(beforeB[LEMNARIA.id]);
  });

  it("lands a report from an unmapped host in the fallback's ring", async () => {
    serveRequestsFrom("unmapped.example");
    const before = stateOfEveryRing();

    const response = await POST(reportRequest());

    const after = stateOfEveryRing();
    expect(response.status).toBe(204);
    expect(cspReportTablesOfTest().lastNumberOf(LEMNARIA.id)).toBe(1);
    expect(after[ACME.id]).toBe(before[ACME.id]);
    expect(after[BETA.id]).toBe(before[BETA.id]);
  });

  it("lands a report in the fallback's ring, whatever host it names, when no host source is named", async () => {
    const before = stateOfEveryRing();

    await POST(reportRequest());

    const after = stateOfEveryRing();
    expect(cspReportTablesOfTest().lastNumberOf(LEMNARIA.id)).toBe(1);
    expect(after[ACME.id]).toBe(before[ACME.id]);
  });

  it("counts the report in the network block's bucket of that organization alone", async () => {
    serveRequestsFrom(ACME_HOST);
    const counted = new Map(
      ORGANIZATIONS.map(({ id }) => [
        id,
        vi.spyOn(rateLimitStoreOf(id), "recordHits"),
      ]),
    );

    await POST(reportRequest());

    expect(counted.get(ACME.id)).toHaveBeenCalledTimes(1);
    expect(counted.get(BETA.id)).not.toHaveBeenCalled();
    expect(counted.get(LEMNARIA.id)).not.toHaveBeenCalled();
  });
});

describe("POST /api/csp-reports: every line names the organization of the host that received the report (D3)", () => {
  beforeEach(() => {
    seedCursorsOfTheTwoTestOrganizations();
  });

  /** The lines one report on `host` writes, from a module graph of its own, as the objects their JSON text holds. */
  async function linesOfAReportOn(host: string, arrange: () => void = noop) {
    vi.resetModules();
    const { POST: freshPost } = await import(
      "../../../../src/app/api/csp-reports/route"
    );
    const lines = consoleLines();
    serveRequestsFrom(host);
    arrange();
    await freshPost(reportRequest());
    const parsed = (spy: typeof lines.warn) =>
      spy.mock.calls.map(
        ([, line]) => JSON.parse(String(line)) as Record<string, unknown>,
      );
    return { warn: parsed(lines.warn), error: parsed(lines.error) };
  }

  function noop(): void {
    // Nothing to arrange: the report is accepted and stored.
  }

  it.each([
    ["A's host", ACME_HOST, ACME.id],
    ["B's host", BETA_HOST, BETA.id],
  ])(
    "writes the accepted report's line with the id of the organization of %s",
    async (_label, host, id) => {
      const { warn, error } = await linesOfAReportOn(host);

      expect(warn.map((line) => [line.event, line.organizationId])).toEqual([
        ["csp-violation", id],
      ]);
      expect(error).toEqual([]);
    },
  );

  it("writes the limiter's refusal line with the id of the organization whose bucket refused", async () => {
    const { warn } = await linesOfAReportOn(ACME_HOST, () => {
      vi.spyOn(rateLimitStoreOf(ACME.id), "recordHits").mockResolvedValue([
        CSP_REPORTS_PER_BLOCK_FIGURE + 1,
      ]);
    });

    expect(warn).toEqual([
      { event: "csp-report-limited", organizationId: ACME.id },
    ]);
  });

  it("writes the limiter's unavailable line with the id of the organization whose bucket could not be read", async () => {
    const { error } = await linesOfAReportOn(BETA_HOST, () => {
      vi.spyOn(rateLimitStoreOf(BETA.id), "recordHits").mockRejectedValue(
        new Error("the store is down"),
      );
    });

    expect(error).toEqual([
      {
        event: "csp-report-unavailable",
        organizationId: BETA.id,
        cause: "store-failed",
      },
    ]);
  });
});

describe("POST /api/csp-reports: a host that resolves to nothing (T-5, T-6)", () => {
  beforeEach(() => {
    seedCursorsOfTheTwoTestOrganizations();
    consoleLines();
  });

  it("is the framework's 404 for an unmapped host with no fallback, with nothing counted and no ring touched", async () => {
    useOrganizationDirectory(directoryWithoutFallback());
    serveRequestsFrom("other.example");
    const counted = ORGANIZATIONS.map(({ id }) =>
      vi.spyOn(rateLimitStoreOf(id), "recordHits"),
    );
    const before = stateOfEveryRing();

    const failure: unknown = await POST(reportRequest()).catch(
      (thrown: unknown) => thrown,
    );

    expect(hasDigest(failure, NOT_FOUND_DIGEST)).toBe(true);
    for (const spy of counted) expect(spy).not.toHaveBeenCalled();
    expect(stateOfEveryRing()).toEqual(before);
  });

  it("is a 503 with no body for a host whose organization is suspended, with nothing counted and no ring touched (M23 W1 D9)", async () => {
    useOrganizationDirectory(directoryWithFallback());
    serveRequestsFrom(SUSPENDED_HOST);
    const counted = ORGANIZATIONS.map(({ id }) =>
      vi.spyOn(rateLimitStoreOf(id), "recordHits"),
    );
    const before = stateOfEveryRing();

    const response = await POST(reportRequest());

    expect(response.status).toBe(503);
    expect(await response.text()).toBe("");
    for (const spy of counted) expect(spy).not.toHaveBeenCalled();
    expect(stateOfEveryRing()).toEqual(before);
  });

  it("answers 503 with no body, counting and storing nothing, when the directory cannot be asked", async () => {
    useOrganizationDirectory({
      resolveHost: () => Promise.reject(new Error("the directory is down")),
      listOrganizations: () => Promise.reject(new Error("not asked")),
    });
    serveRequestsFrom(ACME_HOST);
    const counted = vi.spyOn(rateLimitStoreOf(LEMNARIA.id), "recordHits");
    const before = stateOfEveryRing();

    const response = await POST(reportRequest());

    expect(response.status).toBe(503);
    expect(await response.text()).toBe("");
    expect(counted).not.toHaveBeenCalled();
    expect(stateOfEveryRing()).toEqual(before);
  });
});

describe("POST /api/csp-reports: an organization with no cursor row (T-5)", () => {
  /** What the browser is told and what the server writes down, for one report, from a module graph of its own: the
   *  route writes its unstored line once for a process and a cause. */
  async function answerAndLogsOf(arrange: () => void) {
    vi.resetModules();
    const { POST: freshPost } = await import(
      "../../../../src/app/api/csp-reports/route"
    );
    const lines = consoleLines();
    arrange();
    const response = await freshPost(reportRequest());
    return {
      status: response.status,
      unstored: lines.error.mock.calls.filter(
        ([, line]) =>
          typeof line === "string" && line.includes("csp-report-unstored"),
      ),
    };
  }

  it("stores nothing and is answered, and logged, exactly as a store that failed is", async () => {
    const withNoCursor = await answerAndLogsOf(() => {
      serveRequestsFrom(ACME_HOST);
    });
    const ringsAfterNoCursor = stateOfEveryRing();
    vi.restoreAllMocks();
    cspReportTablesOfTest().seedCursor(ACME.id);
    const withFailedStore = await answerAndLogsOf(() => {
      serveRequestsFrom(ACME_HOST);
      vi.spyOn(cspReportStoreOf(ACME.id), "recordReport").mockRejectedValue(
        new CspReportStoreError("record a report"),
      );
    });

    expect(withNoCursor.status).toBe(204);
    expect(withNoCursor).toEqual(withFailedStore);
    expect(withNoCursor.unstored).toEqual([
      [
        "[csp]",
        JSON.stringify({
          event: "csp-report-unstored",
          organizationId: ACME.id,
          cause: "store-failed",
        }),
      ],
    ]);
    expect(JSON.parse(ringsAfterNoCursor[ACME.id] ?? "null")).toEqual({
      cursor: null,
      ring: [],
    });
  });

  it("leaves organization 2's cursor and ring byte-identical", async () => {
    const before = stateOfEveryRing();
    serveRequestsFrom(ACME_HOST);
    consoleLines();

    await POST(reportRequest());

    expect(stateOfEveryRing()).toEqual(before);
  });
});
