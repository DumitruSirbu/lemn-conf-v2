import type {
  FakeProvisioningDatabase,
  FakeSignUpRow,
} from "@lemnaria/persistence";

export const HOUR_MS = 3_600_000;

/** What a sign-up row holds that must never leave the process: each is a marker a test searches for in an answer. */
export const PERSONAL_VALUES = {
  email: "marker.visitor@personal-marker.example",
  slug: "marker-slug-4471",
  displayName: "Marker Company 4471 SRL",
  tokenHash: "marker-token-hash-4471",
} as const;

export interface PlantedRowTimes {
  readonly expiresAtMs: number;
  readonly consumedAtMs: number | null;
}

/** Writes a row into the fake database as the owner would see it, personal data included, with the given times. */
export function plantSignUpRow(
  database: FakeProvisioningDatabase,
  id: string,
  times: PlantedRowTimes,
): void {
  const row: FakeSignUpRow = {
    id,
    tokenHash: `${PERSONAL_VALUES.tokenHash}-${id}`,
    slug: `${PERSONAL_VALUES.slug}-${id}`,
    displayName: PERSONAL_VALUES.displayName,
    email: PERSONAL_VALUES.email,
    emailNormalForm: PERSONAL_VALUES.email,
    locales: ["ro"],
    defaultLocale: "ro",
    expiresAtMs: times.expiresAtMs,
    consumedAtMs: times.consumedAtMs,
    organizationId: times.consumedAtMs === null ? null : 3,
  };
  database.committed().signUps.set(id, row);
}

export function plantedIds(database: FakeProvisioningDatabase): string[] {
  return [...database.committed().signUps.keys()].sort();
}
