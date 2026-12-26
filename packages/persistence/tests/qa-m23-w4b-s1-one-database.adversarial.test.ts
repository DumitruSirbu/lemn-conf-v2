import { fc, test as propertyTest } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LiveNameDirectory } from "../src/live-name-directory.js";
import { NeonProvisioningStore } from "../src/neon-provisioning-store.js";
import type { AttemptFailureFact } from "../src/neon-provisioning-store.js";
import {
  openProvisioningDatabase,
  provisioningConnectionState,
} from "../src/open-provisioning-database.js";
import type { ProvisioningConnectionState } from "../src/open-provisioning-database.js";
import { markersFoundOn } from "./support/leaked-connection-markers.js";
import { provisioningRequestOf } from "./support/provisioning-contract.js";
import {
  PLATFORM_SIGN_UP_HOST,
  TENANT_APEX,
  TOKEN_HASH,
} from "./support/qa-m23-w4-store-world.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  installScriptedFetch,
  requestLog,
  resetScriptedFetch,
  restoreFetch,
} from "./support/scripted-neon-fetch.js";

/**
 * Adversarial QA of M23 W4b-S1's one-database check (plan D7, SU-7; parent W4 conditions, "One pair of variables, one
 * database"). `provisioningConnectionState()` is the surface's switch and the store's own check at once, so the
 * assertions are on it, on the opener and on the store that calls it. Every string is fake and unreachable.
 */
const VARIABLE = "PROVISIONING_DATABASE_URL";
const ENDPOINT = "ep-quiet-sun-123456";
const DOMAIN = "c-2.us-east-2.aws.example.invalid";
const DATABASE = "lemn_one";

interface Parts {
  readonly scheme?: string;
  readonly user?: string;
  readonly password?: string;
  readonly endpoint?: string;
  readonly isPooled?: boolean;
  readonly domain?: string;
  readonly hostMarks?: (host: string) => string;
  readonly port?: string;
  readonly database?: string;
  readonly query?: string;
}

function urlOf({
  scheme = "postgres",
  user = "role_one",
  password = "pw_one_SECRET",
  endpoint = ENDPOINT,
  isPooled = false,
  domain = DOMAIN,
  hostMarks = (host) => host,
  port = "",
  database = DATABASE,
  query = "",
}: Parts = {}): string {
  const host = hostMarks(`${endpoint}${isPooled ? "-pooler" : ""}.${domain}`);
  return `${scheme}://${user}:${password}@${host}${port}/${database}${query}`;
}

function stateOf(
  provisioning: string | undefined,
  application: string | undefined,
): ProvisioningConnectionState {
  vi.stubEnv(VARIABLE, provisioning);
  vi.stubEnv("DATABASE_URL", application);
  return provisioningConnectionState();
}

beforeEach(() => {
  resetScriptedFetch();
  installScriptedFetch();
});

afterEach(() => {
  restoreFetch();
  vi.unstubAllEnvs();
});

describe("which pairs of strings name one place", () => {
  const casing = {
    none: (host: string) => host,
    upper: (host: string) => host.toUpperCase(),
    mixed: (host: string) =>
      host
        .split("")
        .map((letter, index) =>
          index % 2 === 0 ? letter.toUpperCase() : letter,
        )
        .join(""),
    trailingDot: (host: string) => `${host}.`,
    upperAndDot: (host: string) => `${host.toUpperCase()}.`,
  } as const;

  const sameEndpointVariant = fc.record({
    isPooled: fc.boolean(),
    marks: fc.constantFrom(...(Object.keys(casing) as (keyof typeof casing)[])),
    port: fc.constantFrom("", ":5432", ":05432"),
    scheme: fc.constantFrom("postgres", "postgresql"),
    user: fc.constantFrom("a", "app_provisioning", "u%40x", "weird.user"),
    password: fc.constantFrom("p", "p%40ss%2Fword", "a:b", "x@y"),
    query: fc.constantFrom(
      "",
      "?sslmode=require",
      "?application_name=z&connect_timeout=3",
    ),
  });

  propertyTest.prop([sameEndpointVariant, sameEndpointVariant], {
    numRuns: 300,
  })(
    "are one place whatever the pooled form, the case, a trailing dot, the way the default port is written, the credentials, the scheme and the query",
    (left, right) => {
      const variantOf = (v: typeof left) =>
        urlOf({
          isPooled: v.isPooled,
          hostMarks: casing[v.marks],
          port: v.port,
          scheme: v.scheme,
          user: v.user,
          password: v.password,
          query: v.query,
        });

      expect(stateOf(variantOf(left), variantOf(right))).toBe("configured");
    },
  );

  const differsInOneThing = fc.constantFrom<[string, Parts]>(
    ["another endpoint", { endpoint: "ep-other-moon-654321" }],
    ["an endpoint that only starts alike", { endpoint: `${ENDPOINT}0` }],
    ["an endpoint that only ends alike", { endpoint: `x${ENDPOINT}` }],
    ["another region", { domain: "c-3.us-east-2.aws.example.invalid" }],
    ["another zone", { domain: `${DOMAIN}.other.invalid` }],
    ["another database", { database: "lemn_two" }],
    ["a database that differs in case", { database: DATABASE.toUpperCase() }],
    ["a database with a suffix", { database: `${DATABASE}_2` }],
    ["a database with a trailing slash", { database: `${DATABASE}/` }],
    ["another port", { port: ":6543" }],
    ["port 80, which the HTTP reading would drop", { port: ":80" }],
    ["port 443", { port: ":443" }],
    [
      "a pooler marker inside the endpoint's name",
      { endpoint: `${ENDPOINT}-pooler-x` },
    ],
    [
      "the pooler marker on another label",
      { domain: `c-2-pooler.us-east-2.aws.example.invalid` },
    ],
  );

  propertyTest.prop([differsInOneThing, fc.boolean(), fc.boolean()], {
    numRuns: 200,
  })(
    "are two places when exactly one thing differs, whichever string carries it and whichever is pooled",
    ([, difference], isPooledLeft, isCarriedByTheLeft) => {
      const base = urlOf({ isPooled: isPooledLeft });
      const other = urlOf({ ...difference, isPooled: !isPooledLeft });

      const state = isCarriedByTheLeft
        ? stateOf(other, base)
        : stateOf(base, other);

      expect(state).toBe("misconfigured");
    },
  );

  it.each([
    [
      "the other string's host written in the user and password of the first",
      urlOf(),
      `postgres://role_two:${ENDPOINT}.${DOMAIN}@ep-other-moon-654321.${DOMAIN}/${DATABASE}`,
    ],
    [
      "a backslash that one reading takes as the end of the host",
      urlOf(),
      `postgres://role_two:pw@ep-other-moon-654321.${DOMAIN}\\@${ENDPOINT}.${DOMAIN}/${DATABASE}`,
    ],
  ])(
    "tells a string apart that hides one endpoint inside another's credentials: %s",
    (_name, application, provisioning) => {
      expect(stateOf(provisioning, application)).toBe("misconfigured");
    },
  );

  it("keeps a provisioning host that appears only inside another string's credentials a different place", () => {
    const application = `postgres://role_two:${ENDPOINT}.${DOMAIN}@ep-other-moon-654321.${DOMAIN}/${DATABASE}`;

    expect(stateOf(urlOf(), application)).toBe("misconfigured");
  });

  it.each([
    [
      "a database name written with a percent-escape in both",
      "lemn%5Fone",
      "lemn%5Fone",
    ],
    [
      "a database name written with an escape in one and decoded in the other",
      "lemn%5Fone",
      "lemn_one",
    ],
    ["a slash escaped inside the database name", "lemn%2Fone", "lemn%2Fone"],
  ])(
    "does not treat %s as one place that can be compared",
    (_name, provisioningDatabase, applicationDatabase) => {
      const state = stateOf(
        urlOf({ database: provisioningDatabase }),
        urlOf({ database: applicationDatabase }),
      );

      expect(state).toBe("misconfigured");
    },
  );

  it("compares the host the driver connects to, not the host an authority parser might read after a second @", () => {
    const provisioning = `postgres://role_one:pw@${ENDPOINT}.${DOMAIN}/${DATABASE}`;
    const application = `postgres://role_two:pw@${ENDPOINT}.${DOMAIN}@ep-other-moon-654321.${DOMAIN}/${DATABASE}`;

    expect(stateOf(provisioning, application)).toBe("misconfigured");
  });

  it("does not call the pair configured when the provisioning string carries a host= parameter that names another endpoint: the session driver, which this package itself consults for the database name, reads host= over the authority, so the string's own readers disagree on its host", () => {
    const provisioning = urlOf({
      query: `?host=ep-other-moon-654321.${DOMAIN}`,
    });

    expect(stateOf(provisioning, urlOf({ user: "role_two" }))).not.toBe(
      "configured",
    );
  });

  it.each([
    ["the provisioning string", true],
    ["the application string", false],
  ])(
    "does not call the pair configured when %s carries options=endpoint%%3D<id>, which can route a connection to another endpoint (ruling: a query that can route a string elsewhere gives it no place)",
    (_name, isOnTheProvisioningString) => {
      const options = "?options=endpoint%3Dep-other-moon-654321";
      const provisioning = urlOf({
        query: isOnTheProvisioningString ? options : "",
      });
      const application = urlOf({
        user: "role_two",
        query: isOnTheProvisioningString ? "" : options,
      });

      expect(stateOf(provisioning, application)).toBe("misconfigured");
    },
  );
});

describe("an endpoint written in the password (Neon's workaround for a client without SNI)", () => {
  const withPassword = (password: string) =>
    `postgres://role_one:${password}@${ENDPOINT}.${DOMAIN}/${new URL(urlOf()).pathname.slice(1)}`;

  it.each([
    "endpoint=ep-other-moon-654321;secret",
    "endpoint=ep-other-moon-654321$secret",
    "endpoint%3Dep-other-moon-654321%3Bsecret",
    "%65ndpoint=ep-other-moon-654321;secret",
    "ENDPOINT=ep-other-moon-654321;secret",
  ])("gives neither string a place: %s", (password) => {
    expect(stateOf(withPassword(password), urlOf())).toBe("misconfigured");
    expect(stateOf(urlOf(), withPassword(password))).toBe("misconfigured");
  });

  it.each(["my-endpoint", "endpoint", "an-endpoint%3Dx", "p%25w"])(
    "leaves an ordinary password alone: %s",
    (password) => {
      expect(stateOf(withPassword(password), urlOf())).toBe("configured");
    },
  );
});

describe("a variable that is missing, empty or malformed", () => {
  const application = urlOf({ user: "role_two" });
  const provisioning = urlOf();
  const unusable: [string, string | undefined][] = [
    ["missing", undefined],
    ["empty", ""],
    ["blank", "   "],
    ["a newline", "\n"],
    ["not a URL", "not a url at all"],
    [
      "a scheme that is not Postgres's",
      provisioning.replace("postgres:", "mysql:"),
    ],
    ["a URL with no database", `postgres://u:p@${ENDPOINT}.${DOMAIN}`],
    ["a URL with an empty database", `postgres://u:p@${ENDPOINT}.${DOMAIN}/`],
    ["a URL with no host", `postgres://u:p@/${DATABASE}`],
    ["a URL with no user", `postgres://${ENDPOINT}.${DOMAIN}/${DATABASE}`],
    ["a URL with one slash", `postgres:/u:p@${ENDPOINT}.${DOMAIN}/${DATABASE}`],
    [
      "a URL with a port past 65535",
      `postgres://u:p@${ENDPOINT}.${DOMAIN}:70000/${DATABASE}`,
    ],
    ["a URL with a line break in it", provisioning.replace("@", "@\n")],
    ["leading whitespace", ` ${provisioning}`],
    ["trailing whitespace", `${provisioning} `],
  ];

  it.each(unusable.filter(([, value]) => value !== undefined && value !== ""))(
    "DATABASE_URL %s is never compared as equal to anything, itself included",
    (_name, value) => {
      expect(stateOf(value, value)).not.toBe("configured");
      expect(stateOf(provisioning, value)).not.toBe("configured");
    },
  );

  it.each(unusable)(
    "PROVISIONING_DATABASE_URL %s is not configured, and the opener refuses it without a throw from the state",
    (_name, value) => {
      expect(stateOf(value, application)).not.toBe("configured");
      expect(() => provisioningConnectionState()).not.toThrow();
    },
  );

  it.each([
    ["missing", undefined],
    ["empty", ""],
  ])("tells %s from a variable that is set and unusable", (_name, value) => {
    expect(stateOf(value, application)).toBe("not-configured");
    expect(stateOf("   ", application)).toBe("misconfigured");
  });

  it("sends nothing and leaves the environment as it found it: the switch is read-only", () => {
    stateOf(provisioning, application);

    const namesRead = [VARIABLE, "DATABASE_URL"] as const;
    expect(namesRead.map((name) => process.env[name])).toEqual([
      provisioning,
      application,
    ]);
    expect(requestLog).toEqual([]);
  });
});

describe("what an error, its cause chain and its fact hold", () => {
  const SECRETS = [
    "role_one",
    "pw_one_SECRET",
    ENDPOINT,
    "us-east-2.aws.example.invalid",
    DATABASE,
    "role_two",
    "pw_two_SECRET",
    "ep-other-moon-654321",
    "lemn_two",
    "app_provisioning_secretrole",
  ];

  const badPairs: [string, string, string][] = [
    [
      "another endpoint and database",
      urlOf(),
      urlOf({
        user: "role_two",
        password: "pw_two_SECRET",
        endpoint: "ep-other-moon-654321",
        database: "lemn_two",
      }),
    ],
    ["a missing DATABASE_URL", urlOf(), ""],
    [
      "a malformed DATABASE_URL",
      urlOf(),
      `pw_two_SECRET role_two not a url ${DATABASE}`,
    ],
    [
      "a malformed provisioning string",
      `postgres://role_one:pw_one_SECRET%ZZ@${ENDPOINT}.${DOMAIN}/${DATABASE}`,
      urlOf({ user: "role_two" }),
    ],
    [
      "a provisioning string with a line break",
      `postgres://role_one:pw_one_SECRET@${ENDPOINT}.${DOMAIN}/${DATABASE}\nrole_two`,
      urlOf({ user: "role_two" }),
    ],
    [
      "an encoded database",
      urlOf({ database: "lemn%5Fone" }),
      urlOf({
        user: "role_two",
        password: "pw_two_SECRET",
        database: "lemn%5Fone",
      }),
    ],
  ];

  it.each(badPairs)(
    "the opener, for %s, holds none of either string in its message, stack, properties or cause chain",
    (_name, provisioning, application) => {
      vi.stubEnv(VARIABLE, provisioning);
      vi.stubEnv("DATABASE_URL", application);

      const failure = (() => {
        try {
          openProvisioningDatabase();
        } catch (error) {
          return error;
        }
        return undefined;
      })();

      expect(failure).toBeInstanceOf(Error);
      expect(markersFoundOn(failure, SECRETS)).toEqual([]);
    },
  );

  it.each(badPairs)(
    "the store, for %s, rejects both calls with an error and a fact that hold none of it, sends nothing and asks no directory",
    async (_name, provisioning, application) => {
      vi.stubEnv(VARIABLE, provisioning);
      vi.stubEnv("DATABASE_URL", application);
      const facts: AttemptFailureFact[] = [];
      const directory: LiveNameDirectory = {
        holdsSlugOrHost: () => {
          requestLog.push({ kind: "directory" });
          return Promise.resolve(false);
        },
      };
      const store = new NeonProvisioningStore({
        tenantApex: TENANT_APEX,
        platformSignUpHost: PLATFORM_SIGN_UP_HOST,
        directory,
        onAttemptFailure: (fact) => {
          facts.push(fact);
        },
      });

      const provisioningFailure = await rejectionOf(
        store.provisionOrganization(provisioningRequestOf(TOKEN_HASH)),
      );
      const readFailure = await rejectionOf(store.readLink(TOKEN_HASH));

      for (const failure of [provisioningFailure, readFailure]) {
        expect(markersFoundOn(failure, SECRETS)).toEqual([]);
      }
      expect(JSON.stringify(facts)).not.toMatch(
        /role_|pw_|ep-|lemn_|example\.invalid/,
      );
      expect(facts).toHaveLength(1);
      expect(facts[0]?.stage).toBe("read");
      expect(requestLog).toEqual([]);
    },
  );
});
