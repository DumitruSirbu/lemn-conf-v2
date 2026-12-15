import { expect } from "vitest";

import { rejectionOf } from "./rejection-of.js";

/** PostgreSQL's SQLSTATE for a row that names a parent the table's foreign key does not find. */
export const FOREIGN_KEY_VIOLATION = "23503";

/** PostgreSQL's SQLSTATE for a row whose unique key another row already holds. */
export const UNIQUE_VIOLATION = "23505";

/**
 * Whether an arm can hold a state the contract forbids (plan D12). The fakes model no foreign key and keep it, to pin
 * the join that must not read it; the database refuses it.
 */
export type ForbiddenState = "is-kept" | "is-refused";

/** The plant is refused with 23503, naming `constraint` and no other key. */
export async function expectPlantRefusedBy(
  plant: PromiseLike<unknown>,
  constraint: string,
): Promise<void> {
  expect(await rejectionOf(plant)).toMatchObject({
    code: FOREIGN_KEY_VIOLATION,
    constraint,
  });
}
