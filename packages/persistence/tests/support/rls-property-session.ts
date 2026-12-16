// One transaction of the application role, always rolled back, as W9-1's executor drives it (M18 W9, D9). It sends the
// raw unscoped statements the property is about (`update t set c = c`, `delete from t`: no `where organization_id`) and
// reports what the database answered; it decides nothing about what the answer should have been.
import type { Client } from "@neondatabase/serverless";

import { openDatabaseSession } from "../../src/open-database.js";
import type {
  InsertOutcome,
  RowsSeen,
  Slot,
  Viewpoint,
  WriteOutcome,
  WriteVerb,
} from "./rls-property-model.js";
import type { PropertySession } from "./rls-property-execution.js";
import {
  digestStatementFor,
  moveStatementFor,
  unscopedStatementFor,
} from "./rls-property-statements.js";
import type { TableAccess } from "./rls-property-statements.js";
import { statementFor } from "./tenant-insert-probes.js";

/** The part of the driver's answer the session reads. */
interface Reply {
  readonly rows: Record<string, unknown>[];
  readonly rowCount: number | null;
}

const SAVEPOINT = "w9_property_probe";
const SET_CONTEXT = "select set_config('app.org_id', $1, true)";
const UNSET_CONTEXT = "select current_setting('app.org_id', true) as value";

export class ApplicationRoleSession implements PropertySession {
  private context: string | undefined;
  private hasSetContext = false;
  private sent = 0;

  private constructor(
    private readonly client: Client,
    private readonly organizations: Readonly<Record<Slot, number>>,
    private readonly access: ReadonlyMap<string, TableAccess>,
  ) {}

  static async open(
    applicationUrl: string,
    organizations: Readonly<Record<Slot, number>>,
    access: ReadonlyMap<string, TableAccess>,
  ): Promise<ApplicationRoleSession> {
    const client = openDatabaseSession(applicationUrl);
    client.on("error", () => undefined);
    await client.connect();
    const session = new ApplicationRoleSession(client, organizations, access);
    await session.send("begin");
    return session;
  }

  /** How many statements this session has sent, savepoints and context changes included. */
  get statementsSent(): number {
    return this.sent;
  }

  /** The transaction is rolled back whatever the run did: nothing a run writes is ever committed. */
  async close(): Promise<void> {
    await this.send("rollback").catch(() => undefined);
    await this.client.end().catch(() => undefined);
  }

  async readUnsetContext(): Promise<string | null> {
    if (this.hasSetContext) {
      throw new Error("the context was read as unset after a set_config");
    }
    const [row] = (await this.send(UNSET_CONTEXT)).rows;
    return typeof row?.["value"] === "string" ? row["value"] : null;
  }

  async count(table: string, viewpoint: Viewpoint): Promise<number> {
    await this.enter(viewpoint);
    const [row] = (await this.send(`select count(*)::int as n from ${table}`))
      .rows;
    return Number(row?.["n"]);
  }

  async organizationIds(
    table: string,
    viewpoint: Viewpoint,
  ): Promise<number[]> {
    await this.enter(viewpoint);
    const { rows } = await this.send(
      `select distinct organization_id::int as id from ${table} order by 1`,
    );
    return rows.map((row) => Number(row["id"]));
  }

  async write(
    table: string,
    verb: WriteVerb,
    viewpoint: Viewpoint,
  ): Promise<WriteOutcome> {
    await this.enter(viewpoint);
    const statement = unscopedStatementFor(this.accessTo(table), verb);
    const reply = await this.inSavepoint(statement);
    return reply.status === "failed"
      ? reply
      : { status: "affected", rows: reply.rows };
  }

  async moveToOrganization(table: string, target: Slot): Promise<WriteOutcome> {
    await this.enter("A");
    const reply = await this.inSavepoint(
      moveStatementFor(table, this.organizations.A, this.organizations[target]),
    );
    return reply.status === "failed"
      ? reply
      : { status: "affected", rows: reply.rows };
  }

  async insertNaming(
    table: string,
    viewpoint: Viewpoint,
    target: Slot,
  ): Promise<InsertOutcome> {
    await this.enter(viewpoint);
    const reply = await this.inSavepoint(
      statementFor(table, String(this.organizations[target])),
    );
    return reply.status === "failed" ? reply : { status: "accepted" };
  }

  readBystander(
    table: string,
    of: "B" | "C",
  ): Promise<{ viewpoint: Viewpoint; seen: RowsSeen }> {
    return this.readRows(table, of);
  }

  /** The count and digest of the rows visible under `slot`'s own context, and the viewpoint the read was made under. */
  async readRows(
    table: string,
    slot: Slot,
  ): Promise<{ viewpoint: Viewpoint; seen: RowsSeen }> {
    await this.enter(slot);
    const [row] = (await this.send(digestStatementFor(this.accessTo(table))))
      .rows;
    return {
      viewpoint: this.currentViewpoint(),
      seen: { count: Number(row?.["n"]), digest: String(row?.["digest"]) },
    };
  }

  private accessTo(table: string): TableAccess {
    const found = this.access.get(table);
    if (found === undefined) throw new Error(`no access was read for ${table}`);
    return found;
  }

  private async send(text: string, values?: unknown[]): Promise<Reply> {
    this.sent += 1;
    return (await this.client.query(text, values)) as Reply;
  }

  /** `none` is only ever the state of a session that has not set a context; the others are set outside any savepoint. */
  private async enter(viewpoint: Viewpoint): Promise<void> {
    if (viewpoint === "none") {
      if (this.hasSetContext) {
        throw new Error(
          "no context is only possible before the first set_config",
        );
      }
      return;
    }
    const wanted =
      viewpoint === "empty" ? "" : String(this.organizations[viewpoint]);
    if (this.hasSetContext && wanted === this.context) return;
    await this.send(SET_CONTEXT, [wanted]);
    this.context = wanted;
    this.hasSetContext = true;
  }

  private currentViewpoint(): Viewpoint {
    if (!this.hasSetContext) return "none";
    if (this.context === "") return "empty";
    const slot = (["A", "B", "C"] as const).find(
      (candidate) => String(this.organizations[candidate]) === this.context,
    );
    if (slot === undefined) {
      throw new Error(`the context ${String(this.context)} is no slot's`);
    }
    return slot;
  }

  /** Kept (released) when the statement succeeded, undone when it failed: a failed statement aborts the transaction. */
  private async inSavepoint(
    statement: string,
  ): Promise<
    | { status: "ok"; rows: number }
    | { status: "failed"; code: string; message: string }
  > {
    await this.send(`savepoint ${SAVEPOINT}`);
    let rows: number;
    try {
      rows = (await this.send(statement)).rowCount ?? 0;
    } catch (failure) {
      const refusal = failureOf(failure);
      await this.send(`rollback to savepoint ${SAVEPOINT}`);
      return refusal;
    }
    await this.send(`release savepoint ${SAVEPOINT}`);
    return { status: "ok", rows };
  }
}

/** A database's refusal carries a five-character SQLSTATE; anything else (a dropped connection) is not a refusal. */
function failureOf(failure: unknown): {
  status: "failed";
  code: string;
  message: string;
} {
  const { code, message } = failure as { code?: unknown; message?: unknown };
  if (typeof code !== "string" || typeof message !== "string") {
    throw failure;
  }
  return { status: "failed", code, message };
}
