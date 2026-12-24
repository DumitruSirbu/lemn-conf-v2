import {
  CSP_REPORT_CAPACITY,
  CspReportStoreError,
  requireValidCspReportRow,
  slotOf,
} from "./csp-report-store.js";
import type {
  CspReportPlacement,
  CspReportRow,
  CspReportStore,
} from "./csp-report-store.js";
import type { OrganizationId } from "./organization-directory.js";

/** A slot as the table holds it: every column, an absent optional one as `null`. */
export interface HeldCspReport extends CspReportPlacement {
  readonly writerMark: string;
  readonly directive: string;
  readonly blocked: string;
  readonly source: string | null;
  readonly line: number | null;
  readonly column: number | null;
  readonly page: string;
  readonly locale: string;
  readonly origin: string;
  readonly disposition: string;
  readonly status: number | null;
}

export interface FakeCspReportTablesOptions {
  /** How many reports the ring keeps; a test passes a few to wrap it in a few writes. */
  readonly capacity?: number | undefined;
  /** The organizations that own a cursor row. Any other organization stores nothing, as on the database for an organization the owner planted no cursor for. */
  readonly cursorsOf?: readonly OrganizationId[];
}

/** `csp_reports` and `csp_report_cursor`: stores over one instance share one database. */
export class FakeCspReportTables {
  readonly capacity: number;
  private readonly lastNumbers = new Map<OrganizationId, number>();
  private readonly slotsByKey = new Map<string, HeldCspReport>();

  constructor({
    capacity = CSP_REPORT_CAPACITY,
    cursorsOf = [],
  }: FakeCspReportTablesOptions = {}) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) {
      throw new Error(
        "Refusing to make a fake CSP report store: its capacity must be a whole number of at least 1.",
      );
    }
    this.capacity = capacity;
    cursorsOf.forEach((organizationId) => {
      this.lastNumbers.set(organizationId, 0);
    });
  }

  /** Test setup: gives the organization a cursor row, at nought, unless it holds one. */
  seedCursor(organizationId: OrganizationId): void {
    if (!this.lastNumbers.has(organizationId)) {
      this.lastNumbers.set(organizationId, 0);
    }
  }

  /** The cursor's number, or `undefined` for an organization with no cursor row. */
  lastNumberOf(organizationId: OrganizationId): number | undefined {
    return this.lastNumbers.get(organizationId);
  }

  /** The next number of the organization's ring and the slot it maps to, or `undefined` with no cursor row. */
  advance(organizationId: OrganizationId): CspReportPlacement | undefined {
    const held = this.lastNumbers.get(organizationId);
    if (held === undefined) return undefined;
    const reportNumber = held + 1;
    this.lastNumbers.set(organizationId, reportNumber);
    return { slot: slotOf(reportNumber, this.capacity), reportNumber };
  }

  place(organizationId: OrganizationId, report: HeldCspReport): void {
    this.slotsByKey.set(`${String(organizationId)}:${String(report.slot)}`, {
      ...report,
    });
  }

  /** The rows the organization's ring holds, by slot. */
  heldBy(organizationId: OrganizationId): readonly HeldCspReport[] {
    const prefix = `${String(organizationId)}:`;
    return [...this.slotsByKey]
      .filter(([key]) => key.startsWith(prefix))
      .map(([, report]) => report)
      .sort((left, right) => left.slot - right.slot);
  }
}

/**
 * In-memory `CspReportStore`: the same ring as `NeonCspReportStore`, for one organization. An organization with no
 * cursor in the shared tables stores nothing and fails as the Neon store does.
 */
export class FakeCspReportStore implements CspReportStore {
  readonly organizationId: OrganizationId;
  readonly tables: FakeCspReportTables;

  /** Pass another store's `tables` to be a second organization of the same database; by default the tables hold this
   *  organization's cursor alone. */
  constructor(
    organizationId: OrganizationId,
    tables: FakeCspReportTables = new FakeCspReportTables({
      cursorsOf: [organizationId],
    }),
  ) {
    this.organizationId = organizationId;
    this.tables = tables;
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- a rejected promise for a refusal, as the Neon store gives.
  async recordReport(row: CspReportRow): Promise<void> {
    requireValidCspReportRow(row);
    const placement = this.tables.advance(this.organizationId);
    if (placement === undefined)
      throw new CspReportStoreError("record a report");
    this.tables.place(this.organizationId, heldFrom(row, placement));
  }

  /** The rows the table would hold for this organization, by slot. */
  heldReports(): readonly HeldCspReport[] {
    return this.tables.heldBy(this.organizationId);
  }

  /** The cursor: how many reports were ever stored for this organization. */
  reportsEverStored(): number {
    return this.tables.lastNumberOf(this.organizationId) ?? 0;
  }
}

function heldFrom(
  row: CspReportRow,
  placement: CspReportPlacement,
): HeldCspReport {
  return {
    ...placement,
    writerMark: row.writerMark,
    directive: row.directive,
    blocked: row.blocked,
    source: row.source ?? null,
    line: row.line ?? null,
    column: row.column ?? null,
    page: row.page,
    locale: row.locale,
    origin: row.origin,
    disposition: row.disposition,
    status: row.status ?? null,
  };
}
