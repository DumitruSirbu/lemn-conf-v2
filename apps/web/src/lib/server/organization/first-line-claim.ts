/**
 * Records that `key` has been written for `scope` in `written`, and says whether that was the first time. `scope` is an
 * organization's id, or a name for a line that is about no organization. Each module owns its set, so two modules' keys
 * never meet; the scope leads the entry, so one organization's first line never hides another's.
 *
 * Imports nothing: `proxy.ts` reaches no type of the persistence package, so this stays free of the line types that
 * name one (`log-organization.ts`, which re-exports it for every other module).
 */
export function claimFirstLine(
  written: Set<string>,
  scope: string | number,
  key: string,
): boolean {
  const entry = `${String(scope)}/${key}`;
  if (written.has(entry)) return false;
  written.add(entry);
  return true;
}
