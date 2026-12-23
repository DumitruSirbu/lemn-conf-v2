import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { FakeDatabaseError } from "../src/fake-provisioning-database.js";
import { settledOutcomeOf } from "../src/provisioning-store.js";
import type {
  ProvisioningOutcome,
  SignUpState,
} from "../src/provisioning-store.js";
import type { NewSignUp } from "../src/provisioning-sign-up-store.js";
import { provisioningRequestOf } from "./support/provisioning-contract.js";
import { grantsOfDecisionTwo } from "./support/qa-m23-w4-early-support.js";
import {
  ShapedFailureDatabase,
  tokenHashOf,
  worldWith,
} from "./support/qa-m23-w4-early2-support.js";
import type { FailureShape } from "./support/qa-m23-w4-early2-support.js";

/**
 * M23 W4 early stores, adversarial: decision 4's table as a pure function, the settlement after every shape of failure
 * the fake database can be made to give, and what two visitors who want one name learn and can do to each other.
 */
const APEX = "tenants.example.test";
let sequence = 0;

function signUp(slug: string, overrides: Partial<NewSignUp> = {}): NewSignUp {
  sequence += 1;
  const tag = String(sequence).padStart(6, "0");
  return {
    id: `qa2SignUp${tag}`.padEnd(21, "0").slice(0, 21),
    tokenHash: tokenHashOf(`qa2-token-${tag}`),
    slug,
    displayName: `Display ${slug}`,
    email: "owner@qa2.example.test",
    emailNormalForm: "owner@qa2.example.test",
    locales: ["ro", "ru"],
    defaultLocale: "ro",
    consentVersion: "1.0",
    ...overrides,
  };
}

describe("decision 4's table as a pure function", () => {
  it("answers each state of the row, and nothing else is asked of it: it takes no error, no code and no constraint name", () => {
    expect(settledOutcomeOf.length).toBe(2);
    const answers: readonly (readonly [SignUpState, ProvisioningOutcome])[] = [
      [{ kind: "absent" }, { kind: "link-expired" }],
      [{ kind: "expired" }, { kind: "link-expired" }],
      [
        { kind: "consumed", slug: "acme", defaultLocale: "ru" },
        { kind: "go-to-login", host: `acme.${APEX}`, locale: "ru" },
      ],
      [
        {
          kind: "live",
          slug: "acme",
          email: "owner@acme.example.test",
          displayName: "Acme",
          nameExistsInDirectory: true,
        },
        { kind: "address-taken" },
      ],
      [
        {
          kind: "live",
          slug: "acme",
          email: "owner@acme.example.test",
          displayName: "Acme",
          nameExistsInDirectory: false,
        },
        { kind: "try-again" },
      ],
    ];

    for (const [state, expected] of answers) {
      expect(settledOutcomeOf(state, APEX)).toEqual(expected);
    }
  });

  it("never says 'taken' for a consumed row and never says 'try again' for one that is not live, for any slug, locale and apex", () => {
    fc.assert(
      fc.property(
        fc.string({ unit: "binary", maxLength: 40 }),
        fc.string({ unit: "binary", maxLength: 10 }),
        fc.string({ unit: "binary", maxLength: 40 }),
        (slug, defaultLocale, apex) => {
          const consumed = settledOutcomeOf(
            { kind: "consumed", slug, defaultLocale },
            apex,
          );

          expect(consumed).toEqual({
            kind: "go-to-login",
            host: `${slug}.${apex}`,
            locale: defaultLocale,
          });
          for (const dead of [
            { kind: "absent" },
            { kind: "expired" },
          ] as const) {
            expect(settledOutcomeOf(dead, apex)).toEqual({
              kind: "link-expired",
            });
          }
          expect(
            settledOutcomeOf(
              {
                kind: "live",
                slug,
                email: "owner@acme.example.test",
                displayName: "Acme",
                nameExistsInDirectory: false,
              },
              apex,
            ).kind,
          ).toBe("try-again");
        },
      ),
      { numRuns: 300 },
    );
  });
});

const SHAPES: readonly (readonly [string, FailureShape])[] = [
  [
    "a guard abort",
    () =>
      new FakeDatabaseError(
        "zero raised to a negative power is undefined",
        "2201F",
      ),
  ],
  [
    "a unique violation that names the organizations slug",
    () =>
      new FakeDatabaseError(
        "duplicate key",
        "23505",
        "organizations_slug_is_unique",
      ),
  ],
  [
    "a unique violation that names the sign-ups slug index",
    () =>
      new FakeDatabaseError(
        "duplicate key",
        "23505",
        "organization_signups_slug_unique",
      ),
  ],
  [
    "a unique violation that names a host",
    () =>
      new FakeDatabaseError(
        "duplicate key",
        "23505",
        "organization_domains_pkey",
      ),
  ],
  [
    "a serialization failure",
    () => new FakeDatabaseError("could not serialize", "40001"),
  ],
  [
    "a statement timeout",
    () => new FakeDatabaseError("canceling statement", "57014"),
  ],
  ["a dropped connection", () => new FakeDatabaseError("fetch failed")],
  [
    "a plain error whose message looks like a violation",
    () =>
      new Error(
        'duplicate key value violates unique constraint "organizations_slug_key"',
      ),
  ],
  [
    "an object with a code",
    () => ({ code: "23505", constraint: "organizations_slug_key" }),
  ],
  ["a string", () => "boom"],
  ["nothing at all", () => undefined],
];

type Scenario = "live" | "taken" | "consumed" | "expired";

const EXPECTED_AFTER_FAILURE: Record<Scenario, ProvisioningOutcome["kind"]> = {
  live: "try-again",
  taken: "address-taken",
  consumed: "go-to-login",
  expired: "link-expired",
};

async function worldFor(scenario: Scenario) {
  const world = await worldWith({
    makeDatabase: (clock) => new ShapedFailureDatabase(clock),
  });
  const database = world.database as ShapedFailureDatabase;
  const slug = world.freshName("settle");
  const row = signUp(slug);
  await world.signUps.holdName(row);
  if (scenario === "taken") await world.plantOrganization(slug);
  if (scenario === "consumed") {
    expect(
      (
        await world.provisioning.provisionOrganization(
          provisioningRequestOf(row.tokenHash),
        )
      ).kind,
    ).toBe("go-to-login");
  }
  if (scenario === "expired") await world.advanceTimeMs(24 * 3_600_000);
  return { world, database, row, slug };
}

describe("the settlement after a failure of any shape, at any statement, from any state of the link", () => {
  it.each(["live", "taken", "consumed", "expired"] as const)(
    "a %s link is told the same thing whichever of eleven failures, at whichever of thirteen statements, came first",
    async (scenario) => {
      const statements = (await worldWith()).statementsPerBatch;

      for (const [shapeName, shape] of SHAPES) {
        for (let index = 0; index < statements; index += 1) {
          const { world, database, row } = await worldFor(scenario);
          const before = await world.organizationIds();
          database.failWithShapeAt(index, shape);

          const outcome = await world.provisioning.provisionOrganization(
            provisioningRequestOf(row.tokenHash),
          );

          expect(outcome.kind, `${shapeName} at ${String(index)}`).toBe(
            EXPECTED_AFTER_FAILURE[scenario],
          );
          expect(
            await world.organizationIds(),
            `${shapeName} at ${String(index)}`,
          ).toEqual(before);
        }
      }
    },
  );

  it("is 'taken' for no link whose own commit made the name: a lost reply, a lost reply and a replay, and a lost reply with another visitor holding the name", async () => {
    const world = await worldWith();
    const slug = world.freshName("lost");
    const mine = signUp(slug, { defaultLocale: "ru", locales: ["ru"] });
    await world.signUps.holdName(mine);
    await world.dropNextReply();

    const first = await world.provisioning.provisionOrganization(
      provisioningRequestOf(mine.tokenHash),
    );
    const replay = await world.provisioning.provisionOrganization(
      provisioningRequestOf(mine.tokenHash),
    );
    const other = signUp(slug);
    await world.signUps.holdName(other);

    expect(first).toEqual({
      kind: "go-to-login",
      host: `${slug}.${world.tenantApex}`,
      locale: "ru",
    });
    expect(replay).toEqual(first);
    expect(
      await world.provisioning.provisionOrganization(
        provisioningRequestOf(mine.tokenHash),
      ),
    ).toEqual(first);
    expect(
      await world.provisioning.provisionOrganization(
        provisioningRequestOf(other.tokenHash),
      ),
    ).toEqual({ kind: "address-taken" });
  });

  it("answers a replay of a consumed link with the redirect for as long as the row is kept, past its day and past the prune of what is only expired", async () => {
    const world = await worldWith();
    const mine = signUp(world.freshName("replay"));
    await world.signUps.holdName(mine);
    await world.provisioning.provisionOrganization(
      provisioningRequestOf(mine.tokenHash),
    );

    for (const hours of [1, 24, 24 * 5]) {
      await world.advanceTimeMs(hours * 3_600_000);
      await world.signUps.pruneExpired();
      expect(
        (
          await world.provisioning.provisionOrganization(
            provisioningRequestOf(mine.tokenHash),
          )
        ).kind,
      ).toBe("go-to-login");
    }
    await world.advanceTimeMs(3 * 24 * 3_600_000);
    await world.signUps.pruneExpired();
    expect(
      await world.provisioning.provisionOrganization(
        provisioningRequestOf(mine.tokenHash),
      ),
    ).toEqual({ kind: "link-expired" });
  });
});

describe("two visitors who want one name", () => {
  it("the second is told it is held and nothing else, and the first's row is as it was", async () => {
    const world = await worldWith();
    const slug = world.freshName("both");
    const first = signUp(slug);
    const second = signUp(slug, { email: "intruder@qa2.example.test" });
    await world.signUps.holdName(first);
    const before = await world.signUpOf(first.tokenHash);

    expect(await world.signUps.holdName(second)).toBe("already-held");

    expect(await world.signUpOf(first.tokenHash)).toEqual(before);
    expect(await world.signUpOf(second.tokenHash)).toBeUndefined();
    expect(await world.signUpRowsOfSlug(slug)).toBe(1);
    expect(await world.signUps.pruneExpired()).toBe(0);
    expect(await world.signUps.holdName(second)).toBe("already-held");
    expect(await world.signUpRowsOfSlug(slug)).toBe(1);
  });

  it("an expired hold is taken over by the next visitor, and the first visitor's old link then finds nothing and does no harm to the second", async () => {
    const world = await worldWith();
    const slug = world.freshName("takeover");
    const first = signUp(slug);
    const second = signUp(slug);
    await world.signUps.holdName(first);
    await world.advanceTimeMs(24 * 3_600_000);

    expect(await world.signUps.holdName(second)).toBe("held");

    expect(
      await world.provisioning.provisionOrganization(
        provisioningRequestOf(first.tokenHash),
      ),
    ).toEqual({ kind: "link-expired" });
    expect(await world.signUpOf(second.tokenHash)).toMatchObject({
      isConsumed: false,
      holdsEmail: true,
    });
    expect(
      await world.provisioning.provisionOrganization(
        provisioningRequestOf(second.tokenHash),
      ),
    ).toMatchObject({ kind: "go-to-login" });
  });

  it("a name whose organization exists is still held by a visitor, for a day, and is only refused when the link is followed: nothing in the hold looks at the directory", async () => {
    const world = await worldWith();
    const slug = world.freshName("existing");
    await world.plantOrganization(slug);
    const squatter = signUp(slug);

    expect(await world.signUps.holdName(squatter)).toBe("held");
    expect(
      await world.provisioning.provisionOrganization(
        provisioningRequestOf(squatter.tokenHash),
      ),
    ).toEqual({ kind: "address-taken" });
    expect(await world.signUpOf(squatter.tokenHash)).toMatchObject({
      isConsumed: false,
      holdsEmail: true,
    });
  });

  it("a name whose organization was made from a consumed sign-up can be held again by another visitor, who is told 'taken' when they follow the link", async () => {
    const world = await worldWith();
    const slug = world.freshName("reheld");
    const first = signUp(slug);
    await world.signUps.holdName(first);
    await world.provisioning.provisionOrganization(
      provisioningRequestOf(first.tokenHash),
    );
    const second = signUp(slug);

    expect(await world.signUps.holdName(second)).toBe("held");
    expect(
      await world.provisioning.provisionOrganization(
        provisioningRequestOf(second.tokenHash),
      ),
    ).toEqual({ kind: "address-taken" });
    expect(
      await world.provisioning.provisionOrganization(
        provisioningRequestOf(first.tokenHash),
      ),
    ).toMatchObject({ kind: "go-to-login" });
  });

  it("cannot tell its own hold from another's after a lost reply: the same row sent again answers 'already-held' exactly as another visitor's would", async () => {
    const world = await worldWith();
    const slug = world.freshName("losthold");
    const mine = signUp(slug);
    expect(await world.signUps.holdName(mine)).toBe("held");

    const again = await world.signUps.holdName(mine);
    const another = await world.signUps.holdName(signUp(slug));

    expect(again).toBe("already-held");
    expect(another).toBe(again);
  });
});

describe("what the provisioning role can read, against what the fake settlement reads", () => {
  it("is not the organizations' slug nor any column of the hosts: decision 2 grants the role `SELECT (id, created_at)` on organizations and nothing on organization_domains, while the settlement's 'the name exists' needs both", () => {
    const grants = grantsOfDecisionTwo();

    expect(grants.get("organizations")?.get("SELECT")).toEqual([
      "id",
      "created_at",
    ]);
    expect(grants.get("organization_domains")?.has("SELECT")).toBe(false);
  });
});
