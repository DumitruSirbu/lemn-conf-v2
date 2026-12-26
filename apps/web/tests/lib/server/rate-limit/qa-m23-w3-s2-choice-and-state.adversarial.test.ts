import { readFileSync } from "node:fs";
import { join } from "node:path";

import { FakePlatformRateLimitStore } from "@lemnaria/persistence";
import { describe, expect, it, vi } from "vitest";

import { getPlatformRateLimitStore } from "@/lib/server/rate-limit/platform-rate-limit-store-instance";
import {
  choosePlatformCeiling,
  choosePolicy,
  E2E_MAIL_SENT_CEILING,
  E2E_RATE_LIMIT_POLICY_FLAG,
  isOwnCeiling,
  MAIL_SENT_CEILING,
  PLATFORM_CEILINGS,
  type PlatformCeilingPurpose,
} from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import { currentPlatformCeilingStore } from "../../../support/platform-ceiling-store";
import { sourceFilesMatching } from "../server-source-support";

/**
 * Adversarial QA of M23 W3 S2: the e2e twin's choice in every combination of the flag and CLIENT_NETWORK_SOURCE
 * (inherited members and odd values included), judged against `choosePolicy`'s answer to the same environment; that
 * the setup file gives each test a fresh platform counter; and that nothing makes the platform store but its getter.
 */

const ABSENT_MARK = Symbol("absent");

function ABSENT(): symbol {
  return ABSENT_MARK;
}

const PURPOSES: readonly PlatformCeilingPurpose[] = [
  "signup-submit-by-block",
  "signup-submit-by-address",
  "signup-submit-by-platform",
  "signup-availability-by-block",
  "signup-verify-by-block",
  "signup-page-by-block",
  "directory-miss-by-block",
  "mail-sent",
];

const FLAG_VALUES: readonly (readonly [string, unknown])[] = [
  ["absent", ABSENT()],
  ["1", "1"],
  ["0", "0"],
  ["true", "true"],
  ["01", "01"],
  [" 1", " 1"],
  ["1 ", "1 "],
  ["empty", ""],
  ["the number 1", 1],
  ["a list holding 1", ["1"]],
  ["an object that reads as 1", { toString: () => "1" }],
  ["undefined", undefined],
  ["null", null],
];

const SOURCE_VALUES: readonly (readonly [string, unknown])[] = [
  ["absent", ABSENT()],
  ["vercel", "vercel"],
  ["empty", ""],
  ["undefined", undefined],
  ["null", null],
];

/** An environment from a flag and a source, each own, inherited (on the prototype) or absent. */
function environmentOf(
  flag: unknown,
  flagIsInherited: boolean,
  source: unknown,
  sourceIsInherited: boolean,
): Record<string, unknown> {
  const own: Record<string, unknown> = {};
  const inherited: Record<string, unknown> = {};
  const place = (name: string, value: unknown, isInherited: boolean): void => {
    if (value === ABSENT_MARK) return;
    (isInherited ? inherited : own)[name] = value;
  };
  place(E2E_RATE_LIMIT_POLICY_FLAG, flag, flagIsInherited);
  place(CLIENT_NETWORK_SOURCE_VARIABLE, source, sourceIsInherited);
  return Object.assign(Object.create(inherited), own) as Record<
    string,
    unknown
  >;
}

describe("S2 choosePlatformCeiling and choosePolicy read one environment the same way, for every combination", () => {
  const COMBINATIONS = FLAG_VALUES.flatMap(([flagLabel, flag]) =>
    SOURCE_VALUES.flatMap(([sourceLabel, source]) =>
      [false, true].flatMap((flagIsInherited) =>
        [false, true].map((sourceIsInherited) => ({
          label: `flag ${flagLabel}${flagIsInherited ? " (inherited)" : ""}, source ${sourceLabel}${sourceIsInherited ? " (inherited)" : ""}`,
          environment: environmentOf(
            flag,
            flagIsInherited,
            source,
            sourceIsInherited,
          ),
        })),
      ),
    ),
  );

  it("answers the mail ceiling as the mint's policy is answered: the same status, the same variable, and a twin exactly when the mint has its twin", () => {
    expect(COMBINATIONS.length).toBe(13 * 5 * 4);

    for (const { label, environment } of COMBINATIONS) {
      const ceiling = choosePlatformCeiling(environment as never, "mail-sent");
      const policy = choosePolicy(environment as never, "mint");

      expect([label, ceiling.status]).toEqual([label, policy.status]);
      if (ceiling.status === "unavailable" && policy.status === "unavailable") {
        expect([label, ceiling.variable]).toEqual([label, policy.variable]);
      }
      if (ceiling.status === "chosen" && policy.status === "chosen") {
        const isTwin = ceiling.ceiling === E2E_MAIL_SENT_CEILING;
        expect([label, isTwin]).toEqual([
          label,
          policy.policy.name.includes("e2e"),
        ]);
      }
    }
  });

  it("chooses the e2e twin only for the flag exactly 1 as an own member, with no own CLIENT_NETWORK_SOURCE; refuses it beside any own source, whatever it holds; and never chooses it otherwise", () => {
    let twins = 0;
    let refusals = 0;

    for (const { label, environment } of COMBINATIONS) {
      const choice = choosePlatformCeiling(environment as never, "mail-sent");
      const flagIsOneAndOwn =
        Object.hasOwn(environment, E2E_RATE_LIMIT_POLICY_FLAG) &&
        environment[E2E_RATE_LIMIT_POLICY_FLAG] === "1";
      const sourceIsOwn = Object.hasOwn(
        environment,
        CLIENT_NETWORK_SOURCE_VARIABLE,
      );
      const expected = !flagIsOneAndOwn
        ? { status: "chosen", ceiling: MAIL_SENT_CEILING }
        : sourceIsOwn
          ? { status: "unavailable", variable: E2E_RATE_LIMIT_POLICY_FLAG }
          : { status: "chosen", ceiling: E2E_MAIL_SENT_CEILING };

      expect([label, choice]).toEqual([label, expected]);
      if (
        choice.status === "chosen" &&
        choice.ceiling === E2E_MAIL_SENT_CEILING
      ) {
        twins += 1;
      }
      if (choice.status === "unavailable") refusals += 1;
    }

    expect(twins).toBe(6);
    expect(refusals).toBe(4);
  });

  it("chooses the same ceiling under the flag as without it for every purpose that has no twin, and never a twin for them", () => {
    for (const { environment } of COMBINATIONS) {
      for (const purpose of PURPOSES.filter((each) => each !== "mail-sent")) {
        const choice = choosePlatformCeiling(environment as never, purpose);
        if (choice.status === "chosen") {
          expect(choice).toEqual(choosePlatformCeiling({}, purpose));
        }
      }
    }
  });

  it("chooses every ceiling there is, and only ceilings there are, over every purpose and both settings of the flag", () => {
    const reached = new Set<unknown>();

    for (const purpose of PURPOSES) {
      for (const environment of [{}, { [E2E_RATE_LIMIT_POLICY_FLAG]: "1" }]) {
        const choice = choosePlatformCeiling(environment, purpose);
        if (choice.status === "chosen") {
          expect(isOwnCeiling(choice.ceiling)).toBe(true);
          reached.add(choice.ceiling);
        }
      }
    }

    expect(reached).toEqual(new Set(PLATFORM_CEILINGS));
  });

  it.each([
    ["__proto__"],
    ["constructor"],
    ["hasOwnProperty"],
    ["toString"],
    ["valueOf"],
    ["mail-sent "],
    ["MAIL-SENT"],
    [""],
    [undefined],
    [null],
    [3],
    [Symbol("mail-sent")],
    [{}],
  ])(
    "answers the purpose %s that is not one of the eight as no choice, without a throw, and as choosePolicy answers its own",
    (purpose) => {
      const environment = { [E2E_RATE_LIMIT_POLICY_FLAG]: "1" };

      expect(choosePlatformCeiling({}, purpose as never)).toEqual({
        status: "unavailable",
        variable: undefined,
      });
      expect(choosePlatformCeiling(environment, purpose as never)).toEqual({
        status: "unavailable",
        variable: undefined,
      });
      expect(choosePolicy({}, purpose as never)).toEqual({
        status: "unavailable",
        variable: undefined,
      });
    },
  );

  it("is pure: the same environment gives the same answer again, and an environment is not written to", () => {
    const environment = Object.freeze({ [E2E_RATE_LIMIT_POLICY_FLAG]: "1" });

    expect(choosePlatformCeiling(environment, "mail-sent")).toEqual(
      choosePlatformCeiling(environment, "mail-sent"),
    );
    expect(Object.keys(environment)).toEqual([E2E_RATE_LIMIT_POLICY_FLAG]);
  });
});

describe("S2 the platform counter every test is given is a new one for each test", () => {
  const seen: unknown[] = [];

  it.each(["one", "two", "three", "four"])(
    "starts test %s on a store no earlier test used, whichever order the tests run in",
    async () => {
      const store = getPlatformRateLimitStore();
      const bucket = {
        key: "c".repeat(64),
        window: {
          startsAt: new Date("2026-07-15T12:00:00Z"),
          endsAt: new Date("2026-07-15T13:00:00Z"),
        },
      };

      expect(seen).not.toContain(store);
      seen.push(store);
      expect(store).toBeInstanceOf(FakePlatformRateLimitStore);
      expect(store).toBe(currentPlatformCeilingStore());
      expect(await store.recordHits([bucket])).toEqual([1]);
      expect(await store.totalsOfWindow(bucket.window, 0)).toEqual({
        buckets: 1,
        aboveFigure: 1,
        largestCount: 1,
      });
    },
  );

  it("is named in the vitest configuration's setup files, with the file that mocks the instance's module", () => {
    const configuration = readFileSync(
      join(import.meta.dirname, "../../../../vitest.config.ts"),
      "utf8",
    );

    expect(configuration).toContain(
      "./tests/support/platform-ceiling.setup.ts",
    );
  });
});

describe("S2 the platform store is made on first use, by its getter, and nowhere else", () => {
  it("is asked for by no module of the application yet except the instance's own file, so no ceiling opens a connection at import or build", () => {
    expect(sourceFilesMatching(/NeonPlatformRateLimitStore/).sort()).toEqual([
      "lib/server/rate-limit/platform-rate-limit-store-instance.ts",
    ]);
  });

  it("makes nothing when the judge or the ceilings' module is imported, however often", async () => {
    vi.resetModules();
    vi.doUnmock("@/lib/server/rate-limit/platform-rate-limit-store-instance");
    const made: unknown[] = [];
    vi.doMock("@lemnaria/persistence", async (importOriginal) => ({
      ...(await importOriginal<object>()),
      NeonPlatformRateLimitStore: vi.fn(function Store(this: unknown) {
        made.push(this);
      }),
    }));

    await import("@/lib/server/rate-limit/limit-policy");
    await import("@/lib/server/rate-limit/enforce-platform-ceiling");
    await import("@/lib/server/rate-limit/bucket-subject");
    expect(made).toEqual([]);

    const { getPlatformRateLimitStore: realGetter } = await import(
      "@/lib/server/rate-limit/platform-rate-limit-store-instance"
    );
    expect(made).toEqual([]);
    const [first, second] = [realGetter(), realGetter()];
    expect(first).toBe(second);
    expect(made).toHaveLength(1);

    vi.doUnmock("@lemnaria/persistence");
    vi.resetModules();
  });
});
