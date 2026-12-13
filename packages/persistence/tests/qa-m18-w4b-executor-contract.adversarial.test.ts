import { describe, expect, it, vi } from "vitest";

import { NeonAccountKitchenStore } from "../src/neon-account-kitchen-store.js";
import { NeonAccountStore } from "../src/neon-account-store.js";
import { NeonSessionStore } from "../src/neon-session-store.js";
import { NeonSentMarkStore } from "../src/neon-account-kitchen-store.js";
import { ScopedExecutor } from "../src/scoped-executor.js";
import type {
  NeonStatement,
  ScopedDriver,
  TransactionMode,
} from "../src/scoped-executor.js";
import { FAKE_ORGANIZATION_A } from "./support/fake-organizations.js";
import { recordedStatement } from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

/**
 * M18 W4b adversarial pass over what each converted method asks of the driver: the isolation level (the five
 * transactions whose later statement needs a fresh snapshot send `ReadCommitted`, every other method sends none) and
 * the abort signal (only `findLiveWithoutRetry` passes one). The statement tests pin some of these one method at a
 * time; this table names all of the methods of the plan's section 5, so a method added or changed without a row is
 * a count that no longer matches.
 */
const ORGANIZATION = FAKE_ORGANIZATION_A;
const ACCOUNT_ID = "A".repeat(21);
const DESIGN_ID = "d".repeat(21);
const HASH = "a".repeat(64);
const OTHER_HASH = "b".repeat(64);
const PASSWORD_HASH = `$argon2id$v=19$m=19456,t=2,p=1$${"A".repeat(22)}$${"B".repeat(43)}`;
const NEW_PASSWORD_HASH = `$argon2id$v=19$m=19456,t=2,p=1$${"C".repeat(22)}$${"D".repeat(43)}`;
const EMAIL = "probe@example.invalid";
const EXPIRES_AT = new Date("2030-01-01T00:00:00.000Z");
const LIFETIMES = { client: 30, operator: 20, administrator: 10 };
const READ_COMMITTED: TransactionMode = { isolationLevel: "ReadCommitted" };
const EMPTY_REPLY = new SyntaxError("Unexpected end of JSON input");

interface Sending {
  readonly transactions: (TransactionMode | undefined)[];
  readonly executor: ScopedExecutor<NeonStatement>;
}

/** An executor over a driver that records each send's mode, fails the first send when asked, and answers no rows. */
function recordingExecutor({ failFirst }: { failFirst: boolean }): Sending {
  const modes: (TransactionMode | undefined)[] = [];
  const driver: ScopedDriver<RecordedStatement> = {
    sql: recordedStatement,
    transaction(statements, mode) {
      modes.push(mode);
      if (failFirst && modes.length === 1) return Promise.reject(EMPTY_REPLY);
      return Promise.resolve(statements.map(() => []));
    },
  };
  const recorded = new ScopedExecutor(ORGANIZATION, driver);
  return {
    transactions: modes,
    executor: recorded as unknown as ScopedExecutor<NeonStatement>,
  };
}

interface Call {
  readonly name: string;
  readonly mode: "none" | "read-committed";
  readonly run: (executor: ScopedExecutor<NeonStatement>) => Promise<unknown>;
}

const accounts = (executor: ScopedExecutor<NeonStatement>) =>
  new NeonAccountStore(executor);
const sessions = (executor: ScopedExecutor<NeonStatement>) =>
  new NeonSessionStore(executor);
const kitchens = (executor: ScopedExecutor<NeonStatement>) =>
  new NeonAccountKitchenStore(executor);

const NEW_ACCOUNT = {
  email: "Probe@Example.invalid",
  emailNormalForm: EMAIL,
  phone: undefined,
  locale: "ro",
  privacyNoticeVersion: "2026-10-draft",
  passwordHash: PASSWORD_HASH,
};
const PASSWORD_CHANGE = {
  accountId: ACCOUNT_ID,
  expectedPasswordHash: PASSWORD_HASH,
  passwordHash: NEW_PASSWORD_HASH,
};
const LOOKUP = { tokenHash: HASH, idleLifetimeSeconds: LIFETIMES };

const CALLS: readonly Call[] = [
  {
    name: "account.findByNormalForm",
    mode: "none",
    run: (e) => accounts(e).findByNormalForm(EMAIL),
  },
  {
    name: "account.findById",
    mode: "none",
    run: (e) => accounts(e).findById(ACCOUNT_ID),
  },
  {
    name: "account.findProfile",
    mode: "none",
    run: (e) => accounts(e).findProfile(ACCOUNT_ID),
  },
  {
    name: "account.updateProfile",
    mode: "none",
    run: (e) =>
      accounts(e).updateProfile({
        accountId: ACCOUNT_ID,
        changes: { name: "Ana" },
      }),
  },
  {
    name: "account.fillProfileBlanks",
    mode: "none",
    run: (e) =>
      accounts(e).fillProfileBlanks({
        accountId: ACCOUNT_ID,
        fill: {
          name: "Ana",
          address: "Chisinau",
          phone: { entered: "069 000 111", normalForm: "+37369000111" },
        },
      }),
  },
  {
    name: "account.findByLiveToken",
    mode: "none",
    run: (e) =>
      accounts(e).findByLiveToken({
        tokenHash: HASH,
        purpose: "reset-password",
      }),
  },
  {
    name: "account.createUnverified",
    mode: "none",
    run: (e) => accounts(e).createUnverified(NEW_ACCOUNT),
  },
  {
    name: "account.replaceUnverifiedRegistration",
    mode: "none",
    run: (e) =>
      accounts(e).replaceUnverifiedRegistration({
        emailNormalForm: EMAIL,
        phone: undefined,
        locale: "ro",
        privacyNoticeVersion: "2026-10-draft",
        passwordHash: PASSWORD_HASH,
      }),
  },
  {
    name: "account.issueToken",
    mode: "none",
    run: (e) =>
      accounts(e).issueToken({
        accountId: ACCOUNT_ID,
        purpose: "reset-password",
        tokenHash: HASH,
        expiresAt: EXPIRES_AT,
      }),
  },
  {
    name: "account.issueEmailChangeToken",
    mode: "none",
    run: (e) =>
      accounts(e).issueEmailChangeToken({
        accountId: ACCOUNT_ID,
        verifiedPasswordHash: PASSWORD_HASH,
        tokenHash: HASH,
        newEmail: "new@example.invalid",
        newEmailNormalForm: "new@example.invalid",
        expiresAt: EXPIRES_AT,
      }),
  },
  {
    name: "account.retireEmailChangeTokens",
    mode: "none",
    run: (e) => accounts(e).retireEmailChangeTokens(ACCOUNT_ID),
  },
  {
    name: "account.confirmEmail",
    mode: "none",
    run: (e) =>
      accounts(e).confirmEmail({
        tokenHash: HASH,
        accountId: ACCOUNT_ID,
        verifiedPasswordHash: PASSWORD_HASH,
      }),
  },
  {
    name: "account.completeReset",
    mode: "read-committed",
    run: (e) =>
      accounts(e).completeReset({
        tokenHash: HASH,
        passwordHash: NEW_PASSWORD_HASH,
      }),
  },
  {
    name: "account.replacePasswordHash",
    mode: "none",
    run: (e) => accounts(e).replacePasswordHash(PASSWORD_CHANGE),
  },
  {
    name: "account.changePassword",
    mode: "read-committed",
    run: (e) => accounts(e).changePassword(PASSWORD_CHANGE),
  },
  {
    name: "account.confirmEmailChange",
    mode: "read-committed",
    run: (e) =>
      accounts(e).confirmEmailChange({
        tokenHash: HASH,
        revertTokenHash: OTHER_HASH,
        revertExpiresAt: EXPIRES_AT,
      }),
  },
  {
    name: "account.revertEmailChange",
    mode: "read-committed",
    run: (e) =>
      accounts(e).revertEmailChange({
        tokenHash: HASH,
        passwordHash: PASSWORD_HASH,
      }),
  },
  {
    name: "account.findRevertAddress",
    mode: "none",
    run: (e) => accounts(e).findRevertAddress(HASH),
  },
  {
    name: "account.isAddressReserved",
    mode: "none",
    run: (e) =>
      accounts(e).isAddressReserved({
        emailNormalForm: EMAIL,
        exceptAccountId: ACCOUNT_ID,
      }),
  },
  {
    name: "session.create",
    mode: "none",
    run: (e) =>
      sessions(e).create({
        tokenHash: HASH,
        accountId: ACCOUNT_ID,
        expectedPasswordHash: PASSWORD_HASH,
        absoluteExpiresAt: EXPIRES_AT,
      }),
  },
  {
    name: "session.findLive",
    mode: "none",
    run: (e) => sessions(e).findLive(LOOKUP),
  },
  {
    name: "session.touch",
    mode: "none",
    run: (e) => sessions(e).touch(LOOKUP),
  },
  {
    name: "session.revoke",
    mode: "none",
    run: (e) => sessions(e).revoke(HASH),
  },
  {
    name: "session.revokeAllForAccount",
    mode: "none",
    run: (e) => sessions(e).revokeAllForAccount(ACCOUNT_ID),
  },
  {
    name: "kitchen.listPage (first)",
    mode: "none",
    run: (e) => kitchens(e).listPage({ accountId: ACCOUNT_ID, limit: 12 }),
  },
  {
    name: "kitchen.listPage (after)",
    mode: "none",
    run: (e) =>
      kitchens(e).listPage({
        accountId: ACCOUNT_ID,
        limit: 12,
        after: { updatedAt: "2026-10-19T09:30:00.123456Z", id: ACCOUNT_ID },
      }),
  },
  {
    name: "kitchen.countListed",
    mode: "none",
    run: (e) => kitchens(e).countListed(ACCOUNT_ID),
  },
  {
    name: "kitchen.measureExport",
    mode: "none",
    run: (e) => kitchens(e).measureExport(ACCOUNT_ID),
  },
  {
    name: "kitchen.exportAll",
    mode: "none",
    run: (e) => kitchens(e).exportAll(ACCOUNT_ID),
  },
  {
    name: "kitchen.exportNotes",
    mode: "none",
    run: (e) => kitchens(e).exportNotes(ACCOUNT_ID, [DESIGN_ID]),
  },
  {
    name: "kitchen.rename",
    mode: "none",
    run: (e) =>
      kitchens(e).rename({
        accountId: ACCOUNT_ID,
        designId: DESIGN_ID,
        name: "Nou",
      }),
  },
  {
    name: "kitchen.duplicate",
    mode: "none",
    run: (e) =>
      kitchens(e).duplicate({
        accountId: ACCOUNT_ID,
        designId: DESIGN_ID,
        name: "Copie",
      }),
  },
  {
    name: "kitchen.hide",
    mode: "read-committed",
    run: (e) =>
      kitchens(e).hide({ accountId: ACCOUNT_ID, designId: DESIGN_ID }),
  },
  {
    name: "kitchen.markDeleted",
    mode: "read-committed",
    run: (e) =>
      kitchens(e).markDeleted({ accountId: ACCOUNT_ID, designId: DESIGN_ID }),
  },
  {
    name: "sentMark.markSent",
    mode: "none",
    run: (e) => new NeonSentMarkStore(e).markSent(DESIGN_ID),
  },
];

function expectedMode(call: Call): TransactionMode | undefined {
  return call.mode === "read-committed" ? READ_COMMITTED : undefined;
}

describe("the isolation level each converted method sends", () => {
  it("covers the 35 calls of the plan's section 5 (listPage counted twice), so a new method is a row to add", () => {
    expect(CALLS).toHaveLength(35);
    expect(CALLS.filter(({ mode }) => mode === "read-committed")).toHaveLength(
      6,
    );
  });

  it.each(CALLS.map((call) => [call.name, call] as const))(
    "%s sends %s and the same on the send that repeats it",
    async (_name, call) => {
      vi.useFakeTimers();
      try {
        const { executor, transactions } = recordingExecutor({
          failFirst: true,
        });

        const running = call.run(executor).catch(() => undefined);
        await vi.advanceTimersByTimeAsync(600);
        await running;

        expect(transactions.length, "the failure was repeated").toBe(2);
        expect(transactions[0]).toEqual(expectedMode(call));
        expect(transactions[1]).toEqual(expectedMode(call));
      } finally {
        vi.useRealTimers();
      }
    },
  );
});

describe("the abort signal each converted method sends", () => {
  it("sends none from any call but findLiveWithoutRetry, whose one send names its own signal", async () => {
    for (const call of CALLS) {
      const { executor, transactions } = recordingExecutor({
        failFirst: false,
      });
      await call.run(executor).catch(() => undefined);
      for (const mode of transactions) {
        expect(mode?.fetchOptions, call.name).toBeUndefined();
      }
    }
    const { executor, transactions } = recordingExecutor({ failFirst: false });
    const { signal } = new AbortController();

    await sessions(executor)
      .findLiveWithoutRetry(LOOKUP, signal)
      .catch(() => undefined);

    expect(transactions).toHaveLength(1);
    expect(transactions[0]).toEqual({ fetchOptions: { signal } });
  });

  it("sends nothing for a signal that aborted before findLiveWithoutRetry, and rejects with its reason", async () => {
    const { executor, transactions } = recordingExecutor({ failFirst: false });
    const reason = new Error("deadline");
    const controller = new AbortController();
    controller.abort(reason);

    const outcome = sessions(executor).findLiveWithoutRetry(
      LOOKUP,
      controller.signal,
    );

    await expect(outcome).rejects.toBe(reason);
    expect(transactions).toHaveLength(0);
  });

  it("at the executor, hands the driver a signal that already aborted, whose fetch refuses it (an observation, not a send)", async () => {
    const { executor, transactions } = recordingExecutor({ failFirst: false });
    const controller = new AbortController();
    controller.abort(new Error("deadline"));

    await executor
      .queryOne((scope) => scope.sql`select 1`, {
        repeat: "never",
        signal: controller.signal,
      })
      .catch(() => undefined);

    // W4b-2 reads "a signal aborted before the call sends nothing" under its Executor heading. The executor builds and
    // hands the driver one transaction; what keeps it off the wire is the driver's fetch seeing an aborted signal
    // (`neon-session-store.find-live-without-retry.real-driver.test.ts` proves the store never reaches it).
    expect(transactions).toHaveLength(1);
    expect(transactions[0]?.fetchOptions?.signal.aborted).toBe(true);
  });
});
