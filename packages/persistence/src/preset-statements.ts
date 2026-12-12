import { CURRENT_SCHEMA_VERSION } from "@lemnaria/configurator-domain";

import type {
  PresetNeighbourhood,
  PresetToRecord,
} from "./preset-repository.js";
import type { StatementScope } from "./scoped-executor.js";

/**
 * A tagged template that turns a statement and its values into whatever the caller runs: the Neon driver's `sql`
 * (which sends it), or a recorder (which the privilege test hands to the server's `explain`). The statements below are
 * written once, here, so the statement the repository sends is the one the role is shown able to plan.
 */
export type StatementTag<Statement> = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Statement;

export interface InsertUnlessHeldStatementInput {
  readonly id: string;
  readonly preset: PresetToRecord;
  readonly documentJson: string;
  /** `storedFinishJsonOf`'s value: the finish as JSON text, `null` for none. */
  readonly finishJson: string | null;
}

/**
 * The most live presets (published or hidden) the library holds. The insert checks it; no table constraint does, so the
 * overshoot is at most the number of saves whose snapshots miss each other's commits, and the creation cap is only a
 * weak outer bound. See ADR 0186 D10.
 */
export const PRESET_LIBRARY_BOUND = 200;

/**
 * `is_recorded` wins for a retried save: a row an earlier attempt stored answers recorded even when it filled the
 * library. `not has_room` is in `is_library_full` so an id conflict while the library has room never reads as full.
 * Names `finish` (`0032`): apply that migration before deploying a build that sends this statement.
 *
 * The library bound counts this organization's live presets only (ADR 0186 d10). `id` is still a global key until the
 * contract migration, so an id another organization holds conflicts and reads as not recorded: `recorded` and
 * `is_library_full` look only at this organization's rows, which keeps a row of B's from ever reading as A's.
 */
export function insertUnlessHeldStatement<Statement>(
  scope: StatementScope<Statement>,
  input: InsertUnlessHeldStatementInput,
): Statement {
  const { sql, organizationId } = scope;
  const { id, preset, documentJson, finishJson } = input;
  const { shape, walls, heightMm, typedName, thumbnail, thumbnailType } =
    preset;
  const thumbnailHex = Buffer.from(thumbnail).toString("hex");
  // `has_room` counts with the words of `PRESET_IS_LIVE_SQL`, written out: `sql` binds an interpolation as a parameter,
  // so the constant cannot be spliced into the text. `preset-library-bound.test.ts` pins the written-out words.
  return sql`
    with room as (
      select count(*) < ${PRESET_LIBRARY_BOUND}::integer as has_room
      from presets
      where status in ('published','hidden') and organization_id = ${organizationId}::bigint
    ),
    inserted as (
      insert into presets (
        organization_id, id, shape, wall_a_mm, wall_b_mm, wall_c_mm, height_mm, schema_version, design_document,
        typed_name, thumbnail, thumbnail_type, finish
      )
      select
        ${organizationId}::bigint, ${id}, ${shape}, ${walls.aMm}::integer, ${walls.bMm ?? null}::integer, ${walls.cMm ?? null}::integer,
        ${heightMm}::integer, ${CURRENT_SCHEMA_VERSION}::integer, ${documentJson}::jsonb,
        ${typedName ?? null}::text, decode(${thumbnailHex}::text, 'hex'), ${thumbnailType},
        ${finishJson}::jsonb
      from room
      where room.has_room
      on conflict (id) do nothing
      returning id
    ),
    recorded as (
      select (
        exists (select 1 from inserted)
        or exists (
          select 1 from presets
          where organization_id = ${organizationId}::bigint
            and id = ${id} and shape = ${shape} and design_document = ${documentJson}::jsonb
        )
      ) as is_recorded
    )
    select
      recorded.is_recorded,
      (
        not recorded.is_recorded
        and not room.has_room
        and not exists (
          select 1 from presets where organization_id = ${organizationId}::bigint and id = ${id}
        )
      ) as is_library_full
    from recorded, room
  `;
}

/**
 * The order presets are shown in (ADR 0186 decision 3): the administrator's position first, a preset never placed after
 * every placed one and newest first among themselves, and `id` to break a tie so the order is a total one. Applied
 * before any `limit`.
 *
 * It is the one definition of the order, but it cannot be interpolated: the tagged template turns a `${...}` into a
 * bound value, and `order by $1` sorts nothing. So each statement that orders writes these words in its own text, and
 * `preset-order.test.ts` fails the moment one drifts from this constant.
 */
export const PRESET_ORDER_SQL =
  "sort_position asc nulls last, created_at desc, id";

/**
 * The window is read over the columns, so the snapshots of rooms far from this one are never loaded. A wall the room
 * lacks matches only a wall the row lacks (`is null` against `is null`). A row written by a newer build
 * (`schema_version` above this build's) is not selected. Ordered by `PRESET_ORDER_SQL`, then limited. `sort_position`
 * orders the rows and is not selected. `content_revision` (`0032`) is, so the image address a listing carries names the
 * content the listing describes.
 */
export function selectPublishedNearStatement<Statement>(
  scope: StatementScope<Statement>,
  { shape, walls, windowMm, limit }: PresetNeighbourhood,
): Statement {
  const { sql, organizationId } = scope;
  return sql`
    select id, shape, wall_a_mm, wall_b_mm, wall_c_mm, height_mm, schema_version, design_document,
      typed_name, thumbnail_type, content_revision
    from presets
    where status = 'published'
      and schema_version <= ${CURRENT_SCHEMA_VERSION}::integer
      and organization_id = ${organizationId}::bigint
      and shape = ${shape}
      and abs(wall_a_mm - ${walls.aMm}::integer) <= ${windowMm}::integer
      and (
        (wall_b_mm is null and ${walls.bMm ?? null}::integer is null)
        or abs(wall_b_mm - ${walls.bMm ?? null}::integer) <= ${windowMm}::integer
      )
      and (
        (wall_c_mm is null and ${walls.cMm ?? null}::integer is null)
        or abs(wall_c_mm - ${walls.cMm ?? null}::integer) <= ${windowMm}::integer
      )
    order by sort_position asc nulls last, created_at desc, id
    limit ${limit}::integer
  `;
}

export function selectPublishedStatement<Statement>(
  scope: StatementScope<Statement>,
  id: string,
): Statement {
  const { sql, organizationId } = scope;
  return sql`
    select id, shape, wall_a_mm, wall_b_mm, wall_c_mm, height_mm, schema_version, design_document,
      typed_name, thumbnail_type, content_revision
    from presets
    where id = ${id} and status = 'published' and schema_version <= ${CURRENT_SCHEMA_VERSION}::integer
      and organization_id = ${organizationId}::bigint
  `;
}

export function selectPublishedImageStatement<Statement>(
  scope: StatementScope<Statement>,
  id: string,
): Statement {
  const { sql, organizationId } = scope;
  return sql`
    select encode(thumbnail, 'hex') as thumbnail_hex, thumbnail_type
    from presets
    where id = ${id} and status = 'published' and schema_version <= ${CURRENT_SCHEMA_VERSION}::integer
      and organization_id = ${organizationId}::bigint
  `;
}
