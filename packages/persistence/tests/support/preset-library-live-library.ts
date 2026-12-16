import { neon } from "@neondatabase/serverless";
import type { NeonQueryFunction } from "@neondatabase/serverless";
import { nanoid } from "nanoid";
import { expect } from "vitest";

import { NeonPresetRepository } from "../../src/neon-preset-repository.js";
import { parseOrganizationId } from "../../src/organization-directory.js";
import { openScopedExecutor } from "../../src/scoped-executor.js";
import { PRESET_IS_LIVE_SQL } from "../../src/staff-preset-statements.js";
import { liveTestDatabaseUrl } from "./live-test-database.js";
import type { LibraryMix } from "./preset-library-bound-support.js";

const FILLER_HEIGHT_MM = 2600;

/** Lemnaria, organization 2: the organization this library's inserts name, as the column has no default since `0055`. */
const LEMNARIA_ORGANIZATION_ID = parseOrganizationId(2);

/** An executor over the live test database for Lemnaria's rows, which every pre-M18 live suite reads and writes. */
export function lemnariaPresetExecutor() {
  return openScopedExecutor(LEMNARIA_ORGANIZATION_ID, liveTestDatabaseUrl);
}

export interface LivePresetLibrary {
  readonly sql: () => NeonQueryFunction<false, false>;
  readonly repository: () => NeonPresetRepository;
  /** Ids of every row this case made; a save's id is pushed here by the case. */
  readonly madeIds: string[];
  readonly deleteMade: () => Promise<void>;
  readonly liveCount: () => Promise<number>;
  /** Fills the library to exactly `count` live presets with rows of `fillerWallMm`; throws if it already holds more. */
  readonly fillLibraryTo: (count: number, mix: LibraryMix) => Promise<string[]>;
}

/** Runs over the owner credential: it checks what the statement does with rows, not the application role's grants. */
export function livePresetLibrary(fillerWallMm: number): LivePresetLibrary {
  const sql = () => neon(liveTestDatabaseUrl);
  const repository = () => new NeonPresetRepository(lemnariaPresetExecutor());
  const madeIds: string[] = [];

  async function deleteMade(): Promise<void> {
    await sql()`delete from presets where id = any(${madeIds})`;
    madeIds.length = 0;
  }

  async function liveCount(): Promise<number> {
    const [row] = await sql().query(
      `select count(*)::int as live from presets
       where ${PRESET_IS_LIVE_SQL} and organization_id = ${String(LEMNARIA_ORGANIZATION_ID)}`,
    );
    return row?.["live"] as number;
  }

  async function fillLibraryTo(
    count: number,
    mix: LibraryMix,
  ): Promise<string[]> {
    const alreadyLive = await liveCount();
    if (alreadyLive > count) {
      throw new Error(
        `the test database holds ${String(alreadyLive)} live presets, more than the ${String(count)} this case needs`,
      );
    }
    const fillerIds = Array.from({ length: count - alreadyLive }, () =>
      nanoid(),
    );
    madeIds.push(...fillerIds);
    await sql()`
      insert into presets (id, shape, wall_a_mm, height_mm, schema_version, design_document, thumbnail,
        thumbnail_type, status, organization_id)
      select filler.id, 'linear', ${fillerWallMm}::integer, ${FILLER_HEIGHT_MM}::integer, 1, '{}'::jsonb,
        decode('010203', 'hex'), 'image/png',
        case
          when ${mix} = 'hidden' then 'hidden'
          when ${mix} = 'published' then 'published'
          when filler.position % 2 = 0 then 'hidden'
          else 'published'
        end, ${LEMNARIA_ORGANIZATION_ID}::bigint
      from unnest(${fillerIds}::text[]) with ordinality as filler(id, position)
    `;
    expect(await liveCount()).toBe(count);
    return fillerIds;
  }

  return {
    sql,
    repository,
    madeIds,
    deleteMade,
    liveCount,
    fillLibraryTo,
  };
}
