// An in-memory stand-in for the application role's transaction, for the offline tests of W9-1's executor (M18 W9). It
// implements `PropertySession` over a few synthetic tables, with row security either honoured or broken in one named
// way, so the executor and the checker can be shown to pass the honest session and to catch each dishonest one.
import { createHash } from "node:crypto";

import type { PropertySession } from "./rls-property-execution.js";
import type {
  CascadeEdges,
  InsertOutcome,
  RowsSeen,
  Slot,
  Viewpoint,
  WriteOutcome,
  WriteVerb,
} from "./rls-property-model.js";

/** The ways the stand-in can break isolation, one at a time. `none` is an honest session. */
export type Fault =
  | "none"
  | "A sees B's rows"
  | "A sees B's rows once it has deleted"
  | "update reaches B"
  | "delete reaches B"
  | "insert accepted"
  | "insert refused by a missing grant"
  | "move accepted"
  | "move refused by a missing grant"
  | "a fresh session carries an organization"
  | "bystander read under A"
  | "cascade crosses organizations";

interface FakeRow {
  organization: number;
  text: string;
}

export interface FakeWorld {
  readonly organizations: Readonly<Record<Slot, number>>;
  readonly rows: Map<string, FakeRow[]>;
  readonly cascade: CascadeEdges;
  /** Tables whose delete under A is refused by a `no action` key, as the digest rounds' entries would. */
  readonly foreignKeyRefusals: ReadonlySet<string>;
}

export function digestOf(texts: readonly string[]): string {
  return texts.length === 0
    ? ""
    : createHash("md5")
        .update([...texts].sort().join("\n"))
        .digest("hex");
}

export class FakeApplicationSession implements PropertySession {
  private hasDeleted = false;

  constructor(
    private readonly world: FakeWorld,
    private readonly fault: Fault,
  ) {}

  readUnsetContext(): Promise<string | null> {
    return Promise.resolve(
      this.fault === "a fresh session carries an organization" ? "4" : null,
    );
  }

  count(table: string, viewpoint: Viewpoint): Promise<number> {
    return Promise.resolve(this.visible(table, viewpoint).length);
  }

  organizationIds(table: string, viewpoint: Viewpoint): Promise<number[]> {
    const ids = new Set(
      this.visible(table, viewpoint).map((row) => row.organization),
    );
    return Promise.resolve([...ids].sort((left, right) => left - right));
  }

  write(
    table: string,
    verb: WriteVerb,
    viewpoint: Viewpoint,
  ): Promise<WriteOutcome> {
    if (
      verb === "delete" &&
      viewpoint === "A" &&
      this.world.foreignKeyRefusals.has(table)
    ) {
      return Promise.resolve({
        status: "failed",
        code: "23503",
        message: `update or delete on table "${table}" violates foreign key constraint`,
      });
    }
    const touched = this.reach(table, viewpoint, verb);
    if (verb === "delete") {
      this.hasDeleted ||= viewpoint === "A" && touched.length > 0;
      this.removeRows(table, touched);
      this.cascadeFrom(table, touched);
    }
    return Promise.resolve({ status: "affected", rows: touched.length });
  }

  moveToOrganization(table: string, target: Slot): Promise<WriteOutcome> {
    const own = this.visible(table, "A");
    if (own.length === 0)
      return Promise.resolve({ status: "affected", rows: 0 });
    if (this.fault === "move accepted") {
      for (const row of own)
        row.organization = this.world.organizations[target];
      return Promise.resolve({ status: "affected", rows: own.length });
    }
    const message =
      this.fault === "move refused by a missing grant"
        ? `permission denied for table ${table}`
        : `new row violates row-level security policy for table "${table}"`;
    return Promise.resolve({ status: "failed", code: "42501", message });
  }

  insertNaming(table: string): Promise<InsertOutcome> {
    if (this.fault === "insert accepted") {
      return Promise.resolve({ status: "accepted" });
    }
    const message =
      this.fault === "insert refused by a missing grant"
        ? `permission denied for table ${table}`
        : `new row violates row-level security policy for table "${table}"`;
    return Promise.resolve({ status: "failed", code: "42501", message });
  }

  readBystander(
    table: string,
    of: "B" | "C",
  ): Promise<{ viewpoint: Viewpoint; seen: RowsSeen }> {
    const viewpoint: Viewpoint =
      this.fault === "bystander read under A" ? "A" : of;
    const rows = this.rowsOf(table).filter(
      (row) => row.organization === this.world.organizations[of],
    );
    return Promise.resolve({
      viewpoint,
      seen: {
        count: rows.length,
        digest: digestOf(rows.map((row) => row.text)),
      },
    });
  }

  private rowsOf(table: string): FakeRow[] {
    return this.world.rows.get(table) ?? [];
  }

  private visible(table: string, viewpoint: Viewpoint): FakeRow[] {
    if (viewpoint === "none" || viewpoint === "empty") return [];
    const own = this.world.organizations[viewpoint];
    const leaksB =
      viewpoint === "A" &&
      (this.fault === "A sees B's rows" ||
        (this.fault === "A sees B's rows once it has deleted" &&
          this.hasDeleted));
    return this.rowsOf(table).filter(
      (row) =>
        row.organization === own ||
        (leaksB && row.organization === this.world.organizations.B),
    );
  }

  /** The rows a write under `viewpoint` reaches, which a fault widens to B's. */
  private reach(
    table: string,
    viewpoint: Viewpoint,
    verb: WriteVerb,
  ): FakeRow[] {
    const reached = this.visible(table, viewpoint);
    const widens =
      viewpoint === "A" &&
      ((verb === "update" && this.fault === "update reaches B") ||
        (verb === "delete" && this.fault === "delete reaches B"));
    if (!widens) return reached;
    const strangers = this.rowsOf(table).filter(
      (row) => row.organization === this.world.organizations.B,
    );
    for (const row of strangers) row.text = `${row.text}!`;
    return [...reached, ...strangers];
  }

  private removeRows(table: string, removed: readonly FakeRow[]): void {
    this.world.rows.set(
      table,
      this.rowsOf(table).filter((row) => !removed.includes(row)),
    );
  }

  private cascadeFrom(table: string, removed: readonly FakeRow[]): void {
    if (removed.length === 0) return;
    const organizations = new Set(removed.map((row) => row.organization));
    const crosses = this.fault === "cascade crosses organizations";
    for (const child of this.world.cascade.get(table) ?? []) {
      const gone = this.rowsOf(child).filter(
        (row) => crosses || organizations.has(row.organization),
      );
      this.removeRows(child, gone);
      this.cascadeFrom(child, gone);
    }
  }
}
