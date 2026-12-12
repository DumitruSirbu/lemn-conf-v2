import { afterEach, describe, expect, it, vi } from "vitest";

import { AccountStoreError } from "../src/account-store.js";
import { NeonAccountStore } from "../src/neon-account-store.js";
import { ScopedExecutor } from "../src/scoped-executor.js";
import type { NeonStatement, ScopedDriver } from "../src/scoped-executor.js";
import { FAKE_ORGANIZATION_A } from "./support/fake-organizations.js";
import {
  newRecordingExecutor,
  recordedStatement,
} from "./support/recording-scoped-executor.js";
import type {
  RecordedStatement,
  RecordedTransaction,
} from "./support/recording-scoped-executor.js";
import { rejectionOf } from "./support/rejection-of.js";

/**
 * `NeonAccountStore`'s methods over an executor that sends nothing: what each sends (how many statements, at what
 * isolation), how each reads the reply, and what each refuses before sending. The statements' own text is read in
 * `account-statements.test.ts`; the e-mail change's is `account-email-change-statements.test.ts`.
 */
const ORGANIZATION = FAKE_ORGANIZATION_A;
const ACCOUNT_ID = "A".repeat(21);
const TOKEN_HASH = "c".repeat(64);
const PASSWORD_HASH = `$argon2id$v=19$m=19456,t=2,p=1$${"A".repeat(22)}$${"B".repeat(43)}`;
const NEW_PASSWORD_HASH = `$argon2id$v=19$m=19456,t=2,p=1$${"C".repeat(22)}$${"D".repeat(43)}`;
function isMintedAccountId(value: unknown): boolean {
  return typeof value === "string" && /^[A-Za-z0-9_-]{21}$/.test(value);
}
const EMPTY_REPLY = new SyntaxError("Unexpected end of JSON input");
const DONE = [{ is_done: true }];
const NOT_DONE = [{ is_done: false }];

/**
 * The store only hands the statements its builders make to the executor and reads rows back; it never calls a statement
 * itself. So an executor over a recording tag stands for the Neon one: the tag is the single thing that differs.
 */
function asNeonExecutor(
  executor: ScopedExecutor<RecordedStatement>,
): ScopedExecutor<NeonStatement> {
  return executor as unknown as ScopedExecutor<NeonStatement>;
}

/** A store whose statements are answered, in order, by `results`, one per statement after the context statement. */
function storeAnswering(...results: unknown[]): {
  store: NeonAccountStore;
  transactions: RecordedTransaction[];
} {
  const { executor, transactions } = newRecordingExecutor(ORGANIZATION, () => [
    [],
    ...results,
  ]);
  return {
    store: new NeonAccountStore(asNeonExecutor(executor)),
    transactions,
  };
}

function storeFailing(failure: unknown): NeonAccountStore {
  const { executor } = newRecordingExecutor(ORGANIZATION, () => {
    throw failure;
  });
  return new NeonAccountStore(asNeonExecutor(executor));
}

afterEach(() => {
  vi.useRealTimers();
});

describe("the statements run in one transaction under the executor's organization", () => {
  it("sends one statement after the context statement for a method that is one statement", async () => {
    const { store, transactions } = storeAnswering([]);

    await store.findByNormalForm("ana@example.md");

    expect(transactions).toHaveLength(1);
    const [transaction] = transactions;
    expect(transaction?.statements).toHaveLength(2);
    expect(transaction?.statements[0]?.values).toEqual([ORGANIZATION]);
    expect(transaction?.mode).toBeUndefined();
  });

  it("names READ COMMITTED for completeReset, with its two statements", async () => {
    const { store, transactions } = storeAnswering(DONE, []);

    await store.completeReset({
      tokenHash: TOKEN_HASH,
      passwordHash: NEW_PASSWORD_HASH,
    });

    expect(transactions[0]?.statements).toHaveLength(3);
    expect(transactions[0]?.mode).toEqual({ isolationLevel: "ReadCommitted" });
  });

  it("names READ COMMITTED for changePassword, with its three statements", async () => {
    const { store, transactions } = storeAnswering(DONE, [], []);

    await store.changePassword({
      accountId: ACCOUNT_ID,
      expectedPasswordHash: PASSWORD_HASH,
      passwordHash: NEW_PASSWORD_HASH,
    });

    expect(transactions[0]?.statements).toHaveLength(4);
    expect(transactions[0]?.mode).toEqual({ isolationLevel: "ReadCommitted" });
  });
});

describe("a repeat after a transient failure is built as a repeat, and only that send", () => {
  async function flagsSentOver(
    send: (store: NeonAccountStore) => Promise<unknown>,
    reply: unknown,
  ): Promise<unknown[]> {
    const flags: unknown[] = [];
    let sends = 0;
    const driver: ScopedDriver<RecordedStatement> = {
      sql: recordedStatement,
      transaction(statements) {
        sends += 1;
        if (sends === 1) return Promise.reject(EMPTY_REPLY);
        flags.push(...statements.flatMap((statement) => statement.values));
        return Promise.resolve([[], reply]);
      },
    };
    vi.useFakeTimers();
    const running = send(
      new NeonAccountStore(
        asNeonExecutor(new ScopedExecutor(ORGANIZATION, driver)),
      ),
    );
    await vi.advanceTimersByTimeAsync(500);
    await running;
    return flags;
  }

  it("binds true in confirmEmail's retry arm on the send that repeats a failed one", async () => {
    const flags = await flagsSentOver(
      (store) =>
        store.confirmEmail({
          tokenHash: TOKEN_HASH,
          accountId: ACCOUNT_ID,
          verifiedPasswordHash: PASSWORD_HASH,
        }),
      DONE,
    );

    expect(flags).toContain(true);
    expect(flags).not.toContain(false);
  });

  it("mints a created account's id once, so a repeat inserts the same id", async () => {
    const ids: unknown[] = [];
    let sends = 0;
    const driver: ScopedDriver<RecordedStatement> = {
      sql: recordedStatement,
      transaction(statements) {
        sends += 1;
        ids.push(statements[1]?.values.find(isMintedAccountId));
        return sends === 1
          ? Promise.reject(EMPTY_REPLY)
          : Promise.resolve([[], [{ account_id: ids[0], is_reserved: false }]]);
      },
    };
    vi.useFakeTimers();
    const running = new NeonAccountStore(
      asNeonExecutor(new ScopedExecutor(ORGANIZATION, driver)),
    ).createUnverified({
      email: "New@Example.md",
      emailNormalForm: "new@example.md",
      phone: undefined,
      locale: "ro",
      privacyNoticeVersion: "v1",
      passwordHash: PASSWORD_HASH,
    });
    await vi.advanceTimersByTimeAsync(500);

    const creation = await running;

    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
    expect(creation).toEqual({ kind: "created", accountId: ids[0] });
  });
});

describe("lookups", () => {
  const FOUND = {
    id: ACCOUNT_ID,
    email: "Ana@Example.md",
    password_hash: PASSWORD_HASH,
    role: "client",
    locale: "ro",
    is_email_verified: true,
  };

  it("answers none for no row and found for one", async () => {
    expect(
      await storeAnswering([]).store.findByNormalForm("ana@example.md"),
    ).toEqual({ kind: "none" });
    expect(await storeAnswering([FOUND]).store.findById(ACCOUNT_ID)).toEqual({
      kind: "found",
      account: {
        id: ACCOUNT_ID,
        email: "Ana@Example.md",
        passwordHash: PASSWORD_HASH,
        isEmailVerified: true,
        role: "client",
        locale: "ro",
      },
    });
  });

  it.each([
    ["two rows", [FOUND, FOUND]],
    ["a role outside the list", [{ ...FOUND, role: "owner" }]],
    [
      "a verification that is not a boolean",
      [{ ...FOUND, is_email_verified: 1 }],
    ],
  ])("is the store error for %s", async (_label, rows) => {
    const failure = await rejectionOf(
      storeAnswering(rows).store.findByNormalForm("ana@example.md"),
    );

    expect(failure).toBeInstanceOf(AccountStoreError);
    expect((failure as AccountStoreError).operation).toBe("look up an account");
  });

  it("reads a profile as its three columns, or none", async () => {
    expect(
      await storeAnswering([
        { name: "Ana", address: null, phone: null },
      ]).store.findProfile(ACCOUNT_ID),
    ).toEqual({
      kind: "found",
      profile: { name: "Ana", address: null, phone: null },
    });
    expect(await storeAnswering([]).store.findProfile(ACCOUNT_ID)).toEqual({
      kind: "none",
    });
  });

  it("sends nothing for an account id of the wrong shape", async () => {
    const { store, transactions } = storeAnswering([]);

    await expect(store.findById("short")).rejects.toThrow();
    await expect(store.findProfile("short")).rejects.toThrow();

    expect(transactions).toEqual([]);
  });
});

describe("profile writes", () => {
  it("answers saved when the update changed the row, and none when it matched none", async () => {
    const changes = { name: "Ana" };

    expect(
      await storeAnswering([{ id: ACCOUNT_ID }]).store.updateProfile({
        accountId: ACCOUNT_ID,
        changes,
      }),
    ).toEqual({ kind: "saved" });
    expect(
      await storeAnswering([]).store.updateProfile({
        accountId: ACCOUNT_ID,
        changes,
      }),
    ).toEqual({ kind: "none" });
  });

  const REQUEST_FILL = {
    name: "Request Name",
    address: "Request Locality",
    phone: { entered: "069 000 111", normalForm: "+37369000111" },
  };

  it("answers filled when the statement changed the row, and nothing to fill when it matched none", async () => {
    const fill = (rows: unknown[]) =>
      storeAnswering(rows).store.fillProfileBlanks({
        accountId: ACCOUNT_ID,
        fill: REQUEST_FILL,
      });

    expect(await fill([{ id: ACCOUNT_ID }])).toEqual({ kind: "filled" });
    expect(await fill([])).toEqual({ kind: "nothing-to-fill" });
  });

  it.each([
    ["an empty name", { ...REQUEST_FILL, name: "" }],
    ["an empty address", { ...REQUEST_FILL, address: "" }],
    [
      "a phone whose normal form is empty",
      { ...REQUEST_FILL, phone: { entered: "069 000 111", normalForm: "" } },
    ],
  ])("refuses %s before any statement is sent", async (_label, fill) => {
    const { store, transactions } = storeAnswering([]);

    const failure = await rejectionOf(
      store.fillProfileBlanks({ accountId: ACCOUNT_ID, fill }),
    );

    expect((failure as Error).message).toMatch(
      /^Refusing to fill a profile's blanks: /,
    );
    expect(transactions).toEqual([]);
  });
});

describe("createUnverified", () => {
  const create = (store: NeonAccountStore) =>
    store.createUnverified({
      email: "New@Example.md",
      emailNormalForm: "new@example.md",
      phone: undefined,
      locale: "ro",
      privacyNoticeVersion: "v1",
      passwordHash: PASSWORD_HASH,
    });

  it("is one statement after the context, not a batch: a registration's cost does not change", async () => {
    const { store, transactions } = storeAnswering([
      { account_id: ACCOUNT_ID, is_reserved: false },
    ]);

    await create(store);

    expect(transactions[0]?.statements).toHaveLength(2);
  });

  it("answers created for this call's own id, whatever the reserved flag says", async () => {
    const creation = await create(
      storeAnswering([{ account_id: ACCOUNT_ID, is_reserved: true }]).store,
    );

    expect(creation).toEqual({
      kind: "created",
      accountId: expect.stringMatching(/^[A-Za-z0-9_-]{21}$/) as string,
    });
  });

  it("answers address-taken when nothing was inserted and nothing reserves the address, and address-reserved when something does", async () => {
    expect(
      await create(
        storeAnswering([{ account_id: null, is_reserved: false }]).store,
      ),
    ).toEqual({ kind: "address-taken" });
    expect(
      await create(
        storeAnswering([{ account_id: null, is_reserved: true }]).store,
      ),
    ).toEqual({ kind: "address-reserved" });
  });

  it.each([
    ["no row", []],
    ["two rows", [{ account_id: null, is_reserved: false }, {}]],
    ["an id that is not text", [{ account_id: 7, is_reserved: false }]],
    [
      "a reserved flag that is not a boolean",
      [{ account_id: null, is_reserved: "yes" }],
    ],
  ])("is the store error for %s", async (_label, rows) => {
    const failure = await rejectionOf(create(storeAnswering(rows).store));

    expect(failure).toBeInstanceOf(AccountStoreError);
    expect((failure as AccountStoreError).operation).toBe("create an account");
  });
});

describe("registration replacement and token issue", () => {
  it("answers replaced with the row's id, and not-replaceable for none", async () => {
    const replacement = {
      emailNormalForm: "new@example.md",
      phone: undefined,
      locale: "ro",
      privacyNoticeVersion: "v1",
      passwordHash: PASSWORD_HASH,
    };

    expect(
      await storeAnswering([
        { id: ACCOUNT_ID },
      ]).store.replaceUnverifiedRegistration(replacement),
    ).toEqual({ kind: "replaced", accountId: ACCOUNT_ID });
    expect(
      await storeAnswering([]).store.replaceUnverifiedRegistration(replacement),
    ).toEqual({ kind: "not-replaceable" });
  });

  it("answers issued when the insert or an earlier attempt's row came back, and refused when neither did", async () => {
    const token = {
      accountId: ACCOUNT_ID,
      purpose: "reset-password",
      tokenHash: TOKEN_HASH,
      expiresAt: new Date("2030-01-01T00:00:00.000Z"),
    } as const;

    expect(
      await storeAnswering([{ token_hash: TOKEN_HASH }]).store.issueToken(
        token,
      ),
    ).toEqual({ kind: "issued" });
    expect(await storeAnswering([]).store.issueToken(token)).toEqual({
      kind: "refused",
    });
  });
});

describe("the one boolean a token statement answers", () => {
  const confirmation = {
    tokenHash: TOKEN_HASH,
    accountId: ACCOUNT_ID,
    verifiedPasswordHash: PASSWORD_HASH,
  };
  const reset = { tokenHash: TOKEN_HASH, passwordHash: NEW_PASSWORD_HASH };
  const change = {
    accountId: ACCOUNT_ID,
    expectedPasswordHash: PASSWORD_HASH,
    passwordHash: NEW_PASSWORD_HASH,
  };
  const rehash = {
    accountId: ACCOUNT_ID,
    expectedPasswordHash: PASSWORD_HASH,
    passwordHash: NEW_PASSWORD_HASH,
  };

  it.each([
    [
      "confirmEmail",
      DONE,
      { kind: "confirmed" },
      NOT_DONE,
      { kind: "invalid" },
    ],
    [
      "completeReset",
      DONE,
      { kind: "password-changed" },
      NOT_DONE,
      { kind: "invalid" },
    ],
    ["changePassword", DONE, { kind: "changed" }, NOT_DONE, { kind: "stale" }],
    [
      "replacePasswordHash",
      DONE,
      { kind: "replaced" },
      NOT_DONE,
      { kind: "stale" },
    ],
  ] as const)(
    "%s answers its done outcome for true and its refusal for false",
    async (method, done, doneOutcome, notDone, refusal) => {
      const run = (rows: readonly unknown[]) => {
        const results =
          method === "completeReset"
            ? [rows, []]
            : method === "changePassword"
              ? [rows, [], []]
              : [rows];
        const { store } = storeAnswering(...results);
        switch (method) {
          case "confirmEmail":
            return store.confirmEmail(confirmation);
          case "completeReset":
            return store.completeReset(reset);
          case "changePassword":
            return store.changePassword(change);
          case "replacePasswordHash":
            return store.replacePasswordHash(rehash);
        }
      };

      expect(await run(done)).toEqual(doneOutcome);
      expect(await run(notDone)).toEqual(refusal);
    },
  );

  it.each([
    ["no row", []],
    ["two rows", [{ is_done: true }, { is_done: true }]],
    ["a flag that is text", [{ is_done: "t" }]],
  ])("changePassword is the store error for %s", async (_label, rows) => {
    const failure = await rejectionOf(
      storeAnswering(rows, [], []).store.changePassword(change),
    );

    expect(failure).toBeInstanceOf(AccountStoreError);
    expect((failure as AccountStoreError).operation).toBe("change a password");
  });

  it("changePassword sends nothing for a hash that is not argon2id", async () => {
    const { store, transactions } = storeAnswering(DONE, [], []);

    await expect(
      store.changePassword({ ...change, passwordHash: "plain" }),
    ).rejects.toThrow();

    expect(transactions).toEqual([]);
  });
});

describe("a failure leaves as the store error holding a built cause", () => {
  const SECRET = "postgres://user:hunter2@host/db";

  it("keeps the reduced cause of a driver failure and none of its text", async () => {
    const driverFailure = Object.assign(new Error(SECRET), { code: "23514" });

    const failure = await rejectionOf(
      storeFailing(driverFailure).findByNormalForm("ana@example.md"),
    );

    expect(failure).toBeInstanceOf(AccountStoreError);
    expect(
      JSON.stringify([(failure as Error).message, (failure as Error).cause]),
    ).not.toContain("hunter2");
  });

  it("answers an unexpected reply as the store error with no cause", async () => {
    const failure = await rejectionOf(
      storeAnswering("not rows").store.findByNormalForm("ana@example.md"),
    );

    expect(failure).toBeInstanceOf(AccountStoreError);
    expect((failure as Error).cause).toBeUndefined();
  });
});
