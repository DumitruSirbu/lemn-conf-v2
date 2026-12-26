import { readFileSync } from "node:fs";
import { inspect } from "node:util";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  DirectoryNames,
  LiveNameDirectory,
} from "../src/live-name-directory.js";
import { NeonProvisioningStore } from "../src/neon-provisioning-store.js";
import type { AttemptFailureFact } from "../src/neon-provisioning-store.js";
import { PROVISIONING_STEP_ORDER } from "../src/provisioning-batch.js";
import {
  PROVISIONING_ROLE_NAME,
  ProvisioningRoleError,
} from "../src/provisioning-role.js";
import { ProvisioningStoreError } from "../src/provisioning-store-error.js";
import { drawReplyOf } from "./support/draw-reply.js";
import {
  WELL_FORMED_UNREACHABLE_VALUE,
  markersFoundOn,
} from "./support/leaked-connection-markers.js";
import {
  CONSENT_VERSION,
  PASSWORD_HASH,
  provisioningRequestOf,
} from "./support/provisioning-contract.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  BOOL_OID,
  NO_ROWS,
  TEXT_OID,
  answerWith,
  coldStartReply,
  driverRequests,
  emptyBodyReply,
  installScriptedFetch,
  networkFailure,
  refusalReply,
  requestLog,
  resetScriptedFetch,
  restoreFetch,
  rowsReply,
  transactionReply,
} from "./support/scripted-neon-fetch.js";
import type {
  LogEntry,
  Responder,
  ScriptedResult,
  SentRequest,
} from "./support/scripted-neon-fetch.js";

/**
 * `NeonProvisioningStore` over the installed Neon driver with only the network call replaced, and a stub directory: what
 * it sends and in what order across both connections, that the batch is sent once whatever happens to it, what it makes
 * of each state of a link's row, and that nothing it rejects with holds a bound value. That Postgres answers these
 * statements as the store expects is `neon-provisioning-store.provisioning-role.live.test.ts`'s.
 */
const TENANT_APEX = "tenants.example.test";
const PLATFORM_SIGN_UP_HOST = `join.${TENANT_APEX}`;
const SLUG = "acme-offline-store";
const TOKEN_HASH = "ab".repeat(32);
const SIGN_UP_ID = "offlineSignUpId000001";
const ADDRESS = "visitor.offline@example.test";
const DISPLAY_NAME = "Acme Offline Kitchens";
const BOUND_VALUES: readonly string[] = [
  TOKEN_HASH,
  PASSWORD_HASH,
  CONSENT_VERSION,
  ADDRESS,
  SLUG,
  DISPLAY_NAME,
];
const BACKOFF_TOTAL_MS = 2_000;
const STATEMENTS_OF_THE_BATCH = PROVISIONING_STEP_ORDER.length + 1;
const CHECK_VIOLATION = "23514";
const GUARD_ABORT = "2201F";
const UNIQUE_VIOLATION = "23505";

const LINK_FIELDS = [
  ["id", TEXT_OID],
  ["slug", TEXT_OID],
  ["display_name", TEXT_OID],
  ["email", TEXT_OID],
  ["default_locale", TEXT_OID],
  ["is_consumed", BOOL_OID],
  ["is_expired", BOOL_OID],
  ["organization_id", TEXT_OID],
] as const;

type LinkState = "live" | "consumed" | "expired";

function rowOfLink(state: LinkState, slug: string = SLUG): ScriptedResult {
  const live = [SIGN_UP_ID, slug, DISPLAY_NAME, ADDRESS, "ro", "f", "f", null];
  const consumed = [SIGN_UP_ID, slug, DISPLAY_NAME, null, "ru", "t", "f", "7"];
  const expired = [
    SIGN_UP_ID,
    slug,
    DISPLAY_NAME,
    ADDRESS,
    "ro",
    "f",
    "t",
    null,
  ];
  const row = { live, consumed, expired }[state];
  return { fields: LINK_FIELDS, rows: [row] };
}

const NO_LINK: ScriptedResult = { fields: LINK_FIELDS, rows: [] };
const SLUG_OF_LINK: ScriptedResult = {
  fields: [["slug", TEXT_OID]],
  rows: [[SLUG]],
};
const DRAWN_ID: ScriptedResult = drawReplyOf("42");

const readsOfRow = (state: LinkState): Responder => rowsReply(rowOfLink(state));
const readsSlug: Responder = rowsReply(SLUG_OF_LINK);
const drawsId: Responder = rowsReply(DRAWN_ID);
const landsTheBatch: Responder = transactionReply(
  ...Array.from({ length: STATEMENTS_OF_THE_BATCH }, () => NO_ROWS),
);

/** A directory that records into the driver's own log, so an order across the two connections can be read. */
class StubDirectory implements LiveNameDirectory {
  readonly asked: DirectoryNames[] = [];
  isHeld = false;
  failure: unknown;

  holdsSlugOrHost(names: DirectoryNames): Promise<boolean> {
    requestLog.push({ kind: "directory" });
    this.asked.push(names);
    if (this.failure !== undefined) {
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a reader may fail with anything.
      return Promise.reject(this.failure);
    }
    return Promise.resolve(this.isHeld);
  }
}

let directory: StubDirectory;

function newStore(
  connectionUrl: string | null = WELL_FORMED_UNREACHABLE_VALUE,
): NeonProvisioningStore {
  let minted = 0;
  return new NeonProvisioningStore({
    tenantApex: TENANT_APEX,
    platformSignUpHost: PLATFORM_SIGN_UP_HOST,
    directory,
    mintId: () => `mintedId${String((minted += 1)).padStart(13, "0")}`,
    ...(connectionUrl === null ? {} : { connectionUrl }),
  });
}

const request = provisioningRequestOf(TOKEN_HASH);

function storeWithHook(facts: AttemptFailureFact[]): NeonProvisioningStore {
  return new NeonProvisioningStore({
    tenantApex: TENANT_APEX,
    platformSignUpHost: PLATFORM_SIGN_UP_HOST,
    directory,
    connectionUrl: WELL_FORMED_UNREACHABLE_VALUE,
    onAttemptFailure: (fact) => {
      facts.push(fact);
    },
  });
}

/** The log as the order of what was sent: a lone read is named by what it reads. */
function orderSent(): string[] {
  return requestLog.map(nameOf);
}

function nameOf(entry: LogEntry): string {
  if (entry.kind !== "query") return entry.kind;
  const [{ text = "" } = {}] = entry.statements;
  if (text.includes("nextval")) return "draw-id";
  if (text.startsWith("select slug from")) return "read-slug";
  return "read-row";
}

function transactions(): SentRequest[] {
  return driverRequests().filter(({ kind }) => kind === "transaction");
}

async function settledAfterBackoffs<Value>(
  pending: Promise<Value>,
): Promise<Value> {
  pending.catch(() => undefined);
  await vi.advanceTimersByTimeAsync(BACKOFF_TOTAL_MS);
  return pending;
}

beforeEach(() => {
  resetScriptedFetch();
  installScriptedFetch();
  directory = new StubDirectory();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  restoreFetch();
});

describe("a call that makes the organization", () => {
  it("reads the row, draws the id, sends one batch, then settles by the slug, the directory and the row, in that order", async () => {
    answerWith(
      readsOfRow("live"),
      drawsId,
      landsTheBatch,
      readsSlug,
      readsOfRow("consumed"),
    );

    const outcome = await newStore().provisionOrganization(request);

    expect(outcome).toEqual({
      kind: "go-to-login",
      host: `${SLUG}.${TENANT_APEX}`,
      locale: "ru",
    });
    expect(orderSent()).toEqual([
      "read-row",
      "draw-id",
      "transaction",
      "read-slug",
      "directory",
      "read-row",
    ]);
  });

  it("sends the context statement for the drawn id, then the guard, the inserts in the batch's order and the consume last", async () => {
    answerWith(
      readsOfRow("live"),
      drawsId,
      landsTheBatch,
      readsSlug,
      readsOfRow("consumed"),
    );

    await newStore().provisionOrganization(request);

    const [batch] = transactions();
    const texts = (batch?.statements ?? []).map(({ text }) => text);
    expect(texts).toHaveLength(STATEMENTS_OF_THE_BATCH + 1);
    expect(texts[0]).toContain("set_config('app.org_id'");
    expect(batch?.statements[0]?.params).toEqual(["42"]);
    expect(texts[1]).toMatch(/^with live as \(/);
    expect(texts[2]).toMatch(/^insert into organizations /);
    expect(texts[texts.length - 1]).toMatch(/^update organization_signups /);
    for (const statement of (batch?.statements ?? []).slice(1, -1)) {
      expect(statement.text, statement.text).not.toMatch(
        /on conflict|returning/,
      );
    }
  });

  it("binds the hash and the version to the administrator's insert alone, and the link's own id to every statement that copies from the row", async () => {
    answerWith(
      readsOfRow("live"),
      drawsId,
      landsTheBatch,
      readsSlug,
      readsOfRow("consumed"),
    );

    await newStore().provisionOrganization(request);

    const [batch] = transactions();
    const carrying = (batch?.statements ?? []).filter(({ params }) =>
      params.includes(PASSWORD_HASH),
    );
    expect(carrying).toHaveLength(1);
    expect(carrying[0]?.text).toMatch(/^insert into accounts /);
    expect(carrying[0]?.params).toContain(CONSENT_VERSION);
    for (const { text, params } of (batch?.statements ?? []).slice(1)) {
      if (text.includes("from organization_signups")) {
        expect(params, text).toContain(SIGN_UP_ID);
      }
    }
  });

  it("decides a row's state by the database's clock: no instant is bound, and the row's own columns are the only ones named", async () => {
    answerWith(
      readsOfRow("live"),
      drawsId,
      landsTheBatch,
      readsSlug,
      readsOfRow("consumed"),
    );

    await newStore().provisionOrganization(request);

    const [firstRead] = driverRequests();
    const text = firstRead?.statements[0]?.text ?? "";
    expect(text).toContain("expires_at <= now()");
    expect(firstRead?.statements[0]?.params).toEqual([TOKEN_HASH]);
    for (const column of ["created_at", "password_hash", "consent_version"]) {
      expect(text).not.toContain(column);
    }
  });
});

describe("a call that sends no batch", () => {
  it.each([
    ["an unknown link", NO_LINK, "link-expired", ["read-row", "read-slug"]],
  ])("%s", async (_name, row, kind, order) => {
    answerWith(
      rowsReply(row),
      rowsReply({ fields: [["slug", TEXT_OID]], rows: [] }),
    );

    const outcome = await newStore().provisionOrganization(request);

    expect(outcome.kind).toBe(kind);
    expect(orderSent()).toEqual(order);
  });

  it("is a consumed link: answered go-to-login from the row, with no id drawn and no batch", async () => {
    answerWith(readsOfRow("consumed"), readsSlug, readsOfRow("consumed"));

    const outcome = await newStore().provisionOrganization(request);

    expect(outcome.kind).toBe("go-to-login");
    expect(orderSent()).toEqual([
      "read-row",
      "read-slug",
      "directory",
      "read-row",
    ]);
  });

  it("is an expired link: answered link-expired, with no id drawn and no batch", async () => {
    answerWith(readsOfRow("expired"), readsSlug, readsOfRow("expired"));

    const outcome = await newStore().provisionOrganization(request);

    expect(outcome).toEqual({ kind: "link-expired" });
    expect(orderSent()).not.toContain("draw-id");
    expect(orderSent()).not.toContain("transaction");
  });

  it("is a live link whose host is the platform's own sign-up host: answered address-taken without asking the directory", async () => {
    const platformSlug = "join";
    answerWith(
      rowsReply(rowOfLink("live", platformSlug)),
      rowsReply({ fields: [["slug", TEXT_OID]], rows: [[platformSlug]] }),
      rowsReply(rowOfLink("live", platformSlug)),
    );

    const outcome = await newStore().provisionOrganization(request);

    expect(outcome).toEqual({ kind: "address-taken" });
    expect(orderSent()).toEqual(["read-row", "read-slug", "read-row"]);
    expect(directory.asked).toEqual([]);
  });
});

describe("the platform-host hook", () => {
  const PLATFORM_SLUG = "join";

  function storeWithPlatformHostHook(
    hook: (...args: unknown[]) => unknown,
  ): NeonProvisioningStore {
    return new NeonProvisioningStore({
      tenantApex: TENANT_APEX,
      platformSignUpHost: PLATFORM_SIGN_UP_HOST,
      directory,
      connectionUrl: WELL_FORMED_UNREACHABLE_VALUE,
      onPlatformHostLink: hook as () => void,
    });
  }

  function answersAPlatformHostLink(): void {
    answerWith(
      rowsReply(rowOfLink("live", PLATFORM_SLUG)),
      rowsReply({ fields: [["slug", TEXT_OID]], rows: [[PLATFORM_SLUG]] }),
      rowsReply(rowOfLink("live", PLATFORM_SLUG)),
    );
  }

  it("is told once, with no argument, when a live link for the platform's own host reaches the attempt, and nothing is drawn or sent", async () => {
    answersAPlatformHostLink();
    const told: unknown[][] = [];

    const outcome = await storeWithPlatformHostHook((...args) => {
      told.push(args);
    }).provisionOrganization(request);

    expect(told).toEqual([[]]);
    expect(outcome).toEqual({ kind: "address-taken" });
    expect(orderSent()).toEqual(["read-row", "read-slug", "read-row"]);
  });

  it.each([
    [
      "a live link for another host",
      () => {
        answerWith(
          readsOfRow("live"),
          drawsId,
          landsTheBatch,
          readsSlug,
          readsOfRow("consumed"),
        );
      },
    ],
    [
      "a consumed link",
      () => {
        answerWith(readsOfRow("consumed"), readsSlug, readsOfRow("consumed"));
      },
    ],
    [
      "an expired link",
      () => {
        answerWith(readsOfRow("expired"), readsSlug, readsOfRow("expired"));
      },
    ],
    [
      "an unknown link",
      () => {
        answerWith(
          rowsReply(NO_LINK),
          rowsReply({ fields: [["slug", TEXT_OID]], rows: [] }),
        );
      },
    ],
  ])("is not told for %s", async (_name, script) => {
    script();
    const hook = vi.fn();

    await storeWithPlatformHostHook(hook).provisionOrganization(request);

    expect(hook).not.toHaveBeenCalled();
  });

  it("is not told by readLink, which provisions nothing", async () => {
    answerWith(
      rowsReply({ fields: [["slug", TEXT_OID]], rows: [[PLATFORM_SLUG]] }),
      rowsReply(rowOfLink("live", PLATFORM_SLUG)),
    );
    const hook = vi.fn();

    const reading = await storeWithPlatformHostHook(hook).readLink(TOKEN_HASH);

    expect(reading).toEqual({ kind: "address-taken" });
    expect(hook).not.toHaveBeenCalled();
  });

  it.each([
    [
      "throws",
      () => {
        throw new Error("hook failed");
      },
    ],
    [
      "returns a promise that rejects",
      () => Promise.reject(new Error("hook failed")),
    ],
    [
      "returns a thenable that throws when it is read",
      () => ({
        get then(): never {
          throw new Error("hook failed");
        },
      }),
    ],
  ])(
    "cannot change what the visitor is told when it %s, and leaves no unhandled rejection",
    async (_how, hook) => {
      answersAPlatformHostLink();
      const unhandled: unknown[] = [];
      const record = (reason: unknown): void => {
        unhandled.push(reason);
      };
      process.on("unhandledRejection", record);

      try {
        const outcome =
          await storeWithPlatformHostHook(hook).provisionOrganization(request);
        await new Promise((resume) => setImmediate(resume));

        expect(outcome).toEqual({ kind: "address-taken" });
        expect(unhandled).toEqual([]);
      } finally {
        process.off("unhandledRejection", record);
      }
    },
  );

  it("is a different hook from the attempt's: a platform-host link is not an attempt failure", async () => {
    answersAPlatformHostLink();
    const facts: AttemptFailureFact[] = [];

    await new NeonProvisioningStore({
      tenantApex: TENANT_APEX,
      platformSignUpHost: PLATFORM_SIGN_UP_HOST,
      directory,
      connectionUrl: WELL_FORMED_UNREACHABLE_VALUE,
      onAttemptFailure: (fact) => {
        facts.push(fact);
      },
      onPlatformHostLink: () => {
        throw new Error("hook failed");
      },
    }).provisionOrganization(request);

    expect(facts).toEqual([]);
  });
});

describe("a call whose arguments the table would refuse", () => {
  const badHashes = [
    "",
    "plain text",
    "$argon2i$v=19$m=1,t=1,p=1$c2VudGluZWxzYWx0bmV2ZXJyZXR1cm5lZA$c2VudGluZWxoYXNobmV2ZXJyZXR1cm5lZA",
  ];
  const badVersions = ["", "UPPER", "x".repeat(33), "has space"];

  it.each(badHashes)(
    "rejects the hash %j before any send, names no value and never touches the directory",
    async (passwordHash) => {
      const failure = await rejectionOf(
        newStore().provisionOrganization(
          provisioningRequestOf(TOKEN_HASH, passwordHash),
        ),
      );

      expect(failure).toBeInstanceOf(Error);
      expect(requestLog).toEqual([]);
      expect(directory.asked).toEqual([]);
      expect(
        markersFoundOn(failure, [passwordHash, TOKEN_HASH].filter(Boolean)),
      ).toEqual([]);
    },
  );

  it.each(badVersions)(
    "rejects the version %j before any send and names no value",
    async (consentVersion) => {
      const failure = await rejectionOf(
        newStore().provisionOrganization(
          provisioningRequestOf(TOKEN_HASH, PASSWORD_HASH, consentVersion),
        ),
      );

      expect(failure).toBeInstanceOf(Error);
      expect(requestLog).toEqual([]);
      expect(directory.asked).toEqual([]);
      expect(markersFoundOn(failure, [PASSWORD_HASH, TOKEN_HASH])).toEqual([]);
    },
  );

  it("rejects a refused value, and is not answered as a failed batch, even when no connection could be opened", async () => {
    vi.stubEnv("PROVISIONING_DATABASE_URL", "");

    const failure = await rejectionOf(
      newStore(null).provisionOrganization(
        provisioningRequestOf(TOKEN_HASH, "not a hash"),
      ),
    );

    expect(failure).not.toBeInstanceOf(ProvisioningStoreError);
    expect(requestLog).toEqual([]);
  });
});

describe("the batch is sent once whatever becomes of it", () => {
  const failures: readonly (readonly [string, () => Responder])[] = [
    ["a cold-start refusal", coldStartReply],
    ["an empty reply", emptyBodyReply],
    ["a guard abort", () => refusalReply({ code: GUARD_ABORT })],
    ["a unique violation", () => refusalReply({ code: UNIQUE_VIOLATION })],
    [
      "a check violation echoing the row",
      () =>
        refusalReply({
          code: CHECK_VIOLATION,
          detail: `Failing row contains (${BOUND_VALUES.join(", ")})`,
        }),
    ],
    ["a network failure", networkFailure],
  ];

  it.each(failures)(
    "after %s it is read from the row, answered try-again for a live link, and never sent again",
    async (_name, failure) => {
      vi.useFakeTimers();
      answerWith(
        readsOfRow("live"),
        drawsId,
        failure(),
        readsSlug,
        readsOfRow("live"),
      );

      const outcome = await settledAfterBackoffs(
        newStore().provisionOrganization(request),
      );

      expect(outcome).toEqual({ kind: "try-again" });
      expect(transactions()).toHaveLength(1);
      expect(orderSent()).toEqual([
        "read-row",
        "draw-id",
        "transaction",
        "read-slug",
        "directory",
        "read-row",
      ]);
    },
  );

  it("after a commit whose reply was lost (an empty body) is answered go-to-login from the consumed row", async () => {
    vi.useFakeTimers();
    answerWith(
      readsOfRow("live"),
      drawsId,
      emptyBodyReply(),
      readsSlug,
      readsOfRow("consumed"),
    );

    const outcome = await settledAfterBackoffs(
      newStore().provisionOrganization(request),
    );

    expect(outcome.kind).toBe("go-to-login");
    expect(transactions()).toHaveLength(1);
  });

  it("answers address-taken, not try-again, when the failed batch's name now exists in the directory", async () => {
    directory.isHeld = true;
    answerWith(
      readsOfRow("live"),
      drawsId,
      refusalReply({ code: UNIQUE_VIOLATION }),
      readsSlug,
      readsOfRow("live"),
    );

    const outcome = await newStore().provisionOrganization(request);

    expect(outcome).toEqual({ kind: "address-taken" });
    expect(directory.asked).toEqual([
      { slug: SLUG, host: `${SLUG}.${TENANT_APEX}` },
    ]);
  });

  it("sends a second call's batch again: once for each call", async () => {
    answerWith(
      readsOfRow("live"),
      drawsId,
      networkFailure(),
      readsSlug,
      readsOfRow("live"),
      readsOfRow("live"),
      drawsId,
      networkFailure(),
      readsSlug,
      readsOfRow("live"),
    );
    const store = newStore();

    await store.provisionOrganization(request);
    await store.provisionOrganization(request);

    expect(transactions()).toHaveLength(2);
  });
});

describe("a failure before the batch is sent", () => {
  it("of the first read is settled by the row, which says what is true, and nothing is sent", async () => {
    answerWith(refusalReply({ code: "57P01" }), readsSlug, readsOfRow("live"));

    const outcome = await newStore().provisionOrganization(request);

    expect(outcome).toEqual({ kind: "try-again" });
    expect(orderSent()).toEqual([
      "read-row",
      "read-slug",
      "directory",
      "read-row",
    ]);
  });

  it("of the draw of the id is settled the same way, and the batch is not sent", async () => {
    answerWith(
      readsOfRow("live"),
      refusalReply({ code: "42501" }),
      readsSlug,
      readsOfRow("live"),
    );

    const outcome = await newStore().provisionOrganization(request);

    expect(outcome).toEqual({ kind: "try-again" });
    expect(transactions()).toEqual([]);
  });

  it("of a reply that is not an id is settled, and no id is made of it", async () => {
    answerWith(
      readsOfRow("live"),
      rowsReply(drawReplyOf("0")),
      readsSlug,
      readsOfRow("live"),
    );

    const outcome = await newStore().provisionOrganization(request);

    expect(outcome).toEqual({ kind: "try-again" });
    expect(transactions()).toEqual([]);
  });

  it("of a cold start is repeated, for a read is safe to repeat and so is the draw of a number", async () => {
    vi.useFakeTimers();
    answerWith(
      coldStartReply(),
      readsOfRow("live"),
      coldStartReply(),
      drawsId,
      landsTheBatch,
      readsSlug,
      readsOfRow("consumed"),
    );

    const outcome = await settledAfterBackoffs(
      newStore().provisionOrganization(request),
    );

    expect(outcome.kind).toBe("go-to-login");
    expect(transactions()).toHaveLength(1);
  });
});

describe("when the settlement's own read fails", () => {
  const failingReads: readonly (readonly [string, () => Responder[]])[] = [
    ["the slug", () => [refusalReply({ code: CHECK_VIOLATION })]],
    ["the row", () => [readsSlug, refusalReply({ code: CHECK_VIOLATION })]],
  ];

  it.each(failingReads)(
    "the call rejects when %s cannot be read, with only the driver's type and code and no bound value",
    async (_name, replies) => {
      answerWith(readsOfRow("live"), drawsId, networkFailure(), ...replies());

      const failure = await rejectionOf(
        newStore().provisionOrganization(request),
      );

      expect(failure).toBeInstanceOf(ProvisioningStoreError);
      expect((failure as ProvisioningStoreError).cause).toEqual({
        name: "NeonDbError",
        code: CHECK_VIOLATION,
      });
      expect(markersFoundOn(failure, BOUND_VALUES)).toEqual([]);
    },
  );

  it("the call rejects when the directory cannot be read, and what the reader threw is not kept", async () => {
    directory.failure = Object.assign(
      new Error(`failed on ${BOUND_VALUES.join(" ")}`),
      { code: "XX000", detail: BOUND_VALUES.join(" ") },
    );
    answerWith(readsOfRow("live"), drawsId, networkFailure(), readsSlug);

    const failure = await rejectionOf(
      newStore().provisionOrganization(request),
    );

    expect(failure).toBeInstanceOf(ProvisioningStoreError);
    expect((failure as ProvisioningStoreError).cause).toEqual({
      name: "Error",
      code: "XX000",
    });
    expect(markersFoundOn(failure, BOUND_VALUES)).toEqual([]);
  });

  it("the call rejects when the row's reply is not the shape asked for, and says so without a cause", async () => {
    answerWith(
      readsOfRow("live"),
      drawsId,
      networkFailure(),
      readsSlug,
      rowsReply({
        fields: LINK_FIELDS,
        rows: [
          [SIGN_UP_ID, SLUG, DISPLAY_NAME, ADDRESS, "ro", "f", null, null],
        ],
      }),
    );

    const failure = await rejectionOf(
      newStore().provisionOrganization(request),
    );

    expect(failure).toBeInstanceOf(ProvisioningStoreError);
    expect((failure as Error).cause).toBeUndefined();
  });
});

describe("a store without a usable connection", () => {
  it("is made with no PROVISIONING_DATABASE_URL, and the first call rejects with the typed error and nothing sent", async () => {
    vi.stubEnv("PROVISIONING_DATABASE_URL", "");

    const failure = await rejectionOf(
      newStore(null).provisionOrganization(request),
    );

    expect(failure).toBeInstanceOf(ProvisioningStoreError);
    expect((failure as Error).cause).toEqual({
      name: "ProvisioningDatabaseUrlMissingError",
    });
    expect(requestLog).toEqual([]);
  });

  it("refuses a PROVISIONING_DATABASE_URL that names another database than DATABASE_URL: a read-stage failure of the typed error, nothing sent, neither value named", async () => {
    const facts: AttemptFailureFact[] = [];
    vi.stubEnv(
      "PROVISIONING_DATABASE_URL",
      "postgres://role_one:secretone@ep-one-111111.region.example.invalid/databaseone",
    );
    vi.stubEnv(
      "DATABASE_URL",
      "postgres://role_two:secrettwo@ep-two-222222.region.example.invalid/databasetwo",
    );
    const store = new NeonProvisioningStore({
      tenantApex: TENANT_APEX,
      platformSignUpHost: PLATFORM_SIGN_UP_HOST,
      directory,
      onAttemptFailure: (fact) => {
        facts.push(fact);
      },
    });

    const failure = await rejectionOf(store.provisionOrganization(request));

    expect(failure).toBeInstanceOf(ProvisioningStoreError);
    expect((failure as Error).cause).toEqual({
      name: "ProvisioningDatabaseMismatchError",
    });
    expect(facts).toEqual([
      {
        stage: "read",
        errorType: "ProvisioningDatabaseMismatchError",
        sqlState: undefined,
      },
    ]);
    expect(requestLog).toEqual([]);
    const leaked = [
      "role_one",
      "secretone",
      "ep-one",
      "databaseone",
      "role_two",
      "secrettwo",
      "ep-two",
      "databasetwo",
    ];
    expect(markersFoundOn(failure, leaked)).toEqual([]);
    expect(JSON.stringify(facts)).not.toMatch(/ep-|database(one|two)|secret/);
  });

  it("refuses again on every call, as the first refusal opened nothing to keep", async () => {
    vi.stubEnv(
      "PROVISIONING_DATABASE_URL",
      "postgres://role_one:secretone@ep-one-111111.region.example.invalid/databaseone",
    );
    vi.stubEnv("DATABASE_URL", "");
    const store = newStore(null);

    const first = await rejectionOf(store.readLink(TOKEN_HASH));
    vi.stubEnv(
      "DATABASE_URL",
      "postgres://role_two:secrettwo@ep-one-111111-pooler.region.example.invalid/databaseone",
    );
    answerWith(readsSlug, readsOfRow("live"));
    const second = await store.readLink(TOKEN_HASH);

    expect((first as Error).cause).toEqual({
      name: "ProvisioningDatabaseMismatchError",
    });
    expect(second.kind).toBe("ready");
  });

  it("refuses a connection string that is not one, naming none of it", async () => {
    const failure = await rejectionOf(
      newStore(`${TOKEN_HASH} not a url`).readLink(TOKEN_HASH),
    );

    expect(failure).toBeInstanceOf(ProvisioningStoreError);
    expect(markersFoundOn(failure, [TOKEN_HASH])).toEqual([]);
    expect(requestLog).toEqual([]);
  });

  it.each([
    ["a tenant apex that is no host", { tenantApex: "Not A Host" }],
    [
      "a platform sign-up host with a port",
      { platformSignUpHost: "join.x:3000" },
    ],
  ])("refuses %s when it is made", (_name, overrides) => {
    expect(
      () =>
        new NeonProvisioningStore({
          tenantApex: TENANT_APEX,
          platformSignUpHost: PLATFORM_SIGN_UP_HOST,
          directory,
          ...overrides,
        }),
    ).toThrow(RangeError);
  });
});

describe("reading a link", () => {
  it("answers ready for a live link whose address is free, in the settlement's order, with no id drawn and no batch", async () => {
    answerWith(readsSlug, readsOfRow("live"));

    const reading = await newStore().readLink(TOKEN_HASH);

    expect(reading).toEqual({
      kind: "ready",
      email: ADDRESS,
      displayName: DISPLAY_NAME,
      host: `${SLUG}.${TENANT_APEX}`,
    });
    expect(orderSent()).toEqual(["read-slug", "directory", "read-row"]);
  });

  it("answers address-taken for a live link whose name the directory holds, and never try-again", async () => {
    directory.isHeld = true;
    answerWith(readsSlug, readsOfRow("live"));

    expect(await newStore().readLink(TOKEN_HASH)).toEqual({
      kind: "address-taken",
    });
  });

  it("rejects when a read fails, and is never answered as a state", async () => {
    answerWith(refusalReply({ code: CHECK_VIOLATION }));

    const failure = await rejectionOf(newStore().readLink(TOKEN_HASH));

    expect(failure).toBeInstanceOf(ProvisioningStoreError);
    expect((failure as ProvisioningStoreError).operation).toBe("read a link");
  });
});

describe("the hook that tells an operator of a failed attempt", () => {
  const MISSING_GRANT = "42501";
  let facts: AttemptFailureFact[];

  function storeWith(
    hook: (fact: AttemptFailureFact) => unknown,
    connectionUrl: string | null = WELL_FORMED_UNREACHABLE_VALUE,
  ): NeonProvisioningStore {
    return new NeonProvisioningStore({
      tenantApex: TENANT_APEX,
      platformSignUpHost: PLATFORM_SIGN_UP_HOST,
      directory,
      ...(connectionUrl === null ? {} : { connectionUrl }),
      onAttemptFailure: hook as (fact: AttemptFailureFact) => void,
    });
  }

  const recording = (fact: AttemptFailureFact): void => {
    facts.push(fact);
  };

  beforeEach(() => {
    facts = [];
  });

  it("is told once, after the settlement, of a batch refused for lack of a grant that ends as try-again, with the stage, the type and the SQLSTATE and nothing else", async () => {
    answerWith(
      readsOfRow("live"),
      drawsId,
      refusalReply({
        code: MISSING_GRANT,
        message: `permission denied ${BOUND_VALUES.join(" ")}`,
        detail: `Failing row contains (${BOUND_VALUES.join(", ")})`,
      }),
      readsSlug,
      readsOfRow("live"),
    );

    const outcome = await storeWith(recording).provisionOrganization(request);

    expect(outcome).toEqual({ kind: "try-again" });
    expect(facts).toEqual([
      { stage: "send", errorType: "NeonDbError", sqlState: MISSING_GRANT },
    ]);
    const [fact] = facts;
    expect(Object.getPrototypeOf(fact)).toBe(Object.prototype);
    expect(Object.keys(fact ?? {}).sort()).toEqual([
      "errorType",
      "sqlState",
      "stage",
    ]);
    const shown = JSON.stringify(fact);
    for (const value of [...BOUND_VALUES, SIGN_UP_ID]) {
      expect(shown).not.toContain(value);
    }
    expect(Object.values(fact ?? {})).not.toContain("42");
  });

  it("is given a fresh object for each call, so one an operator keeps or changes is not the next one", async () => {
    answerWith(
      readsOfRow("live"),
      drawsId,
      networkFailure(),
      readsSlug,
      readsOfRow("live"),
      readsOfRow("live"),
      drawsId,
      networkFailure(),
      readsSlug,
      readsOfRow("live"),
    );
    const store = storeWith((fact) => {
      facts.push(fact);
      (fact as { stage: string }).stage = "changed";
    });

    await store.provisionOrganization(request);
    await store.provisionOrganization(request);

    expect(facts).toHaveLength(2);
    expect(facts[0]).not.toBe(facts[1]);
    expect(facts[1]).toMatchObject({ stage: "changed" });
  });

  it.each([
    [
      "the first read",
      () => [refusalReply({ code: "57P01" }), readsSlug, readsOfRow("live")],
      { stage: "read", errorType: "NeonDbError", sqlState: "57P01" },
    ],
    [
      "the draw of the id",
      () => [
        readsOfRow("live"),
        refusalReply({ code: MISSING_GRANT }),
        readsSlug,
        readsOfRow("live"),
      ],
      { stage: "draw", errorType: "NeonDbError", sqlState: MISSING_GRANT },
    ],
    [
      "a drawn id of 1, which names an organization that exists",
      () => [
        readsOfRow("live"),
        rowsReply(drawReplyOf("1")),
        readsSlug,
        readsOfRow("live"),
      ],
      {
        stage: "draw",
        errorType: "ProvisioningStoreError",
        sqlState: undefined,
      },
    ],
    [
      "a drawn id of 2, which names an organization that exists",
      () => [
        readsOfRow("live"),
        rowsReply(drawReplyOf("2")),
        readsSlug,
        readsOfRow("live"),
      ],
      {
        stage: "draw",
        errorType: "ProvisioningStoreError",
        sqlState: undefined,
      },
    ],
    [
      "the batch's network",
      () => [
        readsOfRow("live"),
        drawsId,
        networkFailure(),
        readsSlug,
        readsOfRow("live"),
      ],
      { stage: "send", errorType: "NeonDbError", sqlState: undefined },
    ],
  ] as const)(
    "names the stage when %s fails and the visitor is told try-again",
    async (_name, replies, expected) => {
      answerWith(...replies());

      const outcome = await storeWith(recording).provisionOrganization(request);

      expect(outcome).toEqual({ kind: "try-again" });
      expect(facts).toEqual([expected]);
      expect(transactions()).toHaveLength(expected.stage === "send" ? 1 : 0);
    },
  );

  it.each([
    [
      "a failed batch whose row is then consumed: a double submit ending in the login",
      "go-to-login",
      1,
      () => {
        answerWith(
          readsOfRow("live"),
          drawsId,
          refusalReply({ code: "2201F" }),
          readsSlug,
          readsOfRow("consumed"),
        );
      },
    ],
    [
      "a failed batch whose name the directory then holds",
      "address-taken",
      1,
      () => {
        directory.isHeld = true;
        answerWith(
          readsOfRow("live"),
          drawsId,
          refusalReply({ code: "23505" }),
          readsSlug,
          readsOfRow("live"),
        );
      },
    ],
    [
      "a failed batch whose row is then expired",
      "link-expired",
      1,
      () => {
        answerWith(
          readsOfRow("live"),
          drawsId,
          networkFailure(),
          readsSlug,
          readsOfRow("expired"),
        );
      },
    ],
    [
      "a batch that lands",
      "go-to-login",
      1,
      () => {
        answerWith(
          readsOfRow("live"),
          drawsId,
          landsTheBatch,
          readsSlug,
          readsOfRow("consumed"),
        );
      },
    ],
    [
      "a consumed link, sent no batch",
      "go-to-login",
      0,
      () => {
        answerWith(readsOfRow("consumed"), readsSlug, readsOfRow("consumed"));
      },
    ],
  ] as const)(
    "is silent when the visitor is told anything but try-again, or the link was never worth a batch: %s",
    async (_name, kind, batches, script) => {
      script();

      const outcome = await storeWith(recording).provisionOrganization(request);

      expect(outcome.kind).toBe(kind);
      expect(transactions()).toHaveLength(batches);
      expect(facts).toEqual([]);
    },
  );

  it("is told, and the call rejects with the settlement's own error unchanged, when the attempt failed and the settlement itself fails", async () => {
    answerWith(
      readsOfRow("live"),
      drawsId,
      refusalReply({ code: MISSING_GRANT }),
      refusalReply({ code: "57P01" }),
    );

    const failure = await rejectionOf(
      storeWith(recording).provisionOrganization(request),
    );

    expect(failure).toBeInstanceOf(ProvisioningStoreError);
    expect((failure as ProvisioningStoreError).operation).toBe("settle a link");
    expect(facts).toEqual([
      { stage: "send", errorType: "NeonDbError", sqlState: MISSING_GRANT },
    ]);
  });

  it("is not told when the settlement fails but no attempt did: the call rejects and the hook stays silent", async () => {
    answerWith(readsOfRow("consumed"), refusalReply({ code: "57P01" }));

    const failure = await rejectionOf(
      storeWith(recording).provisionOrganization(request),
    );

    expect(failure).toBeInstanceOf(ProvisioningStoreError);
    expect(facts).toEqual([]);
  });

  it("is told at most once for a call, whichever way it ends", async () => {
    for (const settlement of [
      [readsSlug, readsOfRow("live")],
      [refusalReply({ code: "57P01" })],
    ]) {
      resetScriptedFetch();
      installScriptedFetch();
      directory = new StubDirectory();
      facts = [];
      answerWith(
        readsOfRow("live"),
        drawsId,
        refusalReply({ code: MISSING_GRANT }),
        ...settlement,
      );

      await storeWith(recording)
        .provisionOrganization(request)
        .catch(() => undefined);

      expect(facts).toHaveLength(1);
    }
  });

  it("does not report a rejected readLink: that call is the caller's to log", async () => {
    answerWith(refusalReply({ code: "57P01" }));

    const failure = await rejectionOf(
      storeWith(recording).readLink(TOKEN_HASH),
    );

    expect(failure).toBeInstanceOf(ProvisioningStoreError);
    expect(facts).toEqual([]);
  });

  it("cannot change the outcome when it throws, and a promise it returns that rejects is not an unhandled rejection", async () => {
    const unhandled: unknown[] = [];
    const listener = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", listener);
    try {
      for (const hook of [
        () => {
          throw new Error(`hook failed on ${BOUND_VALUES.join(" ")}`);
        },
        () => Promise.reject(new Error("hook rejected")),
        async () => {
          await Promise.resolve();
          throw new Error("hook rejected later");
        },
      ]) {
        resetScriptedFetch();
        installScriptedFetch();
        directory = new StubDirectory();
        answerWith(
          readsOfRow("live"),
          drawsId,
          refusalReply({ code: MISSING_GRANT }),
          readsSlug,
          readsOfRow("live"),
        );

        const outcome = await storeWith(hook).provisionOrganization(request);

        expect(outcome).toEqual({ kind: "try-again" });
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    } finally {
      process.off("unhandledRejection", listener);
    }
    expect(unhandled).toEqual([]);
  });

  it("works without a hook", async () => {
    answerWith(
      readsOfRow("live"),
      drawsId,
      refusalReply({ code: MISSING_GRANT }),
      readsSlug,
      readsOfRow("live"),
    );

    expect(await newStore().provisionOrganization(request)).toEqual({
      kind: "try-again",
    });
  });

  it("names a missing PROVISIONING_DATABASE_URL by its own error's name: the settlement cannot read either, and the call rejects", async () => {
    vi.stubEnv("PROVISIONING_DATABASE_URL", "");

    const failure = await rejectionOf(
      storeWith(recording, null).provisionOrganization(request),
    );

    expect(failure).toBeInstanceOf(ProvisioningStoreError);
    expect(driverRequests()).toEqual([]);
    expect(facts).toEqual([
      {
        stage: "read",
        errorType: "ProvisioningDatabaseUrlMissingError",
        sqlState: undefined,
      },
    ]);
  });
});

describe("the role the connection is", () => {
  it.each([
    ["the owner's", "neondb_owner"],
    ["the application's", "app_m18"],
    ["a differently cased provisioning role", "APP_PROVISIONING"],
    ["the provisioning role with a space", "app_provisioning "],
    ["empty", ""],
    ["null", null],
  ] as const)(
    "refuses a connection that is %s: no batch is sent, the visitor is told try again, and the hook names the error alone",
    async (_name, connectedRole) => {
      const facts: AttemptFailureFact[] = [];
      answerWith(
        readsOfRow("live"),
        rowsReply(drawReplyOf("42", { connectedRole })),
        readsSlug,
        readsOfRow("live"),
      );

      const outcome = await storeWithHook(facts).provisionOrganization(request);

      expect(outcome).toEqual({ kind: "try-again" });
      expect(transactions()).toEqual([]);
      expect(facts).toEqual([
        {
          stage: "draw",
          errorType: "ProvisioningRoleError",
          sqlState: undefined,
        },
      ]);
      if (connectedRole !== null && connectedRole !== "") {
        expect(JSON.stringify(facts)).not.toContain(connectedRole);
      }
    },
  );

  it.each([
    ["the owner's", "neondb_owner"],
    ["the application's", "app_m18"],
    ["a differently cased provisioning role", "APP_PROVISIONING"],
    ["empty", ""],
    ["null", null],
  ] as const)(
    "refuses a connection whose current user is the role but whose session user is %s: no batch is sent and the hook names the error alone",
    async (_name, sessionRole) => {
      const facts: AttemptFailureFact[] = [];
      answerWith(
        readsOfRow("live"),
        rowsReply(drawReplyOf("42", { sessionRole })),
        readsSlug,
        readsOfRow("live"),
      );

      const outcome = await storeWithHook(facts).provisionOrganization(request);

      expect(outcome).toEqual({ kind: "try-again" });
      expect(transactions()).toEqual([]);
      expect(facts).toEqual([
        {
          stage: "draw",
          errorType: "ProvisioningRoleError",
          sqlState: undefined,
        },
      ]);
      if (sessionRole !== null && sessionRole !== "") {
        expect(JSON.stringify(facts)).not.toContain(sessionRole);
      }
    },
  );

  it("draws the id and reads both roles in one statement, so no second statement can be answered by another connection", async () => {
    answerWith(
      readsOfRow("live"),
      drawsId,
      landsTheBatch,
      readsSlug,
      readsOfRow("consumed"),
    );

    await newStore().provisionOrganization(request);

    const draw = driverRequests().find(({ statements }) =>
      statements[0]?.text.includes("nextval"),
    );
    expect(draw?.statements).toHaveLength(1);
    expect(draw?.statements[0]?.text).toContain("current_user::text");
    expect(draw?.statements[0]?.text).toContain("session_user::text");
  });

  it.each([
    [
      "no role column",
      { fields: [["organization_id", TEXT_OID]], rows: [["42"]] },
    ],
    [
      "no session role column",
      {
        fields: [
          ["organization_id", TEXT_OID],
          ["connected_role", TEXT_OID],
        ],
        rows: [["42", PROVISIONING_ROLE_NAME]],
      },
    ],
    [
      "a role of the wrong type",
      {
        fields: [
          ["organization_id", TEXT_OID],
          ["connected_role", 23],
          ["session_role", TEXT_OID],
        ],
        rows: [["42", "7", PROVISIONING_ROLE_NAME]],
      },
    ],
  ] as const)(
    "refuses a draw with %s, and sends no batch",
    async (_name, reply) => {
      answerWith(
        readsOfRow("live"),
        rowsReply(reply as unknown as ScriptedResult),
        readsSlug,
        readsOfRow("live"),
      );

      const outcome = await newStore().provisionOrganization(request);

      expect(outcome).toEqual({ kind: "try-again" });
      expect(transactions()).toEqual([]);
    },
  );

  it("checks the role before the id: a connection that is not the role is refused even when the id is no id at all", async () => {
    const facts: AttemptFailureFact[] = [];
    answerWith(
      readsOfRow("live"),
      rowsReply(drawReplyOf("not an id", { connectedRole: "app_m18" })),
      readsSlug,
      readsOfRow("live"),
    );

    await storeWithHook(facts).provisionOrganization(request);

    expect(facts.map(({ errorType }) => errorType)).toEqual([
      "ProvisioningRoleError",
    ]);
  });

  it("is an error that names the expected role and neither the one found nor a connection", () => {
    const message = new ProvisioningRoleError().message;

    expect(message).toContain("app_provisioning");
    expect(message).not.toMatch(/postgres|neondb|app_m18|@/);
  });

  it("is the role that migration 0060's guard names by its literal, so the two cannot drift apart", () => {
    const migration = readFileSync(
      new URL(
        "../src/migrations/0060_guard_provisioning_inserts.sql",
        import.meta.url,
      ),
      "utf8",
    );

    expect(migration).toContain(`current_user <> '${PROVISIONING_ROLE_NAME}'`);
  });
});

describe("the token hash a call is made with", () => {
  it.each([
    "",
    "abc",
    "AB".repeat(32),
    "ab".repeat(31),
    "ab".repeat(33),
    `${"ab".repeat(31)}zz`,
  ])(
    "is refused at both entry points before any read when it is %j",
    async (tokenHash) => {
      const store = newStore();

      const provisioning = await rejectionOf(
        store.provisionOrganization(provisioningRequestOf(tokenHash)),
      );
      const reading = await rejectionOf(store.readLink(tokenHash));

      expect(provisioning).toBeInstanceOf(Error);
      expect(reading).toBeInstanceOf(Error);
      expect(driverRequests()).toEqual([]);
      expect(requestLog).toEqual([]);
      for (const failure of [provisioning, reading]) {
        expect(markersFoundOn(failure, [tokenHash].filter(Boolean))).toEqual(
          [],
        );
      }
    },
  );
});

describe("what a holder of the store can reach", () => {
  const MARKER_URL =
    "postgresql://marker-user:marker-secret@marker-host.invalid/marker_db";

  function markedStore(): NeonProvisioningStore {
    return new NeonProvisioningStore({
      tenantApex: TENANT_APEX,
      platformSignUpHost: PLATFORM_SIGN_UP_HOST,
      directory,
      connectionUrl: MARKER_URL,
    });
  }

  it.each([
    "options",
    "sql",
    "connection",
    "rowsOf",
    "attemptBatch",
    "allocateOrganizationId",
  ])("gives nothing for the member %s by name", (member) => {
    expect(
      (markedStore() as unknown as Record<string, unknown>)[member],
    ).toBeUndefined();
  });

  it("shows no part of the connection string when inspected, serialized or listed after a connection was opened", async () => {
    answerWith(readsOfRow("consumed"), readsSlug, readsOfRow("consumed"));
    const store = markedStore();
    await store.provisionOrganization(request).catch(() => undefined);

    const shown = [
      inspect(store, { depth: 10, showHidden: true }),
      JSON.stringify(store),
      Object.getOwnPropertyNames(store).join(","),
      Object.getOwnPropertySymbols(store).map(String).join(","),
      Object.getOwnPropertyNames(Object.getPrototypeOf(store)).join(","),
    ].join("\n");

    for (const part of [
      "marker-user",
      "marker-secret",
      "marker-host",
      "marker_db",
    ]) {
      expect(shown).not.toContain(part);
    }
  });
});

describe("a failure that is a Proxy which refuses to be asked what it is", () => {
  const trapping = (): unknown =>
    new Proxy(new Error("trapped"), {
      getPrototypeOf() {
        throw new Error("the trap");
      },
      get() {
        throw new Error("the trap");
      },
    });
  const revoked = (): unknown => {
    const { proxy, revoke } = Proxy.revocable(new Error("revoked"), {});
    revoke();
    return proxy;
  };

  it.each([
    ["a trapping Proxy", trapping],
    ["a revoked Proxy", revoked],
  ])(
    "still settles the call when the attempt fails with %s, and the hook is told a type name and nothing else",
    async (_name, makeFailure) => {
      const facts: AttemptFailureFact[] = [];
      answerWith(readsOfRow("live"), drawsId, readsSlug, readsOfRow("live"));
      const store = new NeonProvisioningStore({
        tenantApex: TENANT_APEX,
        platformSignUpHost: PLATFORM_SIGN_UP_HOST,
        directory,
        connectionUrl: WELL_FORMED_UNREACHABLE_VALUE,
        mintId: () => {
          throw makeFailure();
        },
        onAttemptFailure: (fact) => {
          facts.push(fact);
        },
      });

      const outcome = await store.provisionOrganization(request);

      expect(outcome).toEqual({ kind: "try-again" });
      expect(facts).toHaveLength(1);
      expect(facts[0]?.stage).toBe("send");
      expect(facts[0]?.errorType).toMatch(/^[A-Za-z][A-Za-z0-9_]*$/);
      expect(transactions()).toEqual([]);
    },
  );

  it.each([
    ["a trapping Proxy", trapping],
    ["a revoked Proxy", revoked],
  ])(
    "is turned into a ProvisioningStoreError, not the trap's own error, when the settlement fails with %s",
    async (_name, makeFailure) => {
      directory.failure = makeFailure();
      answerWith(readsOfRow("consumed"), readsSlug);

      const failure = await rejectionOf(newStore().readLink(TOKEN_HASH));

      expect(failure).toBeInstanceOf(ProvisioningStoreError);
      expect((failure as ProvisioningStoreError).operation).toBe("read a link");
    },
  );
});
