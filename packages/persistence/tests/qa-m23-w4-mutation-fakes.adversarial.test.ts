import { describe, expect, it } from "vitest";

import {
  FakeDatabaseError,
  FakeProvisioningDatabase,
} from "../src/fake-provisioning-database.js";
import { FakeProvisioningStore } from "../src/fake-provisioning-store.js";
import { SignUpStoreError } from "../src/provisioning-sign-up-store.js";
import type { NewSignUp } from "../src/provisioning-sign-up-store.js";
import {
  CONSUMED_SIGN_UP_KEPT_HOURS,
  SIGN_UP_LIFETIME_HOURS,
} from "../src/provisioning-sign-up-store.js";
import {
  PASSWORD_HASH,
  provisioningRequestOf,
} from "./support/provisioning-contract.js";
import { fakeProvisioningWorld } from "./support/fake-provisioning-world.js";
import type { FakeWorld } from "./support/fake-provisioning-world.js";
import { tokenHashOf } from "./support/qa-m23-w4-early2-support.js";

/**
 * Mutation holes of the W4 early sweep, in the fakes the contract runs on. The fakes stand in for a database that does
 * not exist yet, so a lenient fake is a contract that proves nothing: each case here is a planted fault the whole
 * suite let through. They are judged at the instants and in the worlds where the fault shows (a boundary to the
 * millisecond, a platform host on another domain, an organization whose host is not its slug's).
 */

const HOUR_MS = 3_600_000;
let sequence = 0;

function signUpOf(slug: string, overrides: Partial<NewSignUp> = {}): NewSignUp {
  sequence += 1;
  const tag = String(sequence).padStart(4, "0");
  return {
    id: `mutationSignUp${tag}`.padEnd(21, "0").slice(0, 21),
    tokenHash: tokenHashOf(`mutation-hole-${tag}`),
    slug,
    displayName: `Display ${slug}`,
    email: "owner@acme.example.test",
    emailNormalForm: "owner@acme.example.test",
    locales: ["ro", "ru"],
    defaultLocale: "ro",
    ...overrides,
  };
}

async function worldWithPlatformHost(
  platformSignUpHost: string,
): Promise<FakeWorld> {
  return fakeProvisioningWorld({
    makeStore: (database, options) =>
      new FakeProvisioningStore(database, { ...options, platformSignUpHost }),
  });
}

describe("only the platform's own sign-up host is refused to an organization", () => {
  it("provisions a slug whose host merely ends with the sign-up host's name", async () => {
    const world = await fakeProvisioningWorld();
    const row = signUpOf(
      `x${world.platformSignUpHost.split(".")[0] ?? "join"}`,
    );
    await world.signUps.holdName(row);

    const outcome = await world.provisioning.provisionOrganization(
      provisioningRequestOf(row.tokenHash),
    );

    expect(outcome).toEqual({
      kind: "go-to-login",
      host: `${row.slug}.${world.tenantApex}`,
      locale: "ro",
    });
  });

  it("provisions the slug that is the sign-up host's first label when the sign-up host is on another domain", async () => {
    const world = await worldWithPlatformHost("join.example.test");
    const row = signUpOf("join");
    await world.signUps.holdName(row);

    const outcome = await world.provisioning.provisionOrganization(
      provisioningRequestOf(row.tokenHash),
    );

    expect(outcome).toEqual({
      kind: "go-to-login",
      host: `join.${world.tenantApex}`,
      locale: "ro",
    });
  });

  it("still refuses the slug whose host is exactly the sign-up host, and creates nothing", async () => {
    const world = await fakeProvisioningWorld();
    const row = signUpOf(world.platformSignUpHost.split(".")[0] ?? "join");
    await world.signUps.holdName(row);

    const outcome = await world.provisioning.provisionOrganization(
      provisioningRequestOf(row.tokenHash),
    );

    expect(outcome).toEqual({ kind: "address-taken" });
    expect(await world.organizationIds()).toEqual([]);
  });
});

describe("what a provisioned organization is made of", () => {
  it("gives the administrator an id of its own, makes it the version's publisher, and bases the draft on the version", async () => {
    const world = await fakeProvisioningWorld();
    const row = signUpOf(world.freshName("made"));
    await world.signUps.holdName(row);
    await world.provisioning.provisionOrganization(
      provisioningRequestOf(row.tokenHash),
    );

    const [organizationId] = await world.organizationIds();
    const rows = await world.rowsOf(organizationId ?? -1);
    const administrator = rows["accounts"]?.[0];
    const version = rows["price_book_versions"]?.[0];
    const draft = rows["price_book_draft"]?.[0];

    expect(administrator?.["id"]).not.toBe(version?.["id"]);
    expect(version?.["published_by_account_id"]).toBe(administrator?.["id"]);
    expect(draft?.["base_version_id"]).toBe(version?.["id"]);
  });

  it("answers `address-taken` to a name an organization holds under another host label", async () => {
    const world = await fakeProvisioningWorld();
    const slug = world.freshName("held");
    await world.plantOrganization(slug, { hostLabel: "some-other-label" });
    const row = signUpOf(slug);
    await world.signUps.holdName(row);

    const outcome = await world.provisioning.provisionOrganization(
      provisioningRequestOf(row.tokenHash),
    );

    expect(outcome).toEqual({ kind: "address-taken" });
  });

  it("keeps the languages the sign-up was held with, whatever the caller does with its array afterwards", async () => {
    const world = await fakeProvisioningWorld();
    const locales = ["ro", "ru"];
    const row = signUpOf(world.freshName("alias"), { locales });
    await world.signUps.holdName(row);
    locales.push("xx");

    await world.provisioning.provisionOrganization(
      provisioningRequestOf(row.tokenHash),
    );

    const [organizationId] = await world.organizationIds();
    const settings = (await world.rowsOf(organizationId ?? -1))[
      "organization_settings"
    ]?.[0];
    expect(settings?.["locales"]).toEqual(["ro", "ru"]);
  });
});

describe("a provisioned organization carries each field of its sign-up in the column that is its own", () => {
  it("copies the name, the address and its normal form, the languages and the default from the sign-up, the hash and the consent version from the call, each where it belongs", async () => {
    const world = await fakeProvisioningWorld();
    const row = signUpOf(world.freshName("columns"), {
      displayName: "Display Name Of The Row",
      email: "Mixed.Case@Example.Test",
      emailNormalForm: "mixed.case@example.test",
      locales: ["ro", "ru"],
      defaultLocale: "ru",
    });
    await world.signUps.holdName(row);

    const outcome = await world.provisioning.provisionOrganization(
      provisioningRequestOf(row.tokenHash, PASSWORD_HASH, "2.3"),
    );
    const [organizationId] = await world.organizationIds();
    const rows = await world.rowsOf(organizationId ?? -1);

    expect(outcome).toEqual({
      kind: "go-to-login",
      host: `${row.slug}.${world.tenantApex}`,
      locale: "ru",
    });
    expect(rows["organizations"]?.[0]).toMatchObject({
      slug: row.slug,
      display_name: "Display Name Of The Row",
    });
    expect(rows["organization_domains"]?.[0]).toMatchObject({
      host: `${row.slug}.${world.tenantApex}`,
    });
    expect(rows["accounts"]?.[0]).toMatchObject({
      email: "Mixed.Case@Example.Test",
      email_normal_form: "mixed.case@example.test",
      password_hash: PASSWORD_HASH,
      locale: "ru",
      privacy_notice_version: "2.3",
    });
    expect(rows["organization_settings"]?.[0]).toMatchObject({
      locales: ["ro", "ru"],
      default_locale: "ru",
      display_name: "Display Name Of The Row",
      notification_address: "Mixed.Case@Example.Test",
    });
  });
});

describe("the clock's edges, to the millisecond", () => {
  it("frees a name at the very instant its day ends, and keeps one row of the slug", async () => {
    const world = await fakeProvisioningWorld();
    const slug = world.freshName("edge");
    await world.signUps.holdName(signUpOf(slug));

    await world.advanceTimeMs(SIGN_UP_LIFETIME_HOURS * HOUR_MS - 1);
    expect(await world.signUps.holdName(signUpOf(slug))).toBe("already-held");
    await world.advanceTimeMs(1);
    expect(await world.signUps.isNameHeld(slug)).toBe(false);
    expect(await world.signUps.holdName(signUpOf(slug))).toBe("held");

    expect(await world.signUpRowsOfSlug(slug)).toBe(1);
  });

  it("leaves the consumed row of a slug alone when the name is held again after its day, so an old link still leads to the login", async () => {
    const world = await fakeProvisioningWorld();
    const slug = world.freshName("kept");
    const first = signUpOf(slug);
    await world.signUps.holdName(first);
    await world.provisioning.provisionOrganization(
      provisioningRequestOf(first.tokenHash),
    );

    await world.advanceTimeMs((SIGN_UP_LIFETIME_HOURS + 1) * HOUR_MS);
    expect(await world.signUps.holdName(signUpOf(slug))).toBe("held");

    expect(await world.signUpRowsOfSlug(slug)).toBe(2);
    expect(
      await world.provisioning.provisionOrganization(
        provisioningRequestOf(first.tokenHash),
      ),
    ).toMatchObject({
      kind: "go-to-login",
    });
  });

  it("prunes a consumed row at exactly its seventh day and not a millisecond before, and counts it once", async () => {
    const world = await fakeProvisioningWorld();
    const row = signUpOf(world.freshName("prune"));
    await world.signUps.holdName(row);
    await world.provisioning.provisionOrganization(
      provisioningRequestOf(row.tokenHash),
    );

    await world.advanceTimeMs(CONSUMED_SIGN_UP_KEPT_HOURS * HOUR_MS - 1);
    expect(await world.signUps.pruneExpired()).toBe(0);
    expect(await world.signUpOf(row.tokenHash)).toBeDefined();
    await world.advanceTimeMs(1);
    expect(await world.signUps.pruneExpired()).toBe(1);
    expect(await world.signUpOf(row.tokenHash)).toBeUndefined();
  });

  it("counts every row it deletes, one for each", async () => {
    const world = await fakeProvisioningWorld();
    for (const base of ["first", "second", "third"]) {
      await world.signUps.holdName(signUpOf(world.freshName(base)));
    }

    await world.advanceTimeMs(SIGN_UP_LIFETIME_HOURS * HOUR_MS);

    expect(await world.signUps.pruneExpired()).toBe(3);
    expect(await world.signUps.pruneExpired()).toBe(0);
  });
});

describe("a refused hold says what it was doing and nothing of the row", () => {
  it("is a sign-up store error with the fixed text", async () => {
    const world = await fakeProvisioningWorld();
    const secret = "secret-of-a-row-that-the-rules-refuse";
    const refused = signUpOf(world.freshName("refused"), {
      tokenHash: secret,
    });

    const failure = await world.signUps
      .holdName(refused)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(SignUpStoreError);
    expect((failure as SignUpStoreError).message).toBe(
      "The sign-up store could not hold a name.",
    );
    expect((failure as SignUpStoreError).operation).toBe("hold a name");
    expect((failure as Error).message).not.toContain(secret);
  });
});

describe("the fake database gives what a real one does", () => {
  it("draws organization numbers from 3, because a real database holds the first shop and the fallback below", () => {
    const database = new FakeProvisioningDatabase(() => 0);

    expect([
      database.allocateOrganizationId(),
      database.allocateOrganizationId(),
    ]).toEqual([3, 4]);
  });

  it("drops one reply and the next batch's is delivered", () => {
    const database = new FakeProvisioningDatabase(() => 0);

    database.dropNextReply();

    expect([database.takeDroppedReply(), database.takeDroppedReply()]).toEqual([
      true,
      false,
    ]);
  });

  it("runs the action arranged between the settlement's reads once, and then none", async () => {
    const database = new FakeProvisioningDatabase(() => 0);
    let runs = 0;
    database.interleaveBetweenSettlementReads(() => {
      runs += 1;
      return Promise.resolve();
    });

    await database.runInterleavedAction();
    await database.runInterleavedAction();

    expect(runs).toBe(1);
  });

  it.each([
    ["guard-abort", "2201F"],
    ["unique-violation", "23505"],
    ["network", undefined],
  ] as const)(
    "raises a %s with the code a driver reports, once",
    (kind, code) => {
      const database = new FakeProvisioningDatabase(() => 0);
      database.failAtStatement(4, kind);

      expect(() => {
        database.raiseIfFailureIsPlannedAt(3);
      }).not.toThrow();
      const failure = (() => {
        try {
          database.raiseIfFailureIsPlannedAt(4);
        } catch (error) {
          return error;
        }
        return undefined;
      })();

      expect(failure).toBeInstanceOf(FakeDatabaseError);
      expect((failure as FakeDatabaseError).code).toBe(code);
      expect(() => {
        database.raiseIfFailureIsPlannedAt(4);
      }).not.toThrow();
    },
  );
});
