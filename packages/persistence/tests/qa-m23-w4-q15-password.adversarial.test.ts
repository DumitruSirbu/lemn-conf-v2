import { inspect } from "node:util";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  FAKE_BATCH_STATEMENTS,
  FakeProvisioningStore,
} from "../src/fake-provisioning-store.js";
import type { NewSignUp } from "../src/provisioning-sign-up-store.js";
import type { ProvisioningRequest } from "../src/provisioning-store.js";
import type { FakeWorld } from "./support/fake-provisioning-world.js";
import {
  OTHER_PASSWORD_HASH,
  PASSWORD_HASH,
  provisioningRequestOf,
} from "./support/provisioning-contract.js";
import type { FailureKind } from "./support/provisioning-contract.js";
import { tokenHashOf, worldWith } from "./support/qa-m23-w4-early2-support.js";

/**
 * ADR 0201's dated note "Q15 is ruled": the password is chosen at confirmation, so its hash is an input of the one
 * provisioning call. What the existing tests leave open, one defect each: the shape gate asked before the link's state
 * (not only for a live link), the hash found nowhere in the database but the administrator's account (rows, rolled-back
 * attempts, a row smuggled in with a stray field), no log carrying it, and two submits with different passwords
 * (around a failed batch that another call outlives, after a lost reply).
 */

const FIRST_HASH = PASSWORD_HASH;
const SECOND_HASH = OTHER_PASSWORD_HASH;
/** A version `accounts` accepts, so that a refusal in these tests is the hash's and not the version's. */
const CONSENT_VERSION = "1.0";
const FAILURE_KINDS: readonly FailureKind[] = [
  "guard-abort",
  "unique-violation",
  "network",
];
const HOUR_MS = 3_600_000;
const HOURS_A_ROW_LIVES = 24;

let sequence = 0;

function signUpOf(slug: string): NewSignUp {
  sequence += 1;
  const tag = String(sequence).padStart(5, "0");
  return {
    id: `qaQ15SignUp${tag}`.padEnd(21, "0").slice(0, 21),
    tokenHash: tokenHashOf(`q15-password-${tag}`),
    slug,
    displayName: `Display ${slug}`,
    email: "owner@q15.example.test",
    emailNormalForm: "owner@q15.example.test",
    locales: ["ro", "ru"],
    defaultLocale: "ro",
  };
}

async function heldIn(world: FakeWorld, slug: string): Promise<NewSignUp> {
  const row = signUpOf(slug);
  expect(await world.signUps.holdName(row)).toBe("held");
  return row;
}

function requestOf(row: NewSignUp, passwordHash: string): ProvisioningRequest {
  return provisioningRequestOf(row.tokenHash, passwordHash);
}

/** Every place a text occurs in a value, as a path: keys, map entries and array positions are walked. */
function pathsContaining(value: unknown, text: string, path = "$"): string[] {
  if (typeof value === "string") return value.includes(text) ? [path] : [];
  if (value instanceof Map) {
    return [...value.entries()].flatMap(([key, entry]) => [
      ...pathsContaining(String(key), text, `${path}.<key ${String(key)}>`),
      ...pathsContaining(entry, text, `${path}[${String(key)}]`),
    ]);
  }
  if (Array.isArray(value)) {
    return value.flatMap((entry, index) =>
      pathsContaining(entry, text, `${path}[${String(index)}]`),
    );
  }
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).flatMap(([key, entry]) => [
      ...pathsContaining(key, text, `${path}.<key ${key}>`),
      ...pathsContaining(entry, text, `${path}.${key}`),
    ]);
  }
  return [];
}

function signUpKeysOf(world: FakeWorld): string[] {
  return [...world.database.committed().signUps.values()].flatMap((row) =>
    Object.keys(row),
  );
}

async function accountHashesOf(world: FakeWorld): Promise<unknown[]> {
  const hashes: unknown[] = [];
  for (const id of await world.organizationIds()) {
    for (const account of (await world.rowsOf(id))["accounts"] ?? []) {
      hashes.push(account["password_hash"]);
    }
  }
  return hashes;
}

function aSecondCallOn(world: FakeWorld): FakeProvisioningStore {
  let minted = 0;
  return new FakeProvisioningStore(world.database, {
    tenantApex: world.tenantApex,
    platformSignUpHost: world.platformSignUpHost,
    mintId: () => {
      minted += 1;
      return `qaQ15Id${String(minted).padStart(14, "0")}`;
    },
  });
}

describe("the shape gate is asked before the link's state is looked at", () => {
  const REFUSED_HASHES = [
    "",
    "swordfish",
    "$2b$12$abcdefghijklmnopqrstuvABCDEFGHIJKLMNOPQRSTUVWXYZ01234",
    `${FIRST_HASH}\n`,
  ];
  type LinkState =
    | "live"
    | "consumed"
    | "expired"
    | "unknown"
    | "platform-host"
    | "name-taken";
  const STATES: readonly (readonly [LinkState, string])[] = [
    ["live", "go-to-login"],
    ["consumed", "go-to-login"],
    ["expired", "link-expired"],
    ["unknown", "link-expired"],
    ["platform-host", "address-taken"],
    ["name-taken", "address-taken"],
  ];

  async function worldInState(
    state: LinkState,
  ): Promise<{ world: FakeWorld; tokenHash: string }> {
    const world = await worldWith();
    const slug = world.freshName("gate");
    if (state === "unknown") return { world, tokenHash: tokenHashOf("nobody") };
    if (state === "platform-host") {
      const row = await heldIn(
        world,
        world.platformSignUpHost.split(".")[0] ?? "join",
      );
      return { world, tokenHash: row.tokenHash };
    }
    if (state === "name-taken") await world.plantOrganization(slug);
    const row = await heldIn(world, slug);
    if (state === "consumed") {
      await world.provisioning.provisionOrganization(
        requestOf(row, FIRST_HASH),
      );
    }
    if (state === "expired") {
      await world.advanceTimeMs(HOURS_A_ROW_LIVES * HOUR_MS);
    }
    return { world, tokenHash: row.tokenHash };
  }

  it.each(
    STATES.flatMap(([state, answer]) =>
      REFUSED_HASHES.map((hash) => [state, answer, hash] as const),
    ),
  )(
    "a %s link with a refused hash rejects, sends and changes nothing, and answers %s afterwards (hash %j)",
    async (state, answer, hash) => {
      const { world, tokenHash } = await worldInState(state);
      const stateBefore = structuredClone(world.database.committed());
      const batchesBefore = await world.batchesSent();

      const failure = await world.provisioning
        .provisionOrganization({
          tokenHash,
          passwordHash: hash,
          consentVersion: CONSENT_VERSION,
        })
        .then(
          () => undefined,
          (error: unknown) => error,
        );

      expect(failure).toBeInstanceOf(Error);
      expect(await world.batchesSent()).toBe(batchesBefore);
      expect(world.database.committed()).toEqual(stateBefore);
      const afterwards = await world.provisioning.provisionOrganization({
        tokenHash,
        passwordHash: SECOND_HASH,
        consentVersion: CONSENT_VERSION,
      });
      expect(afterwards.kind).toBe(answer);
    },
  );

  it.each([
    ["missing", undefined],
    ["null", null],
    ["a number", 42],
    ["an object", { hash: FIRST_HASH }],
  ])(
    "a request whose hash is %s is refused for a link nobody holds as for a live one",
    async (_label, passwordHash) => {
      const world = await worldWith();
      const row = await heldIn(world, world.freshName("shape"));

      for (const tokenHash of [row.tokenHash, tokenHashOf("nobody")]) {
        await expect(
          world.provisioning.provisionOrganization({
            tokenHash,
            passwordHash,
            consentVersion: CONSENT_VERSION,
          } as unknown as ProvisioningRequest),
        ).rejects.toBeInstanceOf(Error);
      }
      expect(await world.organizationIds()).toEqual([]);
    },
  );
});

describe("a hash is stored once, in the administrator's account, and nowhere else in the database", () => {
  it("is found at one place only after a commit, and the sign-up row has no field for it", async () => {
    const world = await worldWith();
    const row = await heldIn(world, world.freshName("once"));

    await world.provisioning.provisionOrganization(requestOf(row, FIRST_HASH));

    const [accountPath] = pathsContaining(
      world.database.committed(),
      FIRST_HASH,
    );
    expect(accountPath).toMatch(/\.accounts\[0\]\.password_hash$/);
    expect(
      pathsContaining(world.database.committed(), FIRST_HASH),
    ).toHaveLength(1);
    expect(signUpKeysOf(world).filter((key) => /pass|hash/i.test(key))).toEqual(
      ["tokenHash"],
    );
  });

  it("does not keep a hash that arrives on a held row through a stray field, nor copy it anywhere", async () => {
    const world = await worldWith();
    const row = {
      ...signUpOf(world.freshName("stray")),
      passwordHash: FIRST_HASH,
    };

    await world.signUps.holdName(row);
    await world.provisioning.provisionOrganization(requestOf(row, SECOND_HASH));

    expect(pathsContaining(world.database.committed(), FIRST_HASH)).toEqual([]);
    expect(signUpKeysOf(world).filter((key) => /pass/i.test(key))).toEqual([]);
    expect(await accountHashesOf(world)).toEqual([SECOND_HASH]);
  });

  it.each(
    FAILURE_KINDS.flatMap((kind) =>
      Array.from(
        { length: FAKE_BATCH_STATEMENTS.length },
        (_unused, index) => [kind, index] as const,
      ),
    ),
  )(
    "a %s at statement %i leaves no trace of the first attempt's hash, and the retry's hash is the one stored",
    async (kind, index) => {
      const world = await worldWith();
      const row = await heldIn(world, world.freshName("fail"));
      await world.failAtStatement(index, kind);

      await world.provisioning.provisionOrganization(
        requestOf(row, FIRST_HASH),
      );

      expect(pathsContaining(world.database.committed(), FIRST_HASH)).toEqual(
        [],
      );
      expect(signUpKeysOf(world).filter((key) => /pass/i.test(key))).toEqual(
        [],
      );
      const retried = await world.provisioning.provisionOrganization(
        requestOf(row, SECOND_HASH),
      );
      expect(retried.kind).toBe("go-to-login");
      expect(await accountHashesOf(world)).toEqual([SECOND_HASH]);
      expect(pathsContaining(world.database.committed(), FIRST_HASH)).toEqual(
        [],
      );
      expect(
        pathsContaining(world.database.committed(), SECOND_HASH),
      ).toHaveLength(1);
    },
  );
});

describe("a hash appears in no log", () => {
  const CONSOLE_METHODS = [
    "log",
    "info",
    "warn",
    "error",
    "debug",
    "trace",
  ] as const;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("through a commit, a refusal, a failed batch, a lost reply and a second submit", async () => {
    const spies = CONSOLE_METHODS.map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    );
    const world = await worldWith();
    const refused = `${FIRST_HASH}\n`;
    const failing = await heldIn(world, world.freshName("logfail"));
    await world.failAtStatement(1, "network");
    await world.provisioning.provisionOrganization(
      requestOf(failing, FIRST_HASH),
    );
    const lost = await heldIn(world, world.freshName("loglost"));
    await world.dropNextReply();
    await world.provisioning.provisionOrganization(requestOf(lost, FIRST_HASH));
    await world.provisioning.provisionOrganization(
      requestOf(lost, SECOND_HASH),
    );
    await world.provisioning
      .provisionOrganization(requestOf(failing, refused))
      .catch(() => undefined);
    await world.provisioning.provisionOrganization(
      requestOf(failing, SECOND_HASH),
    );
    await world.provisioning.provisionOrganization(
      requestOf(failing, FIRST_HASH),
    );

    const logged = spies.flatMap((spy) =>
      spy.mock.calls.map((call) => inspect(call, { depth: 8 })),
    );

    for (const text of logged) {
      for (const hash of [FIRST_HASH, SECOND_HASH, refused]) {
        expect(text).not.toContain(hash);
      }
    }
  });
});

describe("two submits of one link with different passwords", () => {
  it("leave the first call's own hash out when its batch failed and the other call committed before its settlement", async () => {
    const world = await worldWith();
    const row = await heldIn(world, world.freshName("race"));
    const otherCall = aSecondCallOn(world);
    await world.failAtStatement(3, "network");
    world.database.interleaveBetweenSettlementReads(async () => {
      await otherCall.provisionOrganization(requestOf(row, SECOND_HASH));
    });

    const answered = await world.provisioning.provisionOrganization(
      requestOf(row, FIRST_HASH),
    );

    expect(answered.kind).toBe("go-to-login");
    expect(await accountHashesOf(world)).toEqual([SECOND_HASH]);
    expect(pathsContaining(world.database.committed(), FIRST_HASH)).toEqual([]);
  });

  it("keep the first hash after a commit whose reply was lost, whatever the second submit carries, and make no second organization", async () => {
    const world = await worldWith();
    const row = await heldIn(world, world.freshName("lost"));
    await world.dropNextReply();

    const first = await world.provisioning.provisionOrganization(
      requestOf(row, FIRST_HASH),
    );
    const second = await world.provisioning.provisionOrganization(
      requestOf(row, SECOND_HASH),
    );

    expect(first.kind).toBe("go-to-login");
    expect(second).toEqual(first);
    expect(await world.organizationIds()).toHaveLength(1);
    expect(await accountHashesOf(world)).toEqual([FIRST_HASH]);
    expect(pathsContaining(world.database.committed(), SECOND_HASH)).toEqual(
      [],
    );
  });
});
