import {
  OrganizationDirectoryError,
  type OrganizationDirectory,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as backupDesignsRoute } from "../../../src/app/api/cron/backup-designs/route";
import { GET as backupPresetsRoute } from "../../../src/app/api/cron/backup-presets/route";
import { GET as backupPriceDashboardRoute } from "../../../src/app/api/cron/backup-price-dashboard/route";
import { GET as pruneDailyAllowanceRoute } from "../../../src/app/api/cron/prune-daily-allowance/route";
import { GET as pruneRateLimitsRoute } from "../../../src/app/api/cron/prune-rate-limits/route";
import { GET as staffChangeDigestRoute } from "../../../src/app/api/cron/staff-change-digest/route";
import { useOrganizationDirectory } from "../../support/request-world";

/**
 * M18 W7 QA probe 10: the six crons list the organizations before they run for any of them, and a directory that cannot
 * answer is one failure line and a `503` for each. The failure's closed kind is on the line; the variable that is wrong is
 * on it **only** for `misconfigured` (`DATABASE_URL`, the name and never the value); and nothing of an error's message or
 * cause, a connection string among them, reaches a line or a body. The directory's own error carries the secret in its
 * `cause` here, which is what a driver's error does.
 */
const CRON_SECRET = "cron-secret-for-the-directory-outage-b7d1";
const CONNECTION_SECRET = "OUTAGE-PASSWORD-0c9e";
const CONNECTION_URL = `postgres://owner:${CONNECTION_SECRET}@db.invalid/lemn`;
const MESSAGE_SECRET = "a-driver-message-naming-HOST-77aa";

const edges = vi.hoisted(() => ({
  opened: [] as unknown[],
  put: vi.fn(),
}));

vi.mock("@lemnaria/persistence", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@lemnaria/persistence")>()),
  openScopedExecutor: (organization: unknown) => {
    edges.opened.push(organization);
    throw new Error("no organization may be run for");
  },
  openJobScopedExecutor: (organization: unknown) => {
    edges.opened.push(organization);
    throw new Error("no organization may be run for");
  },
}));
vi.mock("@vercel/blob", () => ({
  put: edges.put,
  list: () => Promise.resolve({ blobs: [] }),
  del: () => Promise.resolve(),
}));

/** Rejects with anything at all: the failure is built by the case. */
function rejectedWith(reason: unknown): Promise<never> {
  return Promise.reject(reason as Error);
}

type Line = Record<string, unknown>;

const CRONS: readonly (readonly [
  string,
  (request: NextRequest) => Promise<Response>,
  (line: Line) => boolean,
])[] = [
  [
    "backup-designs",
    backupDesignsRoute,
    (line) => line.event === "designs-backup-organizations-unavailable",
  ],
  ["backup-presets", backupPresetsRoute, (line) => line.stage === "directory"],
  [
    "backup-price-dashboard",
    backupPriceDashboardRoute,
    (line) => line.stage === "organizations",
  ],
  [
    "prune-daily-allowance",
    pruneDailyAllowanceRoute,
    (line) => line.event === "daily-allowance-prune-organizations-unavailable",
  ],
  [
    "prune-rate-limits",
    pruneRateLimitsRoute,
    (line) => line.event === "rate-limit-prune-organizations-unavailable",
  ],
  [
    "staff-change-digest",
    staffChangeDigestRoute,
    (line) => line.errorCode === "DIGEST_ORGANIZATIONS_UNAVAILABLE",
  ],
];

const FAILURES: readonly (readonly [string, () => unknown])[] = [
  [
    "unavailable",
    () =>
      new OrganizationDirectoryError("unavailable", {
        cause: new Error(`${MESSAGE_SECRET} ${CONNECTION_URL}`),
      }),
  ],
  [
    "misconfigured",
    () =>
      new OrganizationDirectoryError("misconfigured", {
        cause: new Error(`${MESSAGE_SECRET} ${CONNECTION_URL}`),
      }),
  ],
];

let errors: unknown[][];
let warnings: unknown[][];
let infos: unknown[][];

function failingDirectory(makeFailure: () => unknown): OrganizationDirectory {
  return {
    listOrganizations: () => rejectedWith(makeFailure()),
    findOrganizationByHost: () => rejectedWith(makeFailure()),
  } as unknown as OrganizationDirectory;
}

beforeEach(() => {
  edges.opened.length = 0;
  edges.put.mockReset();
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
  vi.stubEnv("DATABASE_URL", CONNECTION_URL);
  errors = [];
  warnings = [];
  infos = [];
  vi.spyOn(console, "error").mockImplementation((...parts: unknown[]) => {
    errors.push(parts);
  });
  vi.spyOn(console, "warn").mockImplementation((...parts: unknown[]) => {
    warnings.push(parts);
  });
  vi.spyOn(console, "info").mockImplementation((...parts: unknown[]) => {
    infos.push(parts);
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function linesWritten(): Line[] {
  return [...errors, ...warnings, ...infos].flatMap((call) =>
    call.flatMap((argument) => {
      const value: unknown =
        typeof argument === "string" ? parsedOrUndefined(argument) : argument;
      return typeof value === "object" && value !== null ? [value as Line] : [];
    }),
  );
}

function parsedOrUndefined(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function everythingWritten(): string {
  return JSON.stringify([errors, warnings, infos]);
}

function askedOf(
  name: string,
  route: (request: NextRequest) => Promise<Response>,
): Promise<Response> {
  return route(
    new NextRequest(`https://deployment.example/api/cron/${name}`, {
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    }),
  );
}

describe.each(FAILURES)(
  "a directory that fails as `%s`, listed by each cron",
  (kind, makeFailure) => {
    beforeEach(() => {
      useOrganizationDirectory(failingDirectory(makeFailure));
    });

    it.each(CRONS)(
      "%s answers 503, runs for no organization, and puts no connection value in the body or on any line",
      async (name, route) => {
        const answer = await askedOf(name, route);
        const body = await answer.text();

        expect(answer.status).toBe(503);
        expect(edges.opened).toEqual([]);
        expect(edges.put).not.toHaveBeenCalled();
        for (const secret of [
          CONNECTION_SECRET,
          MESSAGE_SECRET,
          CONNECTION_URL,
        ]) {
          expect(body).not.toContain(secret);
          expect(everythingWritten()).not.toContain(secret);
        }
      },
    );

    it.each(CRONS)(
      "%s writes one listing line carrying the failure's kind, and `variable` only for a misconfiguration",
      async (name, route, isListingLine) => {
        await askedOf(name, route);

        const listingLines = linesWritten().filter(isListingLine);
        expect(listingLines).toHaveLength(1);
        const [line] = listingLines;
        expect(line).toMatchObject({ directoryFailure: kind });
        if (kind === "misconfigured") {
          expect(line).toMatchObject({ variable: "DATABASE_URL" });
        } else {
          expect(line).not.toHaveProperty("variable");
          expect(JSON.stringify(line)).not.toContain("DATABASE_URL");
        }
      },
    );

    it.each(CRONS)(
      "%s names the variable on nothing but the listing line, and puts the value nowhere",
      async (name, route, isListingLine) => {
        const answer = await askedOf(name, route);
        const body = await answer.text();

        const otherLines = linesWritten().filter(
          (line) => !isListingLine(line),
        );
        expect(JSON.stringify(otherLines)).not.toContain("DATABASE_URL");
        expect(body).not.toContain(CONNECTION_SECRET);
        if (kind === "unavailable") {
          expect(body).not.toContain("DATABASE_URL");
          expect(body).not.toContain('"variable"');
        }
      },
    );
  },
);

describe("a listing that fails with something that is not the directory's own error", () => {
  beforeEach(() => {
    useOrganizationDirectory(
      failingDirectory(() => new Error(`${MESSAGE_SECRET} ${CONNECTION_URL}`)),
    );
  });

  it.each(CRONS)(
    "%s answers 503 and writes a line that names no kind, no variable and no text of the failure",
    async (name, route, isListingLine) => {
      const answer = await askedOf(name, route);
      const body = await answer.text();

      expect(answer.status).toBe(503);
      const listingLines = linesWritten().filter(isListingLine);
      expect(listingLines).toHaveLength(1);
      expect(listingLines[0]).not.toHaveProperty("directoryFailure");
      expect(listingLines[0]).not.toHaveProperty("variable");
      for (const secret of [CONNECTION_SECRET, MESSAGE_SECRET]) {
        expect(body).not.toContain(secret);
        expect(everythingWritten()).not.toContain(secret);
      }
    },
  );
});
