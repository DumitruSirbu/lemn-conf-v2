/**
 * The two states of the application role's table privileges on `public.presets`: no schema change marks the owner's
 * runbook-only `DELETE` grant, so the privilege test reads the state from the catalog and accepts these two only.
 */
export type PresetsDeleteGrantState = "not-granted" | "granted";

const PRIVILEGES_OF_THE_STATE: Readonly<
  Record<PresetsDeleteGrantState, readonly string[]>
> = {
  "not-granted": ["SELECT"],
  granted: ["DELETE", "SELECT"],
};

/** Why the arm that plans the delete statement as the role skips where the grant is not issued. */
export const DELETE_NOT_GRANTED_SKIP_REASON =
  "DELETE on public.presets is not granted on this database (runbook: Granting DELETE on presets)";

/**
 * The state the table-level privileges the role holds on `presets` are in: exactly `SELECT` is `not-granted`, exactly
 * `DELETE` and `SELECT` is `granted`, in any order. Throws for anything else (nothing held, `DELETE` without `SELECT`,
 * any `TRUNCATE`, `REFERENCES`, `TRIGGER`, `UPDATE`, `INSERT` or `MAINTAIN` at table level), naming what was held, so the
 * privilege test is red on a grant that is wider or narrower than the runbook's.
 */
export function presetsDeleteGrantStateOf(
  held: readonly string[],
): PresetsDeleteGrantState {
  const heldSorted = [...held].sort();
  for (const state of ["not-granted", "granted"] as const) {
    if (isSameList(heldSorted, PRIVILEGES_OF_THE_STATE[state])) return state;
  }
  throw new Error(
    `the table privileges held on public.presets are [${heldSorted.join(", ")}], which is neither exactly SELECT (DELETE not granted) nor exactly DELETE, SELECT (granted)`,
  );
}

function isSameList(
  left: readonly string[],
  right: readonly string[],
): boolean {
  return (
    left.length === right.length &&
    left.every((privilege, index) => privilege === right[index])
  );
}
