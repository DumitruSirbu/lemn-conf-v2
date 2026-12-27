import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { generateAccountId } from "../src/generate-account-id.js";
import type { LiveNameDirectory } from "../src/live-name-directory.js";
import { NeonLiveNameDirectory } from "../src/neon-live-name-directory.js";
import { NeonProvisioningStore } from "../src/neon-provisioning-store.js";
import { InvalidConnectionUrlError } from "../src/open-database.js";
import {
  ProvisioningDatabaseMismatchError,
  ProvisioningDatabaseUrlMissingError,
  openProvisioningDatabase,
} from "../src/open-provisioning-database.js";
import { PROVISIONING_STEPS } from "../src/provisioning-batch.js";
import { PROVISIONING_ROLE_NAME } from "../src/provisioning-role.js";
import { ProvisioningStoreError } from "../src/provisioning-store-error.js";
import type {
  LinkReading,
  ProvisioningOutcome,
} from "../src/provisioning-store.js";
import {
  WELL_FORMED_UNREACHABLE_VALUE,
  markersFoundOn,
} from "./support/leaked-connection-markers.js";
import {
  CONSENT_VERSION,
  OTHER_PASSWORD_HASH,
  PASSWORD_HASH,
  provisioningRequestOf,
} from "./support/provisioning-contract.js";
import {
  ADDRESS,
  BATCH_BEHAVIOURS,
  CONSUMED_LOCALE,
  DISPLAY_NAME,
  INT4_OID,
  LINK_FIELDS,
  LinkWorld,
  PLATFORM_SIGN_UP_HOST,
  ROW_KINDS,
  SIGN_UP_ID,
  SLUG,
  TENANT_APEX,
  TOKEN_HASH,
  commitsOf,
  corrupted,
  rowReplyOf,
  slugReplyOf,
  storeOptionsOver,
} from "./support/qa-m23-w4-store-world.js";
import type {
  StoreOverrides,
  BatchBehaviour,
  Corruption,
  LinkField,
  RowKind,
} from "./support/qa-m23-w4-store-world.js";
import { drawReplyOf } from "./support/draw-reply.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  TEXT_OID,
  answerWith,
  driverRequests,
  installScriptedFetch,
  networkFailure,
  refusalReply,
  requestLog,
  resetScriptedFetch,
  restoreFetch,
  rowsReply,
} from "./support/scripted-neon-fetch.js";
import type {
  LogEntry,
  ScriptedResult,
  SentRequest,
} from "./support/scripted-neon-fetch.js";
import {
  importersOfModuleUnder,
  importsOfModule,
  variableSitesIn,
  variableSitesUnder,
} from "./support/variable-census-scanner.js";

/**
 * M23 W4, the Neon provisioning store (ADR 0201 decisions 3 and 4, plan 5.4), adversarial and offline: the real driver
 * with only its network call replaced, and a model of the database behind it (`qa-m23-w4-store-world.ts`). The store's
 * own test replays one script per case; this file plays the whole product of what can happen to a link and asserts the
 * visitor's answer against an oracle written from the ADR's table, and asserts the order of everything sent every time,
 * because the store swallows every failure of a send and a wrong script would otherwise pass in silence.
 *
 * Two kinds of test were left deliberately red or marked `it.fails`, and said which in their names:
 * - red: a contract violation (a malformed reply of the row read as a state);
 * - `it.fails`: a defence or a diagnostic that was absent and did not change an answer. Each flipped red when the store
 *   gained it and is now a plain `it`; the store has all three.
 */
const REPOSITORY_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
const BOUND_VALUES: readonly string[] = [
  TOKEN_HASH,
  PASSWORD_HASH,
  CONSENT_VERSION,
  ADDRESS,
  SLUG,
  DISPLAY_NAME,
  SIGN_UP_ID,
];
const HOLDS: readonly boolean[] = [false, true];
const ACCOUNT_ID_ALPHABET = /^[A-Za-z0-9_-]{21}$/;

function storeOver(
  directory: LiveNameDirectory,
  overrides?: StoreOverrides,
): NeonProvisioningStore {
  return new NeonProvisioningStore(storeOptionsOver(directory, overrides));
}

const FREE_DIRECTORY = { holdsSlugOrHost: () => Promise.resolve(false) };
const DRAWN_ID: ScriptedResult = drawReplyOf("42");

let world: LinkWorld;

beforeEach(() => {
  resetScriptedFetch();
  installScriptedFetch();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  restoreFetch();
});

function nameOf(entry: LogEntry): string {
  if (entry.kind !== "query") return entry.kind;
  const [{ text = "" } = {}] = entry.statements;
  if (text.includes("nextval")) return "draw-id";
  if (text.startsWith("select slug from")) return "read-slug";
  return "read-row";
}

const orderSent = (): string[] => requestLog.map(nameOf);
const transactionsSent = () =>
  driverRequests().filter(({ kind }) => kind === "transaction");

function newWorld(row: RowKind, slug: string = SLUG): LinkWorld {
  world = new LinkWorld(row, slug);
  world.install();
  return world;
}

/** The ADR 0201 decision 4 table, written again from the ADR and not from the code. */
function adrAnswer(
  row: RowKind,
  isHeld: boolean,
  slug: string = SLUG,
): ProvisioningOutcome {
  if (row === "consumed") {
    return {
      kind: "go-to-login",
      host: `${slug}.${TENANT_APEX}`,
      locale: CONSUMED_LOCALE,
    };
  }
  if (row === "live") return { kind: isHeld ? "address-taken" : "try-again" };
  return { kind: "link-expired" };
}

/** The requests a call makes: the first read, the draw and the batch for a live link, then the settlement's reads. */
function expectedOrderOf(first: RowKind, final: RowKind, sendsBatch: boolean) {
  return [
    "read-row",
    ...(first === "live" && sendsBatch ? ["draw-id", "transaction"] : []),
    "read-slug",
    ...(final === "absent" ? [] : ["directory", "read-row"]),
  ];
}

describe("every way a call can end, against the table of ADR 0201 decision 4", () => {
  interface Case {
    readonly first: RowKind;
    readonly behaviour: BatchBehaviour;
    readonly afterRow: RowKind;
    readonly afterHeld: boolean;
  }

  const cases: Case[] = ROW_KINDS.flatMap((first): Case[] => {
    if (first !== "live") {
      return HOLDS.map((afterHeld) => ({
        first,
        behaviour: "commit" as const,
        afterRow: first,
        afterHeld,
      }));
    }
    return BATCH_BEHAVIOURS.flatMap((behaviour): Case[] =>
      commitsOf(behaviour)
        ? [{ first, behaviour, afterRow: "consumed", afterHeld: true }]
        : ROW_KINDS.flatMap((afterRow) =>
            HOLDS.map((afterHeld) => ({
              first,
              behaviour,
              afterRow,
              afterHeld,
            })),
          ),
    );
  });

  it.each(cases)(
    "first read $first, batch $behaviour, then the row $afterRow and the directory held=$afterHeld: the visitor is told what the ADR says, and at most one batch is sent",
    async ({ first, behaviour, afterRow, afterHeld }) => {
      newWorld(first);
      world.behaviours = [behaviour];
      world.afterRefusal = { row: afterRow, isHeld: afterHeld };
      world.isHeld = afterHeld;

      const outcome = await storeOver(world.directory()).provisionOrganization(
        provisioningRequestOf(TOKEN_HASH),
      );

      const final = first === "live" ? afterRow : first;
      const held = first === "live" && commitsOf(behaviour) ? true : afterHeld;
      expect(outcome).toEqual(adrAnswer(final, held));
      expect(orderSent()).toEqual(expectedOrderOf(first, final, true));
      expect(transactionsSent()).toHaveLength(first === "live" ? 1 : 0);
      if (final !== "absent") {
        expect(world.asked).toEqual([
          { slug: SLUG, host: `${SLUG}.${TENANT_APEX}` },
        ]);
      }
    },
  );

  it("never answers taken for a link whose own organization committed, whatever the directory says about the slug", async () => {
    for (const behaviour of ["commit", "commit-lost-empty-reply"] as const) {
      resetScriptedFetch();
      installScriptedFetch();
      newWorld("live");
      world.behaviours = [behaviour];

      const outcome = await storeOver(world.directory()).provisionOrganization(
        provisioningRequestOf(TOKEN_HASH),
      );

      expect(world.isHeld).toBe(true);
      expect(outcome.kind).toBe("go-to-login");
    }
  });

  it("answers a link that expired between the read and the batch as expired, after a guard abort, and sends the batch once", async () => {
    newWorld("live");
    world.behaviours = ["refuse-guard-abort"];
    world.afterRefusal = { row: "expired", isHeld: false };

    const outcome = await storeOver(world.directory()).provisionOrganization(
      provisioningRequestOf(TOKEN_HASH),
    );

    expect(outcome).toEqual({ kind: "link-expired" });
    expect(transactionsSent()).toHaveLength(1);
  });

  it("answers a link pruned between the settlement's slug read and its row read as expired, and not as a failure", async () => {
    newWorld("live");
    world.behaviours = ["unreachable"];
    world.onDirectoryAsk = () => {
      world.row = "absent";
    };

    const outcome = await storeOver(world.directory()).provisionOrganization(
      provisioningRequestOf(TOKEN_HASH),
    );

    expect(outcome).toEqual({ kind: "link-expired" });
    expect(orderSent()).toEqual([
      "read-row",
      "draw-id",
      "transaction",
      "read-slug",
      "directory",
      "read-row",
    ]);
  });

  it("is told go-to-login, not taken, when the directory is asked at the moment another process commits and the row is read after it", async () => {
    newWorld("live");
    world.behaviours = ["unreachable"];
    world.onDirectoryAsk = () => {
      world.row = "consumed";
      world.isHeld = true;
    };

    const outcome = await storeOver(world.directory()).provisionOrganization(
      provisioningRequestOf(TOKEN_HASH),
    );

    expect(outcome.kind).toBe("go-to-login");
  });

  it("reads a link the same way: the directory first and the row last, so a commit in between is a login and never taken", async () => {
    newWorld("live");
    world.onDirectoryAsk = () => {
      world.row = "consumed";
      world.isHeld = true;
    };

    const reading = await storeOver(world.directory()).readLink(TOKEN_HASH);

    expect(reading.kind).toBe("go-to-login");
    expect(orderSent()).toEqual(["read-slug", "directory", "read-row"]);
  });

  it.each([
    ["a slug held by an organization", "address-taken", true],
    ["a free slug and host", "try-again", false],
  ] as const)(
    "after a unique violation on %s the answer is %s, and the violated constraint's name is never consulted",
    async (_name, kind, isHeld) => {
      const answers: string[] = [];
      for (const constraint of [
        undefined,
        "organizations_slug_key",
        "organization_domains_pkey",
        "organization_signups_token_hash_key",
        "a_name_no_table_has",
      ]) {
        resetScriptedFetch();
        installScriptedFetch();
        newWorld("live");
        world.behaviours = ["refuse-unique-violation"];
        world.uniqueViolationConstraint = constraint;
        world.afterRefusal = { row: "live", isHeld };

        const outcome = await storeOver(
          world.directory(),
        ).provisionOrganization(provisioningRequestOf(TOKEN_HASH));

        answers.push(outcome.kind);
      }

      expect(answers).toEqual(Array.from({ length: 5 }, () => kind));
    },
  );
});

describe("what each read asks of the database", () => {
  it("binds the link's token hash alone, by equality, in the slug read and in the row read, and asks the draw of the identity sequence", async () => {
    newWorld("live");

    await storeOver(world.directory()).provisionOrganization(
      provisioningRequestOf(TOKEN_HASH),
    );

    const reads = driverRequests().flatMap(({ kind, statements }) =>
      kind === "query" ? statements : [],
    );
    const slugRead = reads.find(({ text }) => text.startsWith("select slug"));
    const rowRead = reads.find(({ text }) => text.includes("is_consumed"));
    const draw = reads.find(({ text }) => text.includes("nextval"));
    expect(slugRead?.text).toMatch(/ where token_hash = \$1::text$/);
    expect(rowRead?.text).toMatch(/ where token_hash = \$1::text$/);
    expect(slugRead?.params).toEqual([TOKEN_HASH]);
    expect(rowRead?.params).toEqual([TOKEN_HASH]);
    expect(draw?.text).toBe(
      "select nextval('public.organizations_id_seq')::text as organization_id, current_user::text as connected_role, session_user::text as session_role",
    );
    expect(draw?.params).toEqual([]);
  });

  it("asks the directory for the slug or the host, any organization of any status, in one read-only statement", async () => {
    answerWith(
      rowsReply({
        fields: [["holds_name", 16]],
        rows: [["f"]],
      }),
    );

    await new NeonLiveNameDirectory(
      WELL_FORMED_UNREACHABLE_VALUE,
    ).holdsSlugOrHost({ slug: SLUG, host: `${SLUG}.${TENANT_APEX}` });

    const [statement] = driverRequests().flatMap(
      (request) => request.statements,
    );
    expect(statement?.text).toMatch(
      /select \( exists \(select 1 from organizations where slug = \$1::text\) or exists \(select 1 from organization_domains where host = \$2::text\) \) as holds_name$/,
    );
  });
});

describe("a slug whose host is the platform's own sign-up host", () => {
  it.each(HOLDS)(
    "is told taken and nothing is drawn or sent, whatever the directory would say (held=%s), by provisioning and by a read",
    async (isHeld) => {
      newWorld("live", "join");
      world.isHeld = isHeld;
      const store = storeOver(world.directory());

      const provisioned = await store.provisionOrganization(
        provisioningRequestOf(TOKEN_HASH),
      );
      const read = await store.readLink(TOKEN_HASH);

      expect(provisioned).toEqual({ kind: "address-taken" });
      expect(read).toEqual({ kind: "address-taken" });
      expect(world.asked).toEqual([]);
      expect(orderSent()).not.toContain("draw-id");
      expect(transactionsSent()).toEqual([]);
    },
  );

  it("is compared to the host exactly: a slug that only starts like it is an ordinary one", async () => {
    newWorld("live", "join-us");

    const outcome = await storeOver(world.directory()).provisionOrganization(
      provisioningRequestOf(TOKEN_HASH),
    );

    expect(outcome.kind).toBe("go-to-login");
    expect(transactionsSent()).toHaveLength(1);
  });

  it.each([
    "JOIN.tenants.example.test",
    "Join.tenants.example.test",
    "join.TENANTS.example.test",
    "join.tenants.example.test.",
    "https://join.tenants.example.test",
    "join.tenants.example.test:443",
    "join.tenants.example.test/",
    " join.tenants.example.test",
    "join.tenants.example.test\n",
    "",
  ])(
    "is refused when the platform host is configured as %j, which would otherwise never match a slug's host",
    (host) => {
      const failure = (() => {
        try {
          new NeonProvisioningStore({
            tenantApex: TENANT_APEX,
            platformSignUpHost: host,
            directory: { holdsSlugOrHost: () => Promise.resolve(false) },
          });
        } catch (error) {
          return error;
        }
        return undefined;
      })();

      expect(failure).toBeInstanceOf(RangeError);
      expect(markersFoundOn(failure, [host].filter(Boolean))).toEqual([]);
    },
  );

  it.each([
    "TENANTS.example.test",
    "tenants.example.test.",
    "localhost",
    "example",
    "tenants.example.test:3000",
    "*.example.test",
    "a".repeat(190) + ".test",
    "",
  ])("is refused when the tenant apex is %j", (apex) => {
    expect(
      () =>
        new NeonProvisioningStore({
          tenantApex: apex,
          platformSignUpHost: PLATFORM_SIGN_UP_HOST,
          directory: { holdsSlugOrHost: () => Promise.resolve(false) },
        }),
    ).toThrow(RangeError);
  });
});

describe("two submits of one link that overlap", () => {
  it("answers both with the login, sends two batches of which one commits, and keeps the first committed password", async () => {
    newWorld("live");
    world.draws = ["10", "11"];
    const store = storeOver(world.directory());

    const outcomes = await Promise.all([
      store.provisionOrganization(
        provisioningRequestOf(TOKEN_HASH, PASSWORD_HASH),
      ),
      store.provisionOrganization(
        provisioningRequestOf(TOKEN_HASH, OTHER_PASSWORD_HASH),
      ),
    ]);

    const hashOf = (batch: SentRequest | undefined) =>
      batch?.statements
        .flatMap(({ params }) => params)
        .find(
          (param) => param === PASSWORD_HASH || param === OTHER_PASSWORD_HASH,
        );
    expect(outcomes.map(({ kind }) => kind)).toEqual([
      "go-to-login",
      "go-to-login",
    ]);
    expect(transactionsSent()).toHaveLength(2);
    expect(
      transactionsSent().map((batch) => batch.statements[0]?.params[0]),
    ).toEqual(["10", "11"]);
    expect(new Set(transactionsSent().map(hashOf))).toEqual(
      new Set([PASSWORD_HASH, OTHER_PASSWORD_HASH]),
    );
    expect(world.committed).toBe(world.batches[0]);
    expect(hashOf(world.committed)).toBe(hashOf(world.batches[0]));
    expect(hashOf(world.committed)).not.toBe(hashOf(world.batches[1]));
  });

  it.each([2, 3, 5, 8])(
    "answers every one of %i callers with the login, and none with taken, try-again or a rejection",
    async (callers) => {
      newWorld("live");
      world.draws = Array.from({ length: callers }, (_, at) => String(10 + at));
      const store = storeOver(world.directory());

      const outcomes = await Promise.all(
        Array.from({ length: callers }, () =>
          store.provisionOrganization(provisioningRequestOf(TOKEN_HASH)),
        ),
      );

      expect(outcomes.every(({ kind }) => kind === "go-to-login")).toBe(true);
      expect(transactionsSent().length).toBeGreaterThanOrEqual(1);
      expect(transactionsSent().length).toBeLessThanOrEqual(callers);
    },
  );

  it("sends no batch for a call that begins after the first commit", async () => {
    newWorld("live");
    const store = storeOver(world.directory());
    await store.provisionOrganization(provisioningRequestOf(TOKEN_HASH));

    const second = await store.provisionOrganization(
      provisioningRequestOf(TOKEN_HASH),
    );

    expect(second.kind).toBe("go-to-login");
    expect(transactionsSent()).toHaveLength(1);
  });
});

describe("a read never changes anything", () => {
  const readCases = ROW_KINDS.flatMap((row) =>
    HOLDS.map((isHeld) => ({ row, isHeld })),
  );

  it.each(readCases)(
    "readLink of a $row link with the directory held=$isHeld sends no draw and no batch and answers as provisioning would",
    async ({ row, isHeld }) => {
      newWorld(row);
      world.isHeld = isHeld;

      const reading: LinkReading = await storeOver(world.directory()).readLink(
        TOKEN_HASH,
      );

      expect(orderSent()).toEqual([
        "read-slug",
        ...(row === "absent" ? [] : ["directory", "read-row"]),
      ]);
      if (row === "live" && !isHeld) {
        expect(reading).toEqual({
          kind: "ready",
          email: ADDRESS,
          displayName: DISPLAY_NAME,
          host: `${SLUG}.${TENANT_APEX}`,
        });
      } else {
        expect(reading).toEqual(adrAnswer(row, isHeld));
      }
    },
  );
});

describe("a reply of the wrong shape is never read as a state", () => {
  const HOW: readonly Corruption[] = [
    "missing",
    "null",
    "wrong-type",
    "extra-row",
  ];
  const FIELDS = LINK_FIELDS.map(([name]) => name);
  /** What the answer for each state is made of: a field outside it may be ignored, one inside it must not be guessed. */
  const NEEDED: Readonly<
    Record<Exclude<RowKind, "absent">, readonly LinkField[]>
  > = {
    live: ["slug", "display_name", "email", "is_consumed", "is_expired"],
    consumed: ["slug", "is_consumed", "default_locale", "organization_id"],
    expired: ["is_consumed", "is_expired"],
  };
  const sweep = (["live", "consumed", "expired"] as const).flatMap((state) =>
    FIELDS.flatMap((field) =>
      HOW.map((how) => ({
        state,
        field,
        how,
        isNeeded: how === "extra-row" || NEEDED[state].includes(field),
      })),
    ),
  );

  it.each(sweep)(
    "readLink of a $state link whose reply has $field $how is a rejection when the answer rests on it",
    async ({ state, field, how, isNeeded }) => {
      newWorld(state);
      world.rowReplies = [corrupted(rowReplyOf(state), field, how)];

      const failure = await storeOver(world.directory())
        .readLink(TOKEN_HASH)
        .then(
          (reading) => reading,
          (error: unknown) => error,
        );

      if (isNeeded) {
        expect(failure).toBeInstanceOf(ProvisioningStoreError);
      } else {
        const answeredOrRejected =
          failure instanceof ProvisioningStoreError ||
          typeof (failure as LinkReading).kind === "string";
        expect(answeredOrRejected).toBe(true);
      }
    },
  );

  it.each(sweep.filter(({ state, isNeeded }) => state === "live" && isNeeded))(
    "provisioning sends no batch when the first read of a live link has $field $how, and settles by a clean read",
    async ({ field, how }) => {
      newWorld("live");
      world.rowReplies = [corrupted(rowReplyOf("live"), field, how)];

      const outcome = await storeOver(world.directory()).provisionOrganization(
        provisioningRequestOf(TOKEN_HASH),
      );

      expect(transactionsSent()).toEqual([]);
      expect(outcome).toEqual({ kind: "try-again" });
    },
  );

  it.each([
    ["no column of the name", { fields: [["other", TEXT_OID]], rows: [["x"]] }],
    ["a null slug", { fields: [["slug", TEXT_OID]], rows: [[null]] }],
    ["a numeric slug", { fields: [["slug", INT4_OID]], rows: [["7"]] }],
    ["two rows", { fields: [["slug", TEXT_OID]], rows: [[SLUG], [SLUG]] }],
  ] as const)(
    "a settlement whose slug read has %s rejects the call and is not answered as a state",
    async (_name, reply) => {
      answerWith(
        rowsReply(rowReplyOf("live")),
        rowsReply(DRAWN_ID),
        networkFailure(),
        rowsReply(reply as unknown as ScriptedResult),
      );

      const failure = await rejectionOf(
        storeOver(FREE_DIRECTORY).provisionOrganization(
          provisioningRequestOf(TOKEN_HASH),
        ),
      );

      expect(failure).toBeInstanceOf(ProvisioningStoreError);
      expect(driverRequests()).toHaveLength(4);
    },
  );
});

describe("the id drawn for the organization", () => {
  const VALID = ["3", "4", "42", "1000000", "9007199254740991"];

  async function provisionWithDraw(text: string | null): Promise<{
    readonly sent: number;
    readonly outcome: ProvisioningOutcome;
  }> {
    resetScriptedFetch();
    installScriptedFetch();
    newWorld("live");
    world.behaviours = ["unreachable"];
    world.drawReplies = [drawReplyOf(text)];
    const outcome = await storeOver(world.directory()).provisionOrganization(
      provisioningRequestOf(TOKEN_HASH),
    );
    return { sent: transactionsSent().length, outcome };
  }

  it.each(VALID)(
    "accepts %s and names it in the batch's context statement, once",
    async (text) => {
      await provisionWithDraw(text);

      const [batch] = transactionsSent();
      expect(batch?.statements[0]?.params).toEqual([text]);
    },
  );

  it.each([
    "",
    " 7",
    "7 ",
    "+7",
    "-7",
    "007",
    "0",
    "7.0",
    "1e3",
    "NaN",
    "Infinity",
    "0x10",
    "٣",
    "9007199254740992",
    "9007199254740993",
    "99999999999999999999",
  ])(
    "refuses the draw %j: no batch is sent and the visitor is told to try again",
    async (text) => {
      const { sent, outcome } = await provisionWithDraw(text);

      expect(sent).toBe(0);
      expect(outcome).toEqual({ kind: "try-again" });
    },
  );

  it("refuses a null draw, no draw, and two draws, and sends no batch for any", async () => {
    for (const reply of [
      drawReplyOf(null),
      { ...drawReplyOf("5"), rows: [] },
      {
        ...drawReplyOf("5"),
        rows: [
          ["5", PROVISIONING_ROLE_NAME, PROVISIONING_ROLE_NAME],
          ["6", PROVISIONING_ROLE_NAME, PROVISIONING_ROLE_NAME],
        ],
      },
      { fields: [["other", TEXT_OID]], rows: [["5"]] },
    ] as const) {
      resetScriptedFetch();
      installScriptedFetch();
      newWorld("live");
      world.behaviours = ["unreachable"];
      world.drawReplies = [reply as never];

      const outcome = await storeOver(world.directory()).provisionOrganization(
        provisioningRequestOf(TOKEN_HASH),
      );

      expect(transactionsSent()).toEqual([]);
      expect(outcome).toEqual({ kind: "try-again" });
    }
  });

  it("sends a batch exactly for the texts of a safe integer from 3 up, over any text", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          fc.string({
            maxLength: 22,
            unit: fc.constantFrom(
              "0",
              "1",
              "7",
              "9",
              "+",
              "-",
              ".",
              " ",
              "e",
              "E",
            ),
          }),
          fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }).map(String),
          fc.bigInt({ min: 2n ** 53n, max: 2n ** 70n }).map(String),
        ),
        async (text) => {
          const { sent } = await provisionWithDraw(text);

          const isNewOrganizationId =
            /^[1-9][0-9]{0,15}$/.test(text) &&
            Number.isSafeInteger(Number(text)) &&
            Number(text) >= 3;
          expect(sent === 1).toBe(isNewOrganizationId);
        },
      ),
      { numRuns: 120 },
    );
  });

  // The sequence is behind the organizations that already exist. Organizations 1 and 2 are made by a migration (ADR 0151:
  // every later one is 3 or more), so a drawn 1 or 2 is not an id to open a transaction under.
  it.each(["1", "2"])(
    "refuses the draw %s, which names an organization that already exists, and sends no batch under it",
    async (text) => {
      const { sent } = await provisionWithDraw(text);

      expect(sent).toBe(0);
    },
  );
});

describe("the ids the process draws for the administrator and the first price book version", () => {
  const FIRST_OF_EACH_CALL = 80;

  async function provisionedBatches(count: number) {
    const batches = [];
    for (let at = 0; at < count; at += 1) {
      resetScriptedFetch();
      installScriptedFetch();
      newWorld("live");
      world.draws = [String(10 + at)];
      await storeOver(world.directory()).provisionOrganization(
        provisioningRequestOf(TOKEN_HASH),
      );
      const [batch] = transactionsSent();
      if (batch === undefined) throw new Error("no batch was sent");
      batches.push(batch);
    }
    return batches;
  }

  it("draws 21 URL-safe characters for each, never the same for the two, never again across calls, and aligns each where the batch uses it", async () => {
    const seen = new Set<string>();
    for (const batch of await provisionedBatches(FIRST_OF_EACH_CALL)) {
      const text = (needle: string) =>
        batch.statements.filter((statement) =>
          statement.text.startsWith(needle),
        );
      const [administrator] = text("insert into accounts ");
      const [version] = text("insert into price_book_versions ");
      const [draft] = text("insert into price_book_draft ");
      const accountId = administrator?.params.find(
        (param) => typeof param === "string" && ACCOUNT_ID_ALPHABET.test(param),
      ) as string;
      const versionId = version?.params[1] as string;

      expect(accountId).toMatch(ACCOUNT_ID_ALPHABET);
      expect(versionId).toMatch(ACCOUNT_ID_ALPHABET);
      expect(versionId).not.toBe(accountId);
      expect(version?.params).toContain(accountId);
      expect(draft?.params).toContain(versionId);
      for (const id of [accountId, versionId]) {
        expect(seen.has(id)).toBe(false);
        seen.add(id);
      }
    }
  });

  it("binds the drawn organization id to the context statement and to every statement that writes a row of the organization, and to no other id", async () => {
    for (const organizationId of ["3", "4711", "9007199254740991"]) {
      resetScriptedFetch();
      installScriptedFetch();
      newWorld("live");
      world.draws = [organizationId];
      await storeOver(world.directory()).provisionOrganization(
        provisioningRequestOf(TOKEN_HASH),
      );

      const [batch] = transactionsSent();
      const statements = batch?.statements ?? [];
      expect(statements[0]?.params).toEqual([organizationId]);
      const writes = statements
        .slice(1)
        .filter(
          ({ text }) =>
            /^(insert|update) /.test(text) &&
            !text.includes("insert into organization_signups"),
        );
      expect(writes).toHaveLength(PROVISIONING_STEPS.length);
      for (const { text, params } of writes) {
        expect(params.map(String), text).toContain(organizationId);
      }
    }
  });

  it("draws once and mints two ids per call, whatever happens to the batch", async () => {
    for (const behaviour of [
      "commit",
      "unreachable",
      "refuse-guard-abort",
    ] as const) {
      resetScriptedFetch();
      installScriptedFetch();
      newWorld("live");
      world.behaviours = [behaviour];
      let minted = 0;
      const mintId = () => {
        minted += 1;
        return generateAccountId();
      };

      await storeOver(world.directory(), { mintId }).provisionOrganization(
        provisioningRequestOf(TOKEN_HASH),
      );

      expect(minted).toBe(2);
      expect(orderSent().filter((name) => name === "draw-id")).toHaveLength(1);
    }
  });

  it.each([
    [
      "a mint that throws",
      () => {
        throw new Error(`boom ${ADDRESS}`);
      },
    ],
    ["an id of 20 characters", () => "a".repeat(20)],
    ["an id of 22 characters", () => "a".repeat(22)],
    ["an id with a space", () => `${"a".repeat(20)} `],
    ["an id with a non-ASCII letter", () => `${"a".repeat(20)}é`],
    ["no id", () => undefined as unknown as string],
  ])(
    "%s sends no batch and is answered try-again, with no value in a log",
    async (_name, mintId) => {
      const logged = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      newWorld("live");

      const outcome = await storeOver(world.directory(), {
        mintId,
      }).provisionOrganization(provisioningRequestOf(TOKEN_HASH));

      expect(outcome).toEqual({ kind: "try-again" });
      expect(transactionsSent()).toEqual([]);
      expect(logged).not.toHaveBeenCalled();
    },
  );
});

describe("nothing a visitor or the database supplied reaches an error, a property of it or a log", () => {
  const DRIVER_FIELDS = [
    "detail",
    "hint",
    "where",
    "schema",
    "table",
    "column",
    "constraint",
    "dataType",
    "routine",
    "file",
    "message",
  ] as const;

  function hostileDriverRefusal(code: string) {
    const echo = `Failing row contains (${BOUND_VALUES.join(", ")}) ${WELL_FORMED_UNREACHABLE_VALUE}`;
    return refusalReply({
      code,
      ...Object.fromEntries(DRIVER_FIELDS.map((field) => [field, echo])),
    });
  }

  const silenced = () =>
    (["log", "info", "warn", "error", "debug"] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    );

  it.each(["23514", "23505", "42501", "XX000", "2201F"])(
    "a read of the settlement refused with %s and an echo of every bound value in each field rejects with a type and a code only",
    async (code) => {
      const logged = silenced();
      const settleReads = [
        [hostileDriverRefusal(code)],
        [rowsReply(slugReplyOf("live")), hostileDriverRefusal(code)],
      ];
      for (const reads of settleReads) {
        resetScriptedFetch();
        installScriptedFetch();
        answerWith(
          rowsReply(rowReplyOf("live")),
          rowsReply(DRAWN_ID),
          networkFailure(),
          ...reads,
        );

        const failure = await rejectionOf(
          storeOver(FREE_DIRECTORY).provisionOrganization(
            provisioningRequestOf(TOKEN_HASH),
          ),
        );

        expect(failure).toBeInstanceOf(ProvisioningStoreError);
        expect(markersFoundOn(failure, BOUND_VALUES)).toEqual([]);
        expect(markersFoundOn(failure)).toEqual([]);
        expect((failure as Error).cause).toEqual({ name: "NeonDbError", code });
        expect(Object.keys(failure as object).sort()).toEqual([
          "name",
          "operation",
        ]);
        expect(JSON.stringify(failure)).not.toMatch(/Failing row|postgres:/);
      }
      for (const spy of logged) expect(spy).not.toHaveBeenCalled();
    },
  );

  it("a read of a link refused with the same echo rejects the same way", async () => {
    const logged = silenced();
    answerWith(hostileDriverRefusal("23514"));

    const failure = await rejectionOf(
      storeOver(FREE_DIRECTORY).readLink(TOKEN_HASH),
    );

    expect(markersFoundOn(failure, BOUND_VALUES)).toEqual([]);
    expect((failure as Error).cause).toEqual({
      name: "NeonDbError",
      code: "23514",
    });
    for (const spy of logged) expect(spy).not.toHaveBeenCalled();
  });

  it.each(BATCH_BEHAVIOURS)(
    "a batch that ends as %s writes nothing to a log, and leaves nothing of the visitor in the answer",
    async (behaviour) => {
      const logged = silenced();
      const written = vi
        .spyOn(process.stderr, "write")
        .mockImplementation(() => true);
      newWorld("live");
      world.behaviours = [behaviour];

      const outcome = await storeOver(world.directory()).provisionOrganization(
        provisioningRequestOf(TOKEN_HASH),
      );

      expect(
        markersFoundOn(outcome, [ADDRESS, PASSWORD_HASH, TOKEN_HASH]),
      ).toEqual([]);
      for (const spy of logged) expect(spy).not.toHaveBeenCalled();
      expect(written).not.toHaveBeenCalled();
    },
  );

  it("a directory that fails with anything at all rejects with an error of a fixed message, a clamped type and a code of a safe shape", async () => {
    const ERROR_NAME = /^[A-Za-z][A-Za-z0-9]{0,63}$/;
    const ERROR_CODE = /^(?:[0-9A-Z]{5}|[A-Z][A-Z0-9_]{1,63})$/;
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          fc.string(),
          fc.constant(undefined),
          fc.constant(null),
          fc.integer(),
          fc.object(),
          fc.record({
            name: fc.string(),
            code: fc.string(),
            message: fc.string(),
            detail: fc.string(),
          }),
        ),
        async (thrown) => {
          resetScriptedFetch();
          installScriptedFetch();
          newWorld("live");
          world.behaviours = ["unreachable"];
          const failing = {
            holdsSlugOrHost: () => {
              // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a reader may fail with anything.
              return Promise.reject(thrown);
            },
          };

          const failure = (await rejectionOf(
            storeOver(failing).provisionOrganization(
              provisioningRequestOf(TOKEN_HASH),
            ),
          )) as ProvisioningStoreError;

          expect(failure).toBeInstanceOf(ProvisioningStoreError);
          expect(failure.message).toBe(
            "The provisioning store could not settle a link.",
          );
          const cause = failure.cause as
            | { name: string; code?: string }
            | undefined;
          if (cause === undefined) {
            expect(thrown).toBeUndefined();
            return;
          }
          expect(
            Object.keys(cause).every((key) => key === "name" || key === "code"),
          ).toBe(true);
          expect(cause.name).toMatch(ERROR_NAME);
          if (cause.code !== undefined) expect(cause.code).toMatch(ERROR_CODE);
        },
      ),
      { numRuns: 80 },
    );
  });

  it("a directory that throws before it returns a promise rejects the call the same way", async () => {
    newWorld("live");
    world.behaviours = ["unreachable"];

    const failure = await rejectionOf(
      storeOver({
        holdsSlugOrHost: () => {
          throw new Error(`sync ${ADDRESS}`);
        },
      }).provisionOrganization(provisioningRequestOf(TOKEN_HASH)),
    );

    expect(failure).toBeInstanceOf(ProvisioningStoreError);
    expect(markersFoundOn(failure, BOUND_VALUES)).toEqual([]);
  });

  it.each([
    `${TOKEN_HASH} not a url ${ADDRESS}`,
    `postgres://user:${PASSWORD_HASH}@host`,
    "",
    "   ",
  ])(
    "a store opened on the refused connection string %j rejects without naming any of it",
    async (value) => {
      const store = new NeonProvisioningStore({
        tenantApex: TENANT_APEX,
        platformSignUpHost: PLATFORM_SIGN_UP_HOST,
        directory: FREE_DIRECTORY,
        connectionUrl: value,
      });

      const rejected = await rejectionOf(store.readLink(TOKEN_HASH));

      expect(rejected).toBeInstanceOf(ProvisioningStoreError);
      expect(markersFoundOn(rejected, [value.trim()].filter(Boolean))).toEqual(
        [],
      );
      expect(requestLog).toEqual([]);
    },
  );
});

describe("what an operator can learn from a refusal to settle", () => {
  // Advisory. `OrganizationDirectoryError` gives a missing variable its own name "so that a log line that keeps only a
  // name still tells an owner's mistake from an outage" (organization-directory.ts). The provisioning store's error
  // keeps the type name and code of whatever it caught, so a deployment without PROVISIONING_DATABASE_URL, one with a
  // malformed one and an ordinary refused read can look alike. Now met: the opener's missing
  // variable is its own error, and the store's cause carries its name.
  it("advisory: a deployment without PROVISIONING_DATABASE_URL is told apart, by the error's own cause, from a store that cannot read", async () => {
    vi.stubEnv("PROVISIONING_DATABASE_URL", "");
    const store = new NeonProvisioningStore({
      tenantApex: TENANT_APEX,
      platformSignUpHost: PLATFORM_SIGN_UP_HOST,
      directory: { holdsSlugOrHost: () => Promise.resolve(false) },
    });
    const unconfigured = await rejectionOf(store.readLink(TOKEN_HASH));
    answerWith(refusalReply({ code: "42501" }));
    const unreadable = await rejectionOf(
      storeOver(FREE_DIRECTORY).readLink(TOKEN_HASH),
    );

    expect((unconfigured as Error).cause).not.toEqual({ name: "Error" });
    expect((unreadable as Error).cause).toEqual({
      name: "NeonDbError",
      code: "42501",
    });
  });

  it("a blank variable is reported as not set, and not as a malformed connection string", () => {
    vi.stubEnv("PROVISIONING_DATABASE_URL", "");

    expect(() => openProvisioningDatabase()).toThrow(
      /PROVISIONING_DATABASE_URL environment variable is not set/,
    );
  });

  it.each([
    ["", ProvisioningDatabaseUrlMissingError],
    ["   ", InvalidConnectionUrlError],
    ["\n", InvalidConnectionUrlError],
  ] as const)(
    "a variable that is %j is refused where it is read, naming the variable, by its own error and never as a mismatch with DATABASE_URL",
    (value, refusal) => {
      vi.stubEnv("PROVISIONING_DATABASE_URL", value);
      vi.stubEnv("DATABASE_URL", WELL_FORMED_UNREACHABLE_VALUE);

      expect(() => openProvisioningDatabase()).toThrow(refusal);
      expect(() => openProvisioningDatabase()).toThrow(
        /PROVISIONING_DATABASE_URL/,
      );
      expect(() => openProvisioningDatabase()).not.toThrow(
        ProvisioningDatabaseMismatchError,
      );
    },
  );

  it("an injected empty string is refused, and is not mistaken for 'absent' and read from the environment", () => {
    // Both variables name one database, so a fall-through to the environment would open without a word.
    vi.stubEnv("PROVISIONING_DATABASE_URL", WELL_FORMED_UNREACHABLE_VALUE);
    vi.stubEnv("DATABASE_URL", WELL_FORMED_UNREACHABLE_VALUE);

    expect(() => openProvisioningDatabase()).not.toThrow();
    expect(() => openProvisioningDatabase("")).toThrow(
      InvalidConnectionUrlError,
    );
  });

  it("a store whose connection is refused a read for lack of a grant says so as a failure, never as a state", async () => {
    answerWith(refusalReply({ code: "42501" }));

    const failure = await rejectionOf(
      storeOver(FREE_DIRECTORY).readLink(TOKEN_HASH),
    );

    expect((failure as ProvisioningStoreError).operation).toBe("read a link");
    expect((failure as Error).cause).toEqual({
      name: "NeonDbError",
      code: "42501",
    });
  });

  // Advisory: the SQLSTATE of a refused directory read is on the directory error's own cause, and the store keeps only
  // the directory error's type name, so a missing grant on the application's connection reads as "an
  // OrganizationDirectoryError" in the log. Now met: the store's cause keeps the
  // code.
  it("advisory: the live directory's refusal of its own grant reaches the caller with the SQLSTATE it was refused with", async () => {
    const store = storeOver(
      new NeonLiveNameDirectory(WELL_FORMED_UNREACHABLE_VALUE),
    );
    answerWith(rowsReply(slugReplyOf("live")), refusalReply({ code: "42501" }));

    const failure = await rejectionOf(store.readLink(TOKEN_HASH));

    expect(failure).toBeInstanceOf(ProvisioningStoreError);
    expect((failure as Error).cause).toMatchObject({ code: "42501" });
  });
});

describe("the census of PROVISIONING_DATABASE_URL, past the places it looks", () => {
  const VARIABLE = "PROVISIONING_DATABASE_URL";
  const OPENER = "open-provisioning-database";

  it.each([
    [
      "a JSX file that reads it inside an element",
      `export function Page() { return <p>{process.env.${VARIABLE}}</p>; }`,
    ],
    [
      "a JSX file that reads it after an element, with a generic call before",
      `const a = useMemo<string>(() => "x", []);\nexport function Page() { return <p>x</p>; }\nconst url = process.env["${VARIABLE}"];`,
    ],
    [
      "a JSX file that reads it by destructuring",
      `export const Page = () => { const { ${VARIABLE}: url } = process.env; return <p>{url}</p>; };`,
    ],
    [
      "an optional chain on the environment of an import",
      `import { env } from "node:process";\nconst url = env?.${VARIABLE}!;`,
    ],
    [
      "a default in a destructuring",
      `const { ${VARIABLE} = "" } = process.env;`,
    ],
    [
      "a bracket with a computed string key",
      `const { ["${VARIABLE}"]: url } = process.env;`,
    ],
  ])("finds a read in %s", (_name, source) => {
    expect(variableSitesIn(source, VARIABLE).length).toBeGreaterThan(0);
  });

  it.each([
    [
      "a JSX file that imports it after an element",
      `export function Page() { return <p>x</p>; }\nimport { openProvisioningDatabase } from "./${OPENER}.js";`,
    ],
    [
      "a JSX file with a dynamic import inside an element's handler",
      `export function Page() { return <button onClick={async () => { await import("./${OPENER}.js"); }}>x</button>; }`,
    ],
    [
      "an import with attributes",
      `import * as opener from "./${OPENER}.js" with { type: "ts" };`,
    ],
    [
      "a template literal with no substitution as the specifier",
      `const opener = await import(\`./${OPENER}.js\`);`,
    ],
  ])("finds the opener imported in %s", (_name, source) => {
    expect(importsOfModule(source, OPENER)).toBe(true);
  });

  /**
   * The scanner reads every file as `.ts`. In TypeScript's own parse of a `.tsx` file as `.ts`, a JSX text that holds an
   * apostrophe, a backtick or a `//` begins a string, a template or a comment, and the code after it on the line (or,
   * for a backtick, up to the next backtick) is not read. Found by running the real scanner over a directory with a
   * `.tsx` file in it, which is how the census reaches a file.
   */
  const HOSTILE_JSX_TEXT: readonly (readonly [string, string])[] = [
    ["an apostrophe in the text of an element", "It's"],
    ["a backtick in the text of an element", "use ` here"],
    ["a double slash in the text of an element", "see //docs"],
  ];

  function inATsxDirectory<Result>(
    source: string,
    scan: (directory: string) => Result,
  ): Result {
    const directory = mkdtempSync(join(tmpdir(), "qa-census-"));
    try {
      writeFileSync(join(directory, "page.tsx"), source);
      return scan(directory);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }

  it.each(HOSTILE_JSX_TEXT)(
    "finds a read of the variable in a .tsx file after %s, on the same line and on a later one",
    (_name, text) => {
      const sameLine = `export function Page() { return <p>${text} {process.env.${VARIABLE}}</p>; }\n`;
      const laterLine = `export function Page() {\n  return <p>${text}</p>;\n}\nconst url = process.env.${VARIABLE};\nconst other = \`x\`;\n`;

      const found = [sameLine, laterLine].map((source) =>
        inATsxDirectory(source, (directory) =>
          variableSitesUnder(directory, VARIABLE),
        ),
      );

      expect(found.map((sites) => sites.length)).toEqual([1, 1]);
    },
  );

  it.each(HOSTILE_JSX_TEXT)(
    "finds an import of the provisioning opener in a .tsx file after %s",
    (_name, text) => {
      const source = `export function Page() {\n  return <p>${text}</p>;\n}\nimport { openProvisioningDatabase } from "./${OPENER}.js";\nconst other = \`x\`;\n`;

      const importers = inATsxDirectory(source, (directory) =>
        importersOfModuleUnder(directory, OPENER),
      );

      expect(importers).toEqual(["page.tsx"]);
    },
  );

  /**
   * The census scans the `src` of every package and of the web app. A file that is bundled or run with the deployment's
   * environment and sits outside every `src` (a Next configuration, a script, a root script) is outside it, so this
   * looks wherever such a file lives and expects the one reader to be the only one.
   */
  it("finds the variable nowhere outside `src` in the web app's own files, its scripts, the repository's scripts and the workflows", () => {
    const outsideSrc = [
      ...topLevelScripts(join(REPOSITORY_ROOT, "apps/web")),
      ...scriptsUnder(join(REPOSITORY_ROOT, "apps/web/scripts")),
      ...scriptsUnder(join(REPOSITORY_ROOT, "scripts")),
      ...scriptsUnder(join(REPOSITORY_ROOT, "catalog-seed")),
      ...readdirSync(join(REPOSITORY_ROOT, "packages"))
        .filter((name) =>
          existsSync(join(REPOSITORY_ROOT, "packages", name, "scripts")),
        )
        .flatMap((name) =>
          scriptsUnder(join(REPOSITORY_ROOT, "packages", name, "scripts")),
        ),
    ];

    const sites = outsideSrc.flatMap((path) =>
      variableSitesIn(readFileSync(path, "utf8"), VARIABLE).map(() => path),
    );
    const mentionedInWorkflows = readdirSync(join(REPOSITORY_ROOT, ".github"), {
      recursive: true,
    })
      .map(String)
      .filter((path) => /\.ya?ml$/.test(path))
      .filter((path) =>
        readFileSync(join(REPOSITORY_ROOT, ".github", path), "utf8").includes(
          VARIABLE,
        ),
      );

    expect(outsideSrc.length).toBeGreaterThan(0);
    expect(sites).toEqual([]);
    expect(mentionedInWorkflows).toEqual([]);
  });

  it("sees the one reader and the one importer in the sources it scans", () => {
    const readers = variableSitesUnder(
      join(REPOSITORY_ROOT, "packages/persistence/src"),
      VARIABLE,
    );
    const importers = importersOfModuleUnder(
      join(REPOSITORY_ROOT, "packages/persistence/src"),
      OPENER,
    );

    expect(readers).toEqual([`${OPENER}.ts: the text "${VARIABLE}"`]);
    expect(importers).toEqual(["neon-provisioning-store.ts"]);
  });
});

function topLevelScripts(directory: string): string[] {
  return readdirSync(directory)
    .map((name) => join(directory, name))
    .filter(
      (path) =>
        statSync(path).isFile() && /\.(?:[cm]?[jt]s|[jt]sx)$/.test(path),
    );
}

function scriptsUnder(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return (readdirSync(directory, { recursive: true }) as string[])
    .filter((path) => /\.(?:[cm]?[jt]s|[jt]sx)$/.test(path))
    .map((path) => join(directory, path));
}
