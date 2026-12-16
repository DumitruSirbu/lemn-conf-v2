// M18 W9 D10: the plants accept ordinals up to 28 (two-digit day keys and references) and stay byte-identical for
// ordinals 1 to 9. Offline: no statement is sent anywhere.
import { describe, expect, it } from "vitest";

import { LEMNARIA_ORGANIZATION } from "./support/lemnaria-organization.js";
import {
  MAX_PLANT_ORDINAL,
  plantStatementsFor,
} from "./support/m18-rehearsal-plants.js";
import type {
  PlantedOrganization,
  PlantedOrganizations,
} from "./support/m18-rehearsal-plants.js";
import { legacyPlantStatementsFor } from "./support/m18-rehearsal-plants-before-d10.js";

const FIRST_TEST_ID = 3;
const FIRST_SINGLE_DIGIT = 1;
const LAST_SINGLE_DIGIT = 9;
const FIRST_TWO_DIGITS = 10;
const REFERENCE_SHAPE = /^[0-9A-Z-]{6,32}$/;
const DAY_KEY_SHAPE = /^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;
const ID_SHAPE = /^[A-Za-z0-9_-]{21}$/;

const LEMNARIA: PlantedOrganization = { id: LEMNARIA_ORGANIZATION, ordinal: 1 };
const ALL: PlantedOrganizations = {
  lemnaria: LEMNARIA,
  a: { id: FIRST_TEST_ID, ordinal: 2 },
  b: { id: FIRST_TEST_ID + 1, ordinal: 3 },
};

function organizationOf(ordinal: number): PlantedOrganization {
  return ordinal === LEMNARIA.ordinal
    ? LEMNARIA
    : { id: FIRST_TEST_ID + ordinal, ordinal };
}

function ordinalsFrom(first: number, last: number): number[] {
  return Array.from({ length: last - first + 1 }, (_, index) => first + index);
}

/** Every literal of one of the kinds that must differ between organizations, as the statements spell them. */
function keyLiteralsOf(statements: readonly string[]): Map<string, string[]> {
  const kinds: Record<string, RegExp> = {
    id: /'(rh\d+[A-Za-z0-9_]*)'/g,
    hash: /'([0-9a-f]{64})'/g,
    email: /'(rh\d+@example\.test)'/g,
    requestId: /'(rehearsal-request-\d+)'/g,
    reference: /'(REH-[0-9]+)'/g,
    dayKey: /'(2026-12-\d+)'/g,
  };
  const text = statements.join("\n");
  return new Map(
    Object.entries(kinds).map(([kind, pattern]) => [
      kind,
      [...text.matchAll(pattern)].map((match) => match[1] ?? ""),
    ]),
  );
}

describe("the rehearsal plants, widened to ordinals up to 28 (D10)", () => {
  it.each(ordinalsFrom(FIRST_SINGLE_DIGIT, LAST_SINGLE_DIGIT))(
    "ordinal %i: every statement is byte-identical to the single-digit formula it replaced",
    (ordinal) => {
      const organization = organizationOf(ordinal);

      const widened = plantStatementsFor(organization, ALL);
      const legacy = legacyPlantStatementsFor(organization, ALL);

      expect(legacy.length).toBeGreaterThan(20);
      expect(widened).toEqual(legacy);
    },
  );

  it("ordinal 10 is where the two formulas part: the comparison above is not one that every ordinal passes", () => {
    const organization = organizationOf(FIRST_TWO_DIGITS);

    expect(plantStatementsFor(organization, ALL)).not.toEqual(
      legacyPlantStatementsFor(organization, ALL),
    );
  });

  it.each(ordinalsFrom(FIRST_TWO_DIGITS, MAX_PLANT_ORDINAL))(
    "ordinal %i: the day key and the reference pass the checks of 0027 and 0008, and the ids keep their shape",
    (ordinal) => {
      const literals = keyLiteralsOf(
        plantStatementsFor(organizationOf(ordinal), ALL),
      );
      const day = `2026-12-${String(ordinal)}`;

      expect(literals.get("dayKey")).toEqual([day, day]);
      expect(day).toMatch(DAY_KEY_SHAPE);
      expect(literals.get("reference")).toEqual([`REH-000${String(ordinal)}`]);
      expect(literals.get("reference")?.[0]).toMatch(REFERENCE_SHAPE);
      for (const id of literals.get("id") ?? []) {
        expect(id).toMatch(ID_SHAPE);
      }
    },
  );

  it("every key the plants generate (ids, hashes, e-mails, request ids, references, day keys) is distinct across ordinals 1 to 28", () => {
    const owner = new Map<string, number>();
    const collisions: string[] = [];
    let ordinalsChecked = 0;

    for (const ordinal of ordinalsFrom(1, MAX_PLANT_ORDINAL)) {
      const literals = keyLiteralsOf(
        plantStatementsFor(organizationOf(ordinal), ALL),
      );
      let found = 0;
      for (const [kind, values] of literals) {
        expect(
          values.length,
          `ordinal ${String(ordinal)}, ${kind}`,
        ).toBeGreaterThan(0);
        for (const value of new Set(values)) {
          found += 1;
          const previous = owner.get(`${kind}:${value}`);
          if (previous !== undefined && previous !== ordinal) {
            collisions.push(
              `${kind} ${value}: ordinals ${String(previous)} and ${String(ordinal)}`,
            );
          }
          owner.set(`${kind}:${value}`, ordinal);
        }
      }
      expect(found).toBeGreaterThan(15);
      ordinalsChecked += 1;
    }

    expect(collisions).toEqual([]);
    expect(ordinalsChecked).toBe(MAX_PLANT_ORDINAL);
  });

  it.each([0, -1, MAX_PLANT_ORDINAL + 1, 100, 1.5, Number.NaN])(
    "ordinal %s is refused before any statement is built",
    (ordinal) => {
      expect(() =>
        plantStatementsFor({ id: FIRST_TEST_ID, ordinal }, ALL),
      ).toThrow(/whole number from 1 to 28/);
    },
  );
});
