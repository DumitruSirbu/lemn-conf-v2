import type {
  NeonStatement,
  ScopedExecutor,
  StatementScope,
} from "./scoped-executor.js";

/**
 * Raw `presets` rows mirroring the table's columns (`migrations/0011_create_presets.sql`, `0031` for `sort_position`,
 * `0032` for `content_revision` and `finish`), not the domain preset: a restore migrates each document from the
 * `schema_version` it was written with, which reading it as a `Design` would erase. Every column is carried, `status`,
 * `created_at` and `sort_position` included, so a hidden preset stays hidden after a restore and the listing order, the
 * administrator's placing of presets among it, survives it. An export taken before `0031` has no `sort_position` in its
 * rows, which a restore reads as `null`; one taken before `0032` has no `content_revision` or `finish`, which a restore
 * reads as revision 1 and no finish. `finish` is the generated name's finish as stored (an object, or `null` for none),
 * which a restore writes back as `jsonb`. `organization_id` is the owning organization's id as text, read from the
 * table and not stamped by the job (ADR 0012 amendment): a restore names the organization it restores as and refuses a file with
 * a row of another. A file written before M18 has no such field and is organization 2's alone. `thumbnail_hex` is the
 * image as lowercase hex text (`encode(thumbnail, 'hex')`), the same way the repository reads and writes it:
 * `JSON.stringify` of the driver's byte value is not the bytes, and a restore turns the text back with
 * `decode(..., 'hex')`.
 */
export interface PresetBackupRow {
  readonly id: string;
  /** The owning organization's id as text. A file written before M18 has no such field: it holds organization 2's rows
   *  (`docs/runbooks/design-db-restore.md`, where the files are). */
  readonly organization_id: string;
  readonly shape: string;
  readonly wall_a_mm: number;
  readonly wall_b_mm: number | null;
  readonly wall_c_mm: number | null;
  readonly height_mm: number;
  readonly schema_version: number;
  readonly design_document: unknown;
  readonly typed_name: string | null;
  readonly thumbnail_hex: string;
  readonly thumbnail_type: string;
  readonly status: string;
  readonly created_at: string;
  readonly sort_position: number | null;
  readonly content_revision: number;
  readonly finish: object | null;
}

/** One page of a keyset walk over `presets`, ordered by `id`. Keyset for the reasons `DesignRowPageQuery` gives. */
export interface PresetRowPageQuery {
  /** Exclusive lower bound: the last `id` the previous page returned. Absent for the first page. */
  readonly afterId?: string;
  readonly pageSize: number;
}

/** Paged read of `presets` rows in `id` order; an interface so tests can substitute a fake. */
export interface PresetRowSource {
  fetchPresetPage(query: PresetRowPageQuery): Promise<PresetBackupRow[]>;
}

/**
 * Reads one organization's `presets` rows for the scheduled backup, one bounded page at a time. Scoped to the `presets`
 * table alone and to every row of the executor's organization: there is no `where status` filter, because a hidden
 * preset is the owner's work and a backup that dropped it would lose it. Never widen it to another table: `designs` and
 * the contact tables are backed up, or deliberately not, by their own exports
 * (`docs/decisions/0012-scheduled-export-is-a-scoped-sql-select.md`). It lives here because this package is the only
 * place allowed to import a Postgres driver. Each page is one read under the executor's default repeat policy.
 */
export function createNeonPresetRowSource(
  executor: ScopedExecutor<NeonStatement>,
): PresetRowSource {
  return {
    async fetchPresetPage(query) {
      const rows = await executor.queryOne((scope) =>
        presetRowPageStatement(scope, query),
      );
      return rows as readonly object[] as PresetBackupRow[];
    },
  };
}

/** The page of the organization's rows after `afterId` (or the first page), in `id` order. */
export function presetRowPageStatement<Statement>(
  scope: StatementScope<Statement>,
  { afterId, pageSize }: PresetRowPageQuery,
): Statement {
  const { sql, organizationId } = scope;
  return afterId === undefined
    ? sql`
        select id, organization_id::text as organization_id, shape, wall_a_mm, wall_b_mm, wall_c_mm, height_mm,
               schema_version, design_document, typed_name, encode(thumbnail, 'hex') as thumbnail_hex,
               thumbnail_type, status, created_at, sort_position, content_revision, finish
        from presets
        where organization_id = ${organizationId}::bigint
        order by id
        limit ${pageSize}
      `
    : sql`
        select id, organization_id::text as organization_id, shape, wall_a_mm, wall_b_mm, wall_c_mm, height_mm,
               schema_version, design_document, typed_name, encode(thumbnail, 'hex') as thumbnail_hex,
               thumbnail_type, status, created_at, sort_position, content_revision, finish
        from presets
        where organization_id = ${organizationId}::bigint and id > ${afterId}
        order by id
        limit ${pageSize}
      `;
}
