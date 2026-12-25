import { fc } from "@fast-check/vitest";
import {
  countedFormOfAddress,
  isCountedFormOfAddress,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { readDigester } from "@/lib/server/digest/digest-secret";
import {
  subjectOfAccountId,
  subjectOfAddress,
  subjectOfNetworkBlock,
  subjectOfStoredRequest,
  subjectOfVisitorHash,
  subjectOfWholePlatform,
  subjectOfWriteCredentialHash,
  type BucketSubject,
} from "@/lib/server/rate-limit/bucket-subject";
import { enforcePlatformCeiling } from "@/lib/server/rate-limit/enforce-platform-ceiling";
import {
  enforceRateLimit,
  RATE_LIMIT_DEADLINE_MS,
} from "@/lib/server/rate-limit/enforce-rate-limit";
import {
  ALL_LIMIT_POLICIES,
  isOwnCeiling,
  isOwnPolicy,
  MAIL_SENT_CEILING,
  PLATFORM_CEILINGS,
  SIGNUP_SUBMIT_BY_ADDRESS_CEILING,
  SIGNUP_SUBMIT_BY_BLOCK_CEILING,
  type LimitPolicy,
  type PlatformCeiling,
} from "@/lib/server/rate-limit/limit-policy";

import { CountingStore } from "../../../support/counting-store";
import {
  ACME_ORGANIZATION,
  BETA_ORGANIZATION,
  LEMNARIA_ORGANIZATION,
} from "../../../support/test-organizations";

/**
 * Adversarial QA of M23 W3 S2 (plan 4 D3 to D6, section 6 "must not", section 9 S2 rows). The author's tests hold the
 * pairs by example; this file sweeps the whole key space and every shape of look-alike, so that a route by which an
 * organization or another kind of subject splits or joins a platform bucket, or by which a ceiling and a policy
 * stand in for each other, has to be absent for every pair and not only for the ones named.
 */

const DIGESTER = readDigester({
  DIGEST_SECRET:
    "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
});
const NOON = new Date("2026-07-15T12:00:00Z");
const SEED = 20_261_223;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const A_HASH = "ab".repeat(32);
const AN_ACCOUNT_ID = "A".repeat(21);
const A_REQUEST_ID = "0".repeat(8) + "-0000-4000-8000-" + "0".repeat(12);

const SUBJECTS: readonly (readonly [string, () => BucketSubject])[] = [
  [
    "ipv4 block",
    () => subjectOfNetworkBlock({ kind: "ipv4-block", subject: "192.0.2" }),
  ],
  [
    "another ipv4 block",
    () => subjectOfNetworkBlock({ kind: "ipv4-block", subject: "198.51.100" }),
  ],
  [
    "ipv6 block",
    () =>
      subjectOfNetworkBlock({
        kind: "ipv6-block",
        subject: "2001:0db8:0000:0000",
      }),
  ],
  [
    "shared block",
    () => subjectOfNetworkBlock({ kind: "shared", subject: "" }),
  ],
  ["address", () => subjectOfAddress("a@x.md")],
  ["write credential hash", () => subjectOfWriteCredentialHash(A_HASH)],
  ["visitor hash", () => subjectOfVisitorHash(A_HASH)],
  ["stored request", () => subjectOfStoredRequest(A_REQUEST_ID)],
  ["account", () => subjectOfAccountId(AN_ACCOUNT_ID)],
  ["whole platform", () => subjectOfWholePlatform()],
];

const KINDS_OF_CEILING = {
  "network-block": ["ipv4-block", "ipv6-block", "shared"],
  address: ["address"],
  "whole-platform": ["whole-platform"],
} as const;

/** An element a test knows is there, or a failure that says it was not. */
function theOf<Item>(item: Item | undefined): Item {
  if (item === undefined)
    throw new Error("the test's fixture has no such element");
  return item;
}

function countsKind(ceiling: PlatformCeiling, subject: BucketSubject): boolean {
  return (KINDS_OF_CEILING[ceiling.countedPer] as readonly string[]).includes(
    subject.kind,
  );
}

async function keyOfCeiling(
  ceiling: PlatformCeiling,
  subject: BucketSubject,
  extra: Record<string, unknown> = {},
): Promise<string | undefined> {
  const store = new CountingStore();
  await enforcePlatformCeiling({
    subject,
    digester: DIGESTER,
    ceiling,
    store,
    instant: NOON,
    deadlineMs: RATE_LIMIT_DEADLINE_MS,
    ...extra,
  });
  return store.asked[0]?.key;
}

async function keyOfPolicy(
  organization: number,
  policy: LimitPolicy,
  subject: BucketSubject,
): Promise<string | undefined> {
  const store = new CountingStore();
  await enforceRateLimit({
    organization: organization as never,
    subject,
    digester: DIGESTER,
    policy,
    store,
    instant: NOON,
    deadlineMs: RATE_LIMIT_DEADLINE_MS,
  });
  return store.asked[0]?.key;
}

describe("S2 keys: no two buckets share a key unless they are one bucket (ADR 0197 decision 13)", () => {
  it("gives every (ceiling, subject) pair a key of its own and no ceiling's key an organization's, over every policy, organization and subject", async () => {
    const platformKeys = new Map<string, string>();
    for (const ceiling of PLATFORM_CEILINGS) {
      for (const [label, make] of SUBJECTS) {
        if (!countsKind(ceiling, make())) continue;
        const key = await keyOfCeiling(ceiling, make());
        expect(key).toMatch(SHA256_HEX);
        const pair = `${ceiling.name} / ${label}`;
        expect([pair, platformKeys.get(key ?? "")]).toEqual([pair, undefined]);
        platformKeys.set(key ?? "", pair);
      }
    }

    const organizationKeys = new Set<string>();
    for (const policy of ALL_LIMIT_POLICIES) {
      for (const organization of [
        LEMNARIA_ORGANIZATION,
        ACME_ORGANIZATION,
        BETA_ORGANIZATION,
      ]) {
        for (const [, make] of SUBJECTS) {
          const key = await keyOfPolicy(organization, policy, make());
          expect(key).toMatch(SHA256_HEX);
          organizationKeys.add(key ?? "");
        }
      }
    }

    expect(platformKeys.size).toBe(24);
    expect(organizationKeys.size).toBe(
      ALL_LIMIT_POLICIES.length * 3 * SUBJECTS.length,
    );
    expect(
      [...platformKeys.keys()].filter((key) => organizationKeys.has(key)),
    ).toEqual([]);
  });

  it("keeps a ceiling's key the same for every call of the same subject, whole platform included, and a policy's key apart for each organization", async () => {
    const [first, second] = [
      await keyOfCeiling(MAIL_SENT_CEILING, subjectOfWholePlatform()),
      await keyOfCeiling(MAIL_SENT_CEILING, subjectOfWholePlatform()),
    ];
    const subject = subjectOfWholePlatform();
    const [third, fourth] = [
      await keyOfPolicy(
        ACME_ORGANIZATION,
        theOf(ALL_LIMIT_POLICIES[0]),
        subject,
      ),
      await keyOfPolicy(
        BETA_ORGANIZATION,
        theOf(ALL_LIMIT_POLICIES[0]),
        subject,
      ),
    ];

    expect(first).toBe(second);
    expect(first).toMatch(SHA256_HEX);
    expect(third).not.toBe(fourth);
  });

  it("ignores every property a request carries beyond its six: an organization written on it changes no key and no window", async () => {
    const organizations = fc.oneof(
      fc.integer({ min: -3, max: 1_000 }),
      fc.constantFrom("3", "acme", null, undefined, {}),
    );

    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...PLATFORM_CEILINGS),
        organizations,
        organizations,
        async (ceiling, left, right) => {
          const subject = theOf(
            SUBJECTS.map(([, make]) => make()).find((candidate) =>
              countsKind(ceiling, candidate),
            ),
          );
          const [plain, withLeft, withRight] = [
            new CountingStore(),
            new CountingStore(),
            new CountingStore(),
          ];
          const base = {
            subject,
            digester: DIGESTER,
            ceiling,
            instant: NOON,
            deadlineMs: RATE_LIMIT_DEADLINE_MS,
          };

          await enforcePlatformCeiling({ ...base, store: plain });
          await enforcePlatformCeiling({
            ...base,
            store: withLeft,
            organization: left,
            organizationId: left,
          } as never);
          await enforcePlatformCeiling({
            ...base,
            store: withRight,
            organization: right,
            organizationId: right,
          } as never);

          expect(withLeft.asked).toEqual(plain.asked);
          expect(withRight.asked).toEqual(plain.asked);
          expect(plain.asked).toHaveLength(1);
        },
      ),
      { seed: SEED, numRuns: 60 },
    );
  });
});

describe("S2 subjects: only a subject a constructor made, of the kind a ceiling counts, is counted", () => {
  it("counts exactly the pairs of kind the ceiling counts, over every kind of subject there is, and asks the store for nothing else", async () => {
    let counted = 0;
    let refused = 0;

    for (const ceiling of PLATFORM_CEILINGS) {
      for (const [label, make] of SUBJECTS) {
        const store = new CountingStore();
        const decision = await enforcePlatformCeiling({
          subject: make(),
          digester: DIGESTER,
          ceiling,
          store,
          instant: NOON,
          deadlineMs: RATE_LIMIT_DEADLINE_MS,
        });

        if (countsKind(ceiling, make())) {
          expect([
            ceiling.name,
            label,
            decision.kind,
            store.asked.length,
          ]).toEqual([ceiling.name, label, "allow", 1]);
          counted += 1;
        } else {
          expect([ceiling.name, label, decision, store.asked.length]).toEqual([
            ceiling.name,
            label,
            { kind: "unavailable", cause: "judgement-failed" },
            0,
          ]);
          refused += 1;
        }
      }
    }

    expect(counted).toBe(24);
    expect(refused).toBe(PLATFORM_CEILINGS.length * SUBJECTS.length - 24);
  });

  it.each(SUBJECTS)(
    "refuses every look-alike of the %s subject: a copy, a clone, a JSON round trip, a child, a proxy, a fresh object of the same members",
    async (_label, make) => {
      const made = make();
      const lookAlikes: unknown[] = [
        { ...made },
        Object.assign({}, made),
        structuredClone({ kind: made.kind, subject: made.subject }),
        JSON.parse(JSON.stringify(made)),
        Object.create(made),
        new Proxy(made, {}),
        Object.freeze({ kind: made.kind, subject: made.subject }),
        { kind: made.kind, subject: made.subject },
        [made.kind, made.subject],
        made.subject,
        null,
      ];

      for (const lookAlike of lookAlikes) {
        for (const ceiling of PLATFORM_CEILINGS) {
          const store = new CountingStore();
          const decision = await enforcePlatformCeiling({
            subject: lookAlike as never,
            digester: DIGESTER,
            ceiling,
            store,
            instant: NOON,
            deadlineMs: RATE_LIMIT_DEADLINE_MS,
          });

          expect(decision).toEqual({
            kind: "unavailable",
            cause: "judgement-failed",
          });
          expect(store.asked).toEqual([]);
        }
      }
    },
  );

  it("cannot be moved to another bucket after it is made: a made subject refuses every write, so its text and kind stay", () => {
    for (const [, make] of SUBJECTS) {
      const made = make() as { kind: string; subject: string };

      expect(Object.isFrozen(made)).toBe(true);
      expect(() => {
        made.subject = "elsewhere";
      }).toThrow(TypeError);
      expect(() => {
        made.kind = "whole-platform";
      }).toThrow(TypeError);
      expect(() => {
        Object.defineProperty(made, "subject", { value: "elsewhere" });
      }).toThrow(TypeError);
    }
  });

  it("has no constructor that takes the platform's subject from a caller: the whole-platform subject takes no text, and no text makes another kind into it", () => {
    expect(subjectOfWholePlatform.length).toBe(0);
    expect(subjectOfWholePlatform()).toEqual(subjectOfWholePlatform());
    expect(subjectOfWholePlatform()).not.toBe(subjectOfWholePlatform());
    for (const text of ["platform", "whole-platform", "", "3", "acme"]) {
      for (const make of [
        () => subjectOfWriteCredentialHash(text),
        () => subjectOfVisitorHash(text),
        () => subjectOfAddress(text),
        () => subjectOfStoredRequest(text),
        () => subjectOfAccountId(text),
        () =>
          subjectOfNetworkBlock({
            kind: "whole-platform" as never,
            subject: text,
          }),
        () =>
          subjectOfNetworkBlock({ kind: "address" as never, subject: text }),
      ]) {
        expect(make).toThrow();
      }
    }
  });
});

describe("S2 a ceiling is never a policy and a policy is never a ceiling, for every one of each, look-alikes and copies included", () => {
  function lookAlikesOf(value: object): unknown[] {
    return [
      { ...value },
      Object.assign({}, value),
      structuredClone(value),
      JSON.parse(JSON.stringify(value)),
      Object.create(value),
      new Proxy(value, {}),
      Object.freeze({ ...value }),
      { ...value, scope: "platform" },
      { ...value, scope: undefined },
    ];
  }

  it("refuses every ceiling, and every look-alike of one, as the policy of enforceRateLimit, counting nothing", async () => {
    for (const ceiling of PLATFORM_CEILINGS) {
      for (const candidate of [ceiling, ...lookAlikesOf(ceiling)]) {
        const store = new CountingStore();
        const decision = await enforceRateLimit({
          organization: LEMNARIA_ORGANIZATION,
          subject: subjectOfNetworkBlock({
            kind: "ipv4-block",
            subject: "192.0.2",
          }),
          digester: DIGESTER,
          policy: candidate as never,
          store,
          instant: NOON,
          deadlineMs: RATE_LIMIT_DEADLINE_MS,
        });

        expect(decision).toEqual({
          kind: "unavailable",
          cause: "judgement-failed",
        });
        expect(store.asked).toEqual([]);
      }
    }
  });

  it("refuses every policy, and every look-alike of one, as the ceiling of enforcePlatformCeiling, counting nothing", async () => {
    const subjects = SUBJECTS.map(([, make]) => make());
    for (const policy of ALL_LIMIT_POLICIES) {
      for (const candidate of [policy, ...lookAlikesOf(policy)]) {
        for (const subject of subjects) {
          const store = new CountingStore();
          const decision = await enforcePlatformCeiling({
            subject,
            digester: DIGESTER,
            ceiling: candidate as never,
            store,
            instant: NOON,
            deadlineMs: RATE_LIMIT_DEADLINE_MS,
          });

          expect(decision).toEqual({
            kind: "unavailable",
            cause: "judgement-failed",
          });
          expect(store.asked).toEqual([]);
        }
      }
    }
  });

  it("answers false to isOwnCeiling for every policy and every look-alike of a ceiling, and false to isOwnPolicy for the reverse", () => {
    for (const ceiling of PLATFORM_CEILINGS) {
      expect(isOwnCeiling(ceiling)).toBe(true);
      expect(isOwnPolicy(ceiling)).toBe(false);
      for (const lookAlike of lookAlikesOf(ceiling)) {
        expect(isOwnCeiling(lookAlike)).toBe(false);
        expect(isOwnPolicy(lookAlike)).toBe(false);
      }
    }
    for (const policy of ALL_LIMIT_POLICIES) {
      expect(isOwnPolicy(policy)).toBe(true);
      expect(isOwnCeiling(policy)).toBe(false);
      for (const lookAlike of lookAlikesOf(policy)) {
        expect(isOwnPolicy(lookAlike)).toBe(false);
        expect(isOwnCeiling(lookAlike)).toBe(false);
      }
    }
  });

  it("freezes everything a ceiling holds, the window rule included, so a figure or a window cannot be moved at run time", () => {
    for (const ceiling of PLATFORM_CEILINGS) {
      expect(Object.isFrozen(ceiling)).toBe(true);
      expect(Object.isFrozen(ceiling.window)).toBe(true);
      expect(() => {
        (ceiling as { figure: number }).figure = 1_000_000;
      }).toThrow(TypeError);
      expect(() => {
        (ceiling.window as { kind: string }).kind = "chisinau-day";
      }).toThrow(TypeError);
    }
    expect(() => {
      (PLATFORM_CEILINGS as PlatformCeiling[]).push(
        SIGNUP_SUBMIT_BY_BLOCK_CEILING,
      );
    }).toThrow(TypeError);
  });

  it("keeps ceilings from sharing a name with each other or a policy, and every name inside one string of one alphabet", () => {
    const names = [
      ...PLATFORM_CEILINGS.map(({ name }) => name),
      ...ALL_LIMIT_POLICIES.map(({ name }) => name),
    ];

    expect(new Set(names).size).toBe(names.length);
    expect(
      PLATFORM_CEILINGS.map(({ name }) => name).every((name) =>
        /^platform-[a-z0-9-]+$/.test(name),
      ),
    ).toBe(true);
    expect(
      ALL_LIMIT_POLICIES.filter(({ name }) => name.startsWith("platform-")),
    ).toEqual([]);
  });
});

describe("S2 address forms: those a ceiling counts as one are one bucket, and no accepted form is a second way to count the same address", () => {
  it("counts the case variants of one address in one bucket, and refuses a form that is not the counted one", async () => {
    const keys = new Set<string>();
    const written = ["a@x.md", "A@x.md", "a@X.md", "A@X.MD", "a@x.Md"];

    for (const text of written) {
      keys.add(
        (await keyOfCeiling(
          SIGNUP_SUBMIT_BY_ADDRESS_CEILING,
          subjectOfAddress(countedFormOfAddress(text)),
        )) ?? "",
      );
    }

    expect(keys.size).toBe(1);
    expect(() => subjectOfAddress("A@x.md")).toThrow();
    expect(() => subjectOfAddress(" a@x.md")).toThrow();
    expect(() => subjectOfAddress("a@x.md ")).toThrow();
  });

  it("makes the counted form idempotent for any text, so one address never has two accepted forms", () => {
    // The letters whose lower-casing differs by locale or by position: dotted and dotless I, sigma and final sigma,
    // sharp s, the Romanian S and T with comma below and S with cedilla, a combining mark, and the blank characters.
    /* eslint-disable no-restricted-syntax -- a claim about codepoints: Romanian letters whose case folding differs, not wording shown to anyone. */
    const alphabet = fc.constantFrom(
      "a",
      "A",
      "z",
      "Z",
      "0",
      "9",
      ".",
      "_",
      "+",
      "-",
      "@",
      " ",
      "\t",
      "\u0301",
      "\u0130",
      "\u0131",
      "\u03a3",
      "\u03c3",
      "\u03c2",
      "\u1e9e",
      "\u00df",
      "\u00c0",
      "\u015e",
      "\u0218",
      "\u021a",
    );
    /* eslint-enable no-restricted-syntax */

    fc.assert(
      fc.property(fc.array(alphabet, { maxLength: 12 }), (characters) => {
        const text = characters.join("");
        const counted = countedFormOfAddress(text);

        expect(countedFormOfAddress(counted)).toBe(counted);
        if (isCountedFormOfAddress(text)) expect(counted).toBe(text);
        if (isCountedFormOfAddress(counted)) {
          expect(subjectOfAddress(counted).subject).toBe(counted);
        }
      }),
      { seed: SEED, numRuns: 400 },
    );
  });
});
