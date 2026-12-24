import type {
  PresetBackupRow,
  PresetRowSource,
} from "../../src/preset-row-source.js";

/**
 * The walk of the presets backup, drained into one array: one bounded page at a time, resuming from the last `id`, the
 * way the job's export does. For tests only: the production backup never holds every row at once.
 */
export async function readAllPresetRows(
  source: PresetRowSource,
  pageSize: number,
): Promise<PresetBackupRow[]> {
  const rows: PresetBackupRow[] = [];
  let afterId: string | undefined;

  for (;;) {
    const page = await source.fetchPresetPage(
      afterId === undefined ? { pageSize } : { afterId, pageSize },
    );
    rows.push(...page);
    if (page.length < pageSize) return rows;
    afterId = page.at(-1)?.id;
  }
}
