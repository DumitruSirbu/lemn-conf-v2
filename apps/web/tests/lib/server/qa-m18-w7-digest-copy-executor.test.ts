import {
  FakeOrganizationDirectory,
  type OrganizationId,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as staffChangeDigest } from "../../../src/app/api/cron/staff-change-digest/route";
import {
  createFakeMailSender,
  type FakeMailSender,
} from "../../../src/lib/server/mail/fake-mail-sender";
import { PUBLIC_ORIGIN_VARIABLE } from "../../../src/lib/server/public-origin-variable";
import { TRANSLATIONS_FILES_ONLY_FLAG } from "../../../src/lib/server/translations/files-only-flag";
import { installJobWire, rowsOf } from "../../support/job-wire-database";
import { useOrganizationDirectory } from "../../support/request-world";
import type { WireQuery } from "../../support/scoped-executor-wire";
import { ACME, BETA } from "./organization/directory-for-tests";

/**
 * M18 W7 QA probe 6 (C1.5): "No request-path getter instance is used by a job (jobs build over `openJobScopedExecutor`)".
 * The digest's copy is `staffChangeDigestCopy(organization)`, which reads the organization's published words through
 * `loadEffectiveMessages` and so through `getTranslationStore`, which is built over **`openScopedExecutor`**, the request
 * path's. `qa-m18-w7-digest-job-wire.test.ts` pins that the request path's opener throws if a job reaches it, and stands
 * in for `loadEffectiveMessages`, so its pin cannot see this read: it is a guard whose only possible caller is replaced.
 * Here the loader is the real one (the files-only switch is off) and the request path's opener records who asks.
 *
 * Read literally, C1.5 is breached: the words of each organization's digest are read in a transaction with no guard and
 * no echo. That read is a published-texts select under the organization's own context and predicate, so it is a contract
 * gap for the coordinator to rule on (accept as a read-only exception and amend C1.5, or build the copy over the job
 * executor), not a leak. Red until then.
 */
const CRON_SECRET = "cron-secret-for-the-digest-copy-executor-5e2a";
const RUN_INSTANT = new Date("2026-10-20T05:00:00.000Z");
const TEXT_TYPE_ID = 25;
const INT_TYPE_ID = 23;
const BOOLEAN_TYPE_ID = 16;
const DESIGN_ID_LENGTH = 21;
const SENT_AT_MS = String(Date.parse("2026-10-18T10:00:00.000Z"));
const UPDATED_AT_MS = String(Date.parse("2026-10-19T10:00:00.000Z"));

const edges = vi.hoisted(() => ({
  openScopedExecutor: vi.fn(),
  openJobScopedExecutor: vi.fn(),
  realOpenJobScopedExecutor: undefined as
    | typeof import("@lemnaria/persistence").openJobScopedExecutor
    | undefined,
  mail: { sender: undefined as unknown },
}));

vi.mock("@lemnaria/persistence", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@lemnaria/persistence")>();
  edges.realOpenJobScopedExecutor = original.openJobScopedExecutor;
  return {
    ...original,
    openScopedExecutor: edges.openScopedExecutor,
    openJobScopedExecutor: edges.openJobScopedExecutor,
  };
});
vi.mock("@/lib/server/mail/create-mail-sender", () => ({
  createMailSender: () => ({ kind: "sender", sender: edges.mail.sender }),
}));

let sender: FakeMailSender;

beforeEach(() => {
  useOrganizationDirectory(
    new FakeOrganizationDirectory({ organizations: [ACME, BETA], domains: [] }),
  );
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  sender = createFakeMailSender();
  edges.mail.sender = sender;
  const real = edges.realOpenJobScopedExecutor;
  if (real === undefined) {
    throw new Error("the persistence package was not loaded");
  }
  edges.openJobScopedExecutor.mockReset().mockImplementation(real);
  edges.openScopedExecutor.mockReset().mockImplementation(() => {
    throw new Error("the request path's executor is not available to a job");
  });
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
  vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, "https://lemnaria.example");
  vi.stubEnv(TRANSLATIONS_FILES_ONLY_FLAG, "");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(RUN_INSTANT);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function kitchensOf(organization: string): string[][] {
  return [
    [
      `kitchen-${organization}`.padEnd(DESIGN_ID_LENGTH, "x"),
      `Kitchen ${organization}`,
      `Customer ${organization}`,
      `REF-${organization}`,
      SENT_AT_MS,
      UPDATED_AT_MS,
      "6",
    ],
  ];
}

function answerToTheDigest(query: WireQuery) {
  const organization = String(query.params[0]);
  if (query.query.includes("is_claimed")) {
    return rowsOf(
      [
        { name: "is_claimed", dataTypeID: BOOLEAN_TYPE_ID },
        { name: "listed_rows", dataTypeID: INT_TYPE_ID },
        { name: "counted_rows", dataTypeID: INT_TYPE_ID },
        { name: "foreign_entries", dataTypeID: INT_TYPE_ID },
      ],
      [["t", "1", "1", "0"]],
    );
  }
  if (query.query.includes("sent_ms")) {
    const fields = [
      "design_id",
      "kitchen_name",
      "customer_name",
      "reference",
      "sent_ms",
      "updated_ms",
      "revision",
    ].map((name) => ({ name, dataTypeID: TEXT_TYPE_ID }));
    return rowsOf(fields, kitchensOf(organization));
  }
  return rowsOf(
    [{ name: "day_key", dataTypeID: TEXT_TYPE_ID }],
    [[String(query.params[1])]],
  );
}

describe("the digest's copy and the job executor (C1.5)", () => {
  // One run only: the loader's own back-off, held in the module after a store failure, would otherwise make a second run
  // serve the files without asking the opener at all, and a later case would pass for the wrong reason.
  it("composes every organization's digest without opening an executor of the request path for any of them", async () => {
    installJobWire({ answerTo: answerToTheDigest });

    const answer = await staffChangeDigest(
      new NextRequest(
        "https://deployment.example/api/cron/staff-change-digest",
        {
          headers: { authorization: `Bearer ${CRON_SECRET}` },
        },
      ),
    );

    expect(answer.status).toBe(200);
    expect(sender.sent).toHaveLength(2);
    const askedFor = edges.openScopedExecutor.mock.calls.map(
      (call) => call[0] as OrganizationId,
    );
    expect(askedFor).toEqual([]);
  });
});
