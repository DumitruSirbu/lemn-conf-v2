import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as unmatched from "@/app/api/[...unmatched]/route";
import * as route from "@/app/api/signup/availability/route";

import {
  ANOTHER_DATABASE,
  APPLICATION_DATABASE,
  availabilityPost,
  PROVISIONING_DATABASE,
  SIGNUP_HOST,
  spyOnEveryStore,
  TENANT_APEX,
} from "../support/signup-surface-world";

/**
 * M23 W5-S3, SU-2 at the handlers (plan section 4.4, "how it is tested", 3): over the 108 combinations of
 * `TRUSTED_HOST_SOURCE` x `PLATFORM_SIGNUP_HOST` x `TENANT_APEX` x the provisioning connection, the surface is on in
 * exactly one, and in the other 107 the handler of the sign-up host answers what `api/[...unmatched]` answers and calls
 * no store, directory or counter. W5-S4a and S5 add their handlers to the same table; the page half comes with the
 * pages.
 */

interface Setting {
  readonly name: string;
  readonly value: string | undefined;
  readonly isTheOneThatTurnsTheSurfaceOn: boolean;
}

function setting(
  name: string,
  value: string | undefined,
  isTheOneThatTurnsTheSurfaceOn = false,
): Setting {
  return { name, value, isTheOneThatTurnsTheSurfaceOn };
}

const HOST_SOURCES = [
  setting("host source absent", undefined),
  setting("host source `host`", "host", true),
  setting("host source misconfigured", "forwarded"),
];
const SIGNUP_HOSTS = [
  setting("sign-up host absent", undefined),
  setting("sign-up host empty", ""),
  setting("sign-up host malformed", "Sign Up.example"),
  setting("sign-up host configured", SIGNUP_HOST, true),
];
const APEXES = [
  setting("apex absent", undefined),
  setting("apex of one label", "single"),
  setting("apex configured", TENANT_APEX, true),
];
const CONNECTIONS = [
  setting("provisioning configured", PROVISIONING_DATABASE, true),
  setting("provisioning not configured", undefined),
  setting("provisioning on another database (D7)", ANOTHER_DATABASE),
];

interface Combination {
  readonly title: string;
  readonly hostSource: Setting;
  readonly signUpHost: Setting;
  readonly apex: Setting;
  readonly connection: Setting;
  readonly isOn: boolean;
}

const COMBINATIONS: readonly Combination[] = HOST_SOURCES.flatMap(
  (hostSource) =>
    SIGNUP_HOSTS.flatMap((signUpHost) =>
      APEXES.flatMap((apex) =>
        CONNECTIONS.map((connection) => ({
          title: [hostSource, signUpHost, apex, connection]
            .map(({ name }) => name)
            .join(", "),
          hostSource,
          signUpHost,
          apex,
          connection,
          isOn: [hostSource, signUpHost, apex, connection].every(
            ({ isTheOneThatTurnsTheSurfaceOn }) =>
              isTheOneThatTurnsTheSurfaceOn,
          ),
        })),
      ),
    ),
);

function stubCombination({
  hostSource,
  signUpHost,
  apex,
  connection,
}: Combination): void {
  vi.stubEnv("TRUSTED_HOST_SOURCE", hostSource.value);
  vi.stubEnv("PLATFORM_SIGNUP_HOST", signUpHost.value);
  vi.stubEnv("TENANT_APEX", apex.value);
  vi.stubEnv("DATABASE_URL", APPLICATION_DATABASE);
  vi.stubEnv("PROVISIONING_DATABASE_URL", connection.value);
  vi.stubEnv("DIGEST_SECRET", "00".repeat(32));
  vi.stubEnv("CLIENT_NETWORK_SOURCE", undefined);
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the availability handler over the 108 combinations of settings", () => {
  it("is 108 combinations, and one of them is the one that turns the surface on", () => {
    expect(COMBINATIONS).toHaveLength(108);
    expect(COMBINATIONS.filter(({ isOn }) => isOn)).toHaveLength(1);
  });

  it.each(
    COMBINATIONS.map(
      (combination) => [combination.title, combination] as const,
    ),
  )("%s", async (_title, combination) => {
    stubCombination(combination);
    const spies = spyOnEveryStore();
    const expected = unmatched.POST();

    const answer = await route.POST(availabilityPost("freshname"));

    if (combination.isOn) {
      expect(answer.status).toBe(200);
      expect(await answer.json()).toEqual({ status: "available" });
      expect(spies.totalCalls()).toBeGreaterThan(0);
    } else {
      expect(answer.status).toBe(expected.status);
      expect(await answer.text()).toBe(await expected.text());
      expect([...answer.headers]).toEqual([...expected.headers]);
      expect(spies.totalCalls()).toBe(0);
    }
  });

  it("turns the surface on in exactly one of them, counted over the answers", async () => {
    let answeredAsSignUp = 0;
    for (const combination of COMBINATIONS) {
      vi.unstubAllEnvs();
      stubCombination(combination);

      const answer = await route.POST(availabilityPost("freshname"));

      if (answer.status !== 404) answeredAsSignUp += 1;
    }

    expect(answeredAsSignUp).toBe(1);
  });

  it("answers a host that is not the sign-up host as the catch-all does in every combination, the one that is on included", async () => {
    for (const combination of COMBINATIONS) {
      vi.unstubAllEnvs();
      stubCombination(combination);
      const spies = spyOnEveryStore();

      const answer = await route.POST(
        availabilityPost("freshname", { host: `acme.${TENANT_APEX}` }),
      );

      expect(answer.status, combination.title).toBe(404);
      expect(spies.totalCalls(), combination.title).toBe(0);
    }
  });
});
