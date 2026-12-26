import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as unmatched from "@/app/api/[...unmatched]/route";
import * as route from "@/app/api/signup/availability/route";
import * as submitRoute from "@/app/api/signup/submit/route";
import * as confirmRoute from "@/app/api/signup/verify/confirm/route";
import * as readRoute from "@/app/api/signup/verify/read/route";

import {
  ANOTHER_DATABASE,
  APPLICATION_DATABASE,
  availabilityPost,
  PROVISIONING_DATABASE,
  SIGNUP_HOST,
  spyOnEveryStore,
  TENANT_APEX,
} from "../support/signup-surface-world";
import { submitPost } from "../support/signup-submit-world";
import {
  CONFIRM_URL,
  READ_URL,
  scriptedProvisioning,
  verifyPost,
} from "../support/signup-verify-world";

/**
 * M23 W5-S3, SU-2 at the handlers (plan section 4.4, "how it is tested", 3): over the 108 combinations of
 * `TRUSTED_HOST_SOURCE` x `PLATFORM_SIGNUP_HOST` x `TENANT_APEX` x the provisioning connection, the surface is on in
 * exactly one, and in the other 107 the handler of the sign-up host answers what `api/[...unmatched]` answers and calls
 * no store, directory or counter. W5-S4a adds the submit handler to the same table (the second block below), W5-S5 adds
 * its two (the third block), and the page half is `signup-verify-page.test.ts`.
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
  // The one combination that is on reaches the challenge, which must find no secret and so never ask Cloudflare.
  vi.stubEnv("TURNSTILE_SECRET_KEY", undefined);
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

interface Handler {
  readonly name: string;
  readonly post: (host?: string) => Promise<Response>;
  readonly unmatched: () => Response;
  /** What the handler answers in the one combination that turns the surface on, with the settings this table gives. */
  readonly statusWhenOn: number;
  readonly bodyWhenOn: unknown;
  /** Whether the handler, with the surface on, asks the provisioning store for the link it was given. */
  readonly asksTheLink: boolean;
}

const HANDLERS: readonly Handler[] = [
  {
    name: "availability",
    post: (host) =>
      route.POST(
        availabilityPost("freshname", host === undefined ? {} : { host }),
      ),
    unmatched: () => unmatched.POST(),
    statusWhenOn: 200,
    bodyWhenOn: { status: "available" },
    asksTheLink: false,
  },
  {
    // The table sets no Turnstile secret, so the first thing the surface-on submit refuses is the challenge, after the
    // network's ceiling has been counted: a handler that answered the sign-up host's own way, which the 404 is not.
    name: "submit",
    post: (host) =>
      submitRoute.POST(
        submitPost(undefined, host === undefined ? {} : { host }),
      ),
    unmatched: () => unmatched.POST(),
    statusWhenOn: 503,
    bodyWhenOn: { status: "unavailable" },
    asksTheLink: false,
  },
  // The table gives the surface no provisioning store, so the first thing a surface-on read or confirmation asks of the
  // link, after the network's ceiling has been counted, is refused as a store that cannot be made.
  {
    name: "verify read",
    post: (host) =>
      readRoute.POST(
        verifyPost(
          READ_URL,
          { token: "C".repeat(43) },
          host === undefined ? {} : { host },
        ),
      ),
    unmatched: () => unmatched.POST(),
    statusWhenOn: 503,
    bodyWhenOn: { status: "unavailable" },
    asksTheLink: true,
  },
  {
    name: "verify confirm",
    post: (host) =>
      confirmRoute.POST(
        verifyPost(
          CONFIRM_URL,
          { token: "C".repeat(43), password: "x", hasConsented: true },
          host === undefined ? {} : { host },
        ),
      ),
    unmatched: () => unmatched.POST(),
    statusWhenOn: 503,
    bodyWhenOn: { status: "unavailable" },
    asksTheLink: true,
  },
];

describe.each(HANDLERS.map((handler) => [handler.name, handler] as const))(
  "the %s handler over the 108 combinations of settings",
  (_name, handler) => {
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
      const provisioning = scriptedProvisioning({
        readLink: () => Promise.reject(new Error("the link is not readable")),
      });
      const expected = handler.unmatched();

      const answer = await handler.post();
      const linkReads = combination.isOn && handler.asksTheLink ? 1 : 0;
      expect(provisioning.readLink).toHaveBeenCalledTimes(linkReads);
      expect(provisioning.provisionOrganization).not.toHaveBeenCalled();

      if (combination.isOn) {
        expect(answer.status).toBe(handler.statusWhenOn);
        expect(await answer.json()).toEqual(handler.bodyWhenOn);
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

        const answer = await handler.post();

        if (answer.status !== 404) answeredAsSignUp += 1;
      }

      expect(answeredAsSignUp).toBe(1);
    });

    it("answers a host that is not the sign-up host as the catch-all does in every combination, the one that is on included", async () => {
      for (const combination of COMBINATIONS) {
        vi.unstubAllEnvs();
        stubCombination(combination);
        const spies = spyOnEveryStore();

        const answer = await handler.post(`acme.${TENANT_APEX}`);

        expect(answer.status, combination.title).toBe(404);
        expect(spies.totalCalls(), combination.title).toBe(0);
      }
    });
  },
);
