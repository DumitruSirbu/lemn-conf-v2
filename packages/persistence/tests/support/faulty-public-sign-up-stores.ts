import { openApplicationDatabase } from "../../src/open-application-database.js";
import {
  holdNameStatements,
  isNameHeldStatement,
  pruneExpiredSignUpsStatement,
} from "../../src/provisioning-sign-up-store-statements.js";
import { sendRepeatedUnder } from "../../src/repeat-policy.js";
import { SignUpStoreError } from "../../src/provisioning-sign-up-store.js";
import type {
  HoldNameOutcome,
  NewSignUp,
  PublicSignUpStore,
} from "../../src/provisioning-sign-up-store.js";

/**
 * Stores with one planted defect each, to show the offline checks of `NeonPublicSignUpStore` fail on a store that sends
 * the wrong thing. They are test support: the production store has no seam for them. Each is handed the connection value
 * the honest store was, and sends through the same mocked driver; none is ever pointed at a database.
 */

/** The statements of a hold, built by the real builder, on the connection a store was handed. */
function holdStatementsOn(connectionUrl: string, signUp: NewSignUp) {
  const sql = openApplicationDatabase(connectionUrl);
  const statements = holdNameStatements(
    (strings, ...values) => sql(strings, ...values),
    signUp,
  );
  return { sql, statements };
}

/** Everything but `holdName` is the honest store's. */
abstract class HonestExceptForTheHold implements PublicSignUpStore {
  constructor(protected readonly honest: PublicSignUpStore) {}

  abstract holdName(signUp: NewSignUp): Promise<HoldNameOutcome>;

  isNameHeld(slug: string): Promise<boolean> {
    return this.honest.isNameHeld(slug);
  }

  pruneExpired(): Promise<number> {
    return this.honest.pruneExpired();
  }
}

/** A failed hold is sent a second time. */
export class RetriesTheHold extends HonestExceptForTheHold {
  async holdName(signUp: NewSignUp): Promise<HoldNameOutcome> {
    try {
      return await this.honest.holdName(signUp);
    } catch {
      return this.honest.holdName(signUp);
    }
  }
}

/** A hold whose send failed is answered `already-held`, as if the name were another visitor's. */
export class AnswersTakenToAFailedHold extends HonestExceptForTheHold {
  async holdName(signUp: NewSignUp): Promise<HoldNameOutcome> {
    try {
      return await this.honest.holdName(signUp);
    } catch {
      return "already-held";
    }
  }
}

/** The two statements of a hold are sent one after the other, each on its own, and not as one transaction. */
export class SendsTwoLoneStatements extends HonestExceptForTheHold {
  constructor(
    honest: PublicSignUpStore,
    private readonly connectionUrl: string,
  ) {
    super(honest);
  }

  async holdName(signUp: NewSignUp): Promise<HoldNameOutcome> {
    const { statements } = holdStatementsOn(this.connectionUrl, signUp);
    for (const statement of statements) {
      await Promise.resolve(statement).catch(() => undefined);
    }
    return "held";
  }
}

/** The insert is sent before the delete of the expired row. */
export class SendsTheInsertFirst extends HonestExceptForTheHold {
  constructor(
    honest: PublicSignUpStore,
    private readonly connectionUrl: string,
  ) {
    super(honest);
  }

  async holdName(signUp: NewSignUp): Promise<HoldNameOutcome> {
    const { sql, statements } = holdStatementsOn(this.connectionUrl, signUp);
    await sql.transaction([...statements].reverse()).catch(() => undefined);
    return "held";
  }
}

/** The failure of a hold is kept whole as the error's cause: the driver's message, with the row it echoes. */
export class KeepsTheDriversError extends HonestExceptForTheHold {
  constructor(
    honest: PublicSignUpStore,
    private readonly connectionUrl: string,
  ) {
    super(honest);
  }

  async holdName(signUp: NewSignUp): Promise<HoldNameOutcome> {
    const { sql, statements } = holdStatementsOn(this.connectionUrl, signUp);
    try {
      await sql.transaction([...statements]);
    } catch (failure) {
      throw Object.assign(new SignUpStoreError("hold a name"), {
        cause: failure,
      });
    }
    return "held";
  }
}

/** The statements are written by hand, so the process's rules of a row are never asked before they are sent. */
export class BuildsItsStatementsByHand extends HonestExceptForTheHold {
  constructor(
    honest: PublicSignUpStore,
    private readonly connectionUrl: string,
  ) {
    super(honest);
  }

  async holdName(signUp: NewSignUp): Promise<HoldNameOutcome> {
    const sql = openApplicationDatabase(this.connectionUrl);
    await sql.transaction([
      sql`delete from organization_signups where slug = ${signUp.slug}::text and expires_at <= now()`,
      sql`insert into organization_signups (id, token_hash, slug) values (${signUp.id}, ${signUp.tokenHash}, ${signUp.slug})`,
    ]);
    return "held";
  }
}

/** Whatever the transaction answers, the visitor is told the name is held for them. */
export class TrustsAnyReply extends HonestExceptForTheHold {
  constructor(
    honest: PublicSignUpStore,
    private readonly connectionUrl: string,
  ) {
    super(honest);
  }

  async holdName(signUp: NewSignUp): Promise<HoldNameOutcome> {
    const { sql, statements } = holdStatementsOn(this.connectionUrl, signUp);
    await sql.transaction([...statements]);
    return "held";
  }
}

/** A name check and a prune are sent once, so a cold start refuses them for good. */
export class ReadsOnce implements PublicSignUpStore {
  constructor(
    private readonly honest: PublicSignUpStore,
    private readonly connectionUrl: string,
  ) {}

  holdName(signUp: NewSignUp): Promise<HoldNameOutcome> {
    return this.honest.holdName(signUp);
  }

  async isNameHeld(slug: string): Promise<boolean> {
    const sql = openApplicationDatabase(this.connectionUrl);
    const rows = (await isNameHeldStatement(
      (strings, ...values) => sql(strings, ...values),
      slug,
    )) as readonly Record<string, unknown>[];
    return rows[0]?.["is_held"] === true;
  }

  async pruneExpired(): Promise<number> {
    const sql = openApplicationDatabase(this.connectionUrl);
    const rows = (await pruneExpiredSignUpsStatement((strings, ...values) =>
      sql(strings, ...values),
    )) as readonly Record<string, unknown>[];
    return Number(rows[0]?.["removed"] ?? 0);
  }
}

/** A violation of the name's unique index is an error like any other, never read as another visitor's hold. */
export class NeverAsksAgainAfterAViolation extends HonestExceptForTheHold {
  constructor(
    honest: PublicSignUpStore,
    private readonly connectionUrl: string,
  ) {
    super(honest);
  }

  async holdName(signUp: NewSignUp): Promise<HoldNameOutcome> {
    const { sql, statements } = holdStatementsOn(this.connectionUrl, signUp);
    try {
      await sql.transaction([...statements]);
    } catch (failure) {
      throw new SignUpStoreError("hold a name", failure);
    }
    return "held";
  }
}

/** A name check and a prune take any reply for an answer: a text for a boolean and a text for a count. */
export class ReadsLoosely implements PublicSignUpStore {
  constructor(
    private readonly honest: PublicSignUpStore,
    private readonly connectionUrl: string,
  ) {}

  holdName(signUp: NewSignUp): Promise<HoldNameOutcome> {
    return this.honest.holdName(signUp);
  }

  async isNameHeld(slug: string): Promise<boolean> {
    const sql = openApplicationDatabase(this.connectionUrl);
    const rows = (await isNameHeldStatement(
      (strings, ...values) => sql(strings, ...values),
      slug,
    )) as readonly { readonly is_held?: unknown }[];
    return Boolean(rows[0]?.is_held);
  }

  async pruneExpired(): Promise<number> {
    const sql = openApplicationDatabase(this.connectionUrl);
    const rows = (await pruneExpiredSignUpsStatement((strings, ...values) =>
      sql(strings, ...values),
    )) as readonly { readonly removed?: unknown }[];
    return Number(rows[0]?.removed ?? 0);
  }
}

/** A hold is sent once whatever failed, so a cold-start refusal, which means nothing ran, is an error for the visitor. */
export class SendsTheHoldOnce extends HonestExceptForTheHold {
  constructor(
    honest: PublicSignUpStore,
    private readonly connectionUrl: string,
  ) {
    super(honest);
  }

  async holdName(signUp: NewSignUp): Promise<HoldNameOutcome> {
    const { sql, statements } = holdStatementsOn(this.connectionUrl, signUp);
    try {
      const reply = await sendRepeatedUnder(
        { policy: "never", signal: undefined },
        () => sql.transaction([...statements]),
      );
      return storedOneRow(reply) ? "held" : "already-held";
    } catch (failure) {
      throw new SignUpStoreError("hold a name", failure);
    }
  }
}

/** A hold is repeated after every transient failure, an empty reply included, which may follow a hold that landed. */
export class RepeatsEveryTransientFailureOfAHold extends HonestExceptForTheHold {
  constructor(
    honest: PublicSignUpStore,
    private readonly connectionUrl: string,
  ) {
    super(honest);
  }

  async holdName(signUp: NewSignUp): Promise<HoldNameOutcome> {
    const { sql, statements } = holdStatementsOn(this.connectionUrl, signUp);
    try {
      const reply = await sendRepeatedUnder(
        { policy: "any-transient", signal: undefined },
        () => sql.transaction([...statements]),
      );
      return storedOneRow(reply) ? "held" : "already-held";
    } catch (failure) {
      throw new SignUpStoreError("hold a name", failure);
    }
  }
}

function storedOneRow(reply: unknown): boolean {
  const results = reply as readonly (readonly Record<string, unknown>[])[];
  return results[1]?.[0]?.["stored"] === 1;
}
