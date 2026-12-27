import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NeonLiveNameDirectory } from "../src/neon-live-name-directory.js";
import { InvalidConnectionUrlError } from "../src/open-database.js";
import { OrganizationDirectoryError } from "../src/organization-directory.js";
import {
  WELL_FORMED_UNREACHABLE_VALUE,
  markersFoundOn,
} from "./support/leaked-connection-markers.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  BOOL_OID,
  answerWith,
  coldStartReply,
  driverRequests,
  installScriptedFetch,
  refusalReply,
  resetScriptedFetch,
  restoreFetch,
  rowsReply,
  TEXT_OID,
} from "./support/scripted-neon-fetch.js";
import type { ScriptedResult } from "./support/scripted-neon-fetch.js";

/**
 * `NeonLiveNameDirectory` over the installed Neon driver with only the network call replaced: the one statement it sends,
 * how it reads the reply, and that no failure holds the slug or the host. That Postgres answers it as expected, for names
 * of every status, is `neon-provisioning-store.provisioning-role.live.test.ts`'s.
 */
const SLUG = "acme-offline-store";
const HOST = "acme-offline-store.tenants.example.test";
const NAMES = { slug: SLUG, host: HOST };
const BACKOFF_TOTAL_MS = 2_000;
const MISSING_GRANT = "42501";

const holds = (value: "t" | "f"): ScriptedResult => ({
  fields: [["holds_name", BOOL_OID]],
  rows: [[value]],
});

function newDirectory(): NeonLiveNameDirectory {
  return new NeonLiveNameDirectory(WELL_FORMED_UNREACHABLE_VALUE);
}

beforeEach(() => {
  resetScriptedFetch();
  installScriptedFetch();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  restoreFetch();
});

describe("what the directory asks", () => {
  it("sends one statement that asks for the slug and for the host, binds both, and asks about nothing else", async () => {
    answerWith(rowsReply(holds("f")));

    await newDirectory().holdsSlugOrHost(NAMES);

    const sent = driverRequests();
    expect(sent).toHaveLength(1);
    const [statement] = sent[0]?.statements ?? [];
    expect(statement?.params).toEqual([SLUG, HOST]);
    expect(statement?.text).toContain("from organizations where slug = $1");
    expect(statement?.text).toContain(
      "from organization_domains where host = $2",
    );
    for (const word of ["status", "fallback", "limit", "kind"]) {
      expect(statement?.text, word).not.toContain(word);
    }
  });

  it.each([
    ["t", true],
    ["f", false],
  ] as const)("answers %j as %j", async (wire, answer) => {
    answerWith(rowsReply(holds(wire)));

    expect(await newDirectory().holdsSlugOrHost(NAMES)).toBe(answer);
  });

  it("repeats a cold-start refusal, as a read may", async () => {
    vi.useFakeTimers();
    answerWith(coldStartReply(), rowsReply(holds("t")));

    const pending = newDirectory().holdsSlugOrHost(NAMES);
    await vi.advanceTimersByTimeAsync(BACKOFF_TOTAL_MS);

    expect(await pending).toBe(true);
    expect(driverRequests()).toHaveLength(2);
  });
});

describe("what the directory does with a reply or a failure that is not an answer", () => {
  it.each([
    ["no rows", { fields: [["holds_name", BOOL_OID]], rows: [] }],
    ["two rows", { fields: [["holds_name", BOOL_OID]], rows: [["f"], ["t"]] }],
    [
      "a column of another name",
      { fields: [["holds", BOOL_OID]], rows: [["f"]] },
    ],
    [
      "a value that is not a boolean",
      { fields: [["holds_name", TEXT_OID]], rows: [["yes"]] },
    ],
    ["a null", { fields: [["holds_name", BOOL_OID]], rows: [[null]] }],
  ] as const)(
    "reads %s as unexpected-answer and never as false",
    async (_name, reply) => {
      answerWith(rowsReply(reply as ScriptedResult));

      const failure = await rejectionOf(newDirectory().holdsSlugOrHost(NAMES));

      expect(failure).toBeInstanceOf(OrganizationDirectoryError);
      expect((failure as OrganizationDirectoryError).failure).toBe(
        "unexpected-answer",
      );
    },
  );

  it.each([
    [MISSING_GRANT, "unavailable"],
    ["57P01", "database"],
  ])(
    "reads a refusal with code %s as %s, keeping its type and code and neither name",
    async (code, kind) => {
      answerWith(
        refusalReply({
          code,
          message: `permission denied for ${SLUG} ${HOST}`,
          detail: `${SLUG} ${HOST}`,
        }),
      );

      const failure = await rejectionOf(newDirectory().holdsSlugOrHost(NAMES));

      expect(failure).toBeInstanceOf(OrganizationDirectoryError);
      expect((failure as OrganizationDirectoryError).failure).toBe(kind);
      expect((failure as Error).cause).toEqual({ name: "NeonDbError", code });
      expect(markersFoundOn(failure, [SLUG, HOST])).toEqual([]);
    },
  );
});

describe("a directory without a usable connection", () => {
  it("is misconfigured when DATABASE_URL is missing, with no request sent", () => {
    vi.stubEnv("DATABASE_URL", "");

    const failure = (() => {
      try {
        return new NeonLiveNameDirectory();
      } catch (error) {
        return error;
      }
    })();

    expect(failure).toBeInstanceOf(OrganizationDirectoryError);
    expect((failure as OrganizationDirectoryError).failure).toBe(
      "misconfigured",
    );
    expect(driverRequests()).toEqual([]);
  });

  it("refuses a string handed in that is not a connection string, naming none of it", () => {
    const refused = `${SLUG} ${HOST} not a url`;

    const failure = (() => {
      try {
        return new NeonLiveNameDirectory(refused);
      } catch (error) {
        return error;
      }
    })();

    expect(failure).toBeInstanceOf(InvalidConnectionUrlError);
    expect(markersFoundOn(failure, [SLUG, HOST])).toEqual([]);
  });
});
