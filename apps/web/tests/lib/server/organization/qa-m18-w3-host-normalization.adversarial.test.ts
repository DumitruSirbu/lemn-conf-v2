import fc from "fast-check";
import {
  FakeOrganizationDirectory,
  isStoredHostShape,
} from "@lemnaria/persistence";
import type { OrganizationDirectory } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TRUSTED_HOST_SOURCE_VARIABLE } from "@/lib/server/organization/host-source";
import {
  normalizedHostOrUndefined,
  resolveOrganizationOfRequest,
} from "@/lib/server/organization/organization-of-request";
import type { HostResolutionContext } from "@/lib/server/organization/organization-of-request";
import type { HeaderReader } from "@/lib/server/rate-limit/network-source";

import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
  countingDirectory,
  directoryWithFallback,
  LEMNARIA,
  SUSPENDED_HOST,
} from "./directory-for-tests";
import type { CountingDirectory } from "./directory-for-tests";

/**
 * M18 W3 adversarial pass over the host resolver (`organization-of-request.ts`), beside `organization-of-request.test.ts`.
 * What that file does not cover, and this one does:
 *
 *  - the doc comment and ruling (b) say a string that is no domain name becomes `""` and what reaches the directory is
 *    `""` or a stored-shape host; its property draws binary strings, which are almost always `""`, so it never reaches
 *    a host that is no domain and still survives normalization (`..`, brackets, commas, 254 characters);
 *  - spellings that the WHATWG host parser (behind `domainToASCII`) folds into a mapped host: percent-escapes, text after
 *    `/ ? # \`, stripped line breaks, numeric IPv4 forms;
 *  - duplicate `Host` headers, the exact TTL boundary, the answer cache against an uncached oracle, and a returned
 *    organization that a caller edits.
 */
const SEED = 20_261_213;
const TTL_MS = 30_000;
const UNDER_HOST_SOURCE = { [TRUSTED_HOST_SOURCE_VARIABLE]: "host" };
const LONGEST_STORED_HOST = 253;
const LOOPBACK_HOST = "127.0.0.1";

function readerOf(host: string): HeaderReader {
  return { get: () => host };
}

function contextOf(
  directory: OrganizationDirectory,
  environment: Record<string, string> = UNDER_HOST_SOURCE,
): HostResolutionContext {
  return { environment, directory };
}

async function outcomeOf(
  header: HeaderReader,
  directory: OrganizationDirectory,
) {
  return resolveOrganizationOfRequest(header, contextOf(directory));
}

async function idOfHost(host: string, directory: OrganizationDirectory) {
  const outcome = await outcomeOf(readerOf(host), directory);
  return outcome.status === "resolved"
    ? outcome.organization.id
    : outcome.status;
}

/** Acme is mapped at its host, Beta at a literal IPv4 address; Lemnaria is the fallback. */
function directoryWithLoopbackHost(): CountingDirectory {
  return countingDirectory(
    new FakeOrganizationDirectory({
      organizations: [LEMNARIA, ACME, BETA],
      domains: [
        { host: ACME_HOST, organizationId: ACME.id },
        { host: LOOPBACK_HOST, organizationId: BETA.id },
      ],
    }),
  );
}

function isEmptyOrStoredShape(host: string): boolean {
  return host === "" || isStoredHostShape(host);
}

/**
 * Pinned as current behaviour, not asserted as a rule: `domainToASCII` runs the WHATWG host parser, which decodes
 * percent-escapes, drops everything after `/ ? # \\`, strips line breaks and reads numeric IPv4 spellings. A client
 * chooses its own `Host`, so a folded spelling reaches nothing the mapped host itself does not, and the cache is keyed on
 * the folded host, the very string the directory is asked, so no spelling can poison another host's answer. A change that
 * stops folding turns these red and is a decision to make, not a regression.
 */
describe("a written host the WHATWG parser folds into a mapped host (current behaviour, pinned)", () => {
  const FOLDED: readonly [string, string, string][] = [
    ["a percent-escaped letter", "%61cme.example", ACME_HOST],
    ["a percent-escaped dot", "acme%2eexample", ACME_HOST],
    ["a path", "acme.example/anything", ACME_HOST],
    ["a query", "acme.example?anything", ACME_HOST],
    ["a fragment", "acme.example#anything", ACME_HOST],
    ["a line break inside", "acme.exam\nple", ACME_HOST],
    ["a shortened IPv4", "127.1", LOOPBACK_HOST],
    ["a hexadecimal IPv4", "0x7f.0.0.1", LOOPBACK_HOST],
    ["a single decimal integer", "2130706433", LOOPBACK_HOST],
  ];

  it.each(FOLDED)(
    "asks the directory about the folded host for %s (%j)",
    async (_what, written, folded) => {
      const directory = directoryWithLoopbackHost();

      await idOfHost(written, directory);

      expect(directory.askedHosts).toEqual([folded]);
    },
  );
});

describe("what reaches the directory is the empty host or a stored-shape host (ruling (b), the doc comment)", () => {
  const NOT_STORED_AFTER_NORMALIZATION = [
    ["two trailing dots", `${ACME_HOST}..`],
    ["three trailing dots", `${ACME_HOST}...`],
    ["an IPv6 literal with a port", "[::1]:3000"],
    ["an IPv6 literal", "[::1]"],
    ["a comma-joined pair", `${ACME_HOST},${BETA_HOST}`],
    ["a semicolon", `${ACME_HOST};x`],
    ["an exclamation mark", `${ACME_HOST}!`],
    [
      "a host one character too long",
      `${"a".repeat(LONGEST_STORED_HOST - 7)}.example`,
    ],
    ["a very long host", `${"a".repeat(5_000)}.example`],
    ["a leading dot", `.${ACME_HOST}`],
  ] as const;

  it.each(NOT_STORED_AFTER_NORMALIZATION)(
    "asks the directory about %s as the empty host or not at all",
    async (_what, written) => {
      const directory = countingDirectory(directoryWithFallback());

      await outcomeOf(readerOf(written), directory);

      expect(
        directory.askedHosts.filter((host) => !isEmptyOrStoredShape(host)),
      ).toEqual([]);
    },
  );

  it("holds for hosts built from the fragments a client can put in one: dots, brackets, commas, ports, long labels", async () => {
    const fragment = fc.constantFrom(
      ".",
      "..",
      ":",
      ":80",
      "[",
      "]",
      "[::1]",
      ",",
      ", ",
      ";",
      "!",
      "_",
      "-",
      "a",
      "A",
      "acme",
      ACME_HOST,
      BETA_HOST,
      "ü",
      "xn--",
      "a".repeat(63),
      "a".repeat(120),
    );
    const anyHost = fc
      .array(fragment, { minLength: 1, maxLength: 8 })
      .map((parts) => parts.join(""));
    const directory = countingDirectory(directoryWithFallback());

    await fc.assert(
      fc.asyncProperty(anyHost, async (written) => {
        await outcomeOf(readerOf(written), directory);
      }),
      { seed: SEED, numRuns: 1_500 },
    );

    expect(directory.askedHosts.length).toBeGreaterThan(0);
    expect(
      directory.askedHosts.filter((host) => !isEmptyOrStoredShape(host)),
    ).toEqual([]);
  });

  it("agrees with the normalization function: a host it returns that is not stored-shape is the one asked", () => {
    const survivors = [
      "[::1]:3000",
      `${ACME_HOST}..`,
      `${ACME_HOST},${BETA_HOST}`,
    ]
      .map((written) => normalizedHostOrUndefined(written))
      .filter((host) => host !== undefined && !isEmptyOrStoredShape(host));

    expect(survivors).toEqual([]);
  });
});

describe("a Host header that arrives twice", () => {
  const TWICE: readonly (readonly [string, string])[] = [
    ["host", ACME_HOST],
    ["host", BETA_HOST],
  ];

  function headersWithHostTwice(order: readonly (readonly [string, string])[]) {
    const headers = new Headers();
    for (const [name, value] of order) headers.append(name, value);
    return headers;
  }

  it("resolves to neither organization, whichever comes first", async () => {
    for (const order of [TWICE, [...TWICE].reverse()]) {
      const outcome = await outcomeOf(
        headersWithHostTwice(order),
        directoryWithFallback(),
      );

      expect(outcome).toMatchObject({ status: "resolved" });
      const organization = (outcome as { organization: { id: unknown } })
        .organization;
      expect(organization.id).not.toBe(ACME.id);
      expect(organization.id).not.toBe(BETA.id);
    }
  });

  it("does the same for the same host twice and for mixed-case header names", async () => {
    const mixedCase = new Headers();
    mixedCase.append("HOST", ACME_HOST);
    mixedCase.append("Host", ACME_HOST);

    const outcome = await outcomeOf(mixedCase, directoryWithFallback());

    expect(outcome).toMatchObject({ organization: { id: LEMNARIA.id } });
  });
});

describe("the answer cache against an uncached oracle", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const POOL = [
    ACME_HOST,
    ACME_HOST.toUpperCase(),
    `${ACME_HOST}.`,
    `${ACME_HOST}:443`,
    BETA_HOST,
    `${BETA_HOST}.:80`,
    SUSPENDED_HOST,
    "unmapped.example",
    "",
    "[::1]:3000",
    `${ACME_HOST}..`,
    "bücher.example",
    "xn--bcher-kva.example",
  ];

  const stepsOfARun = fc.array(
    fc.record({
      host: fc.constantFrom(...POOL),
      waitMs: fc.constantFrom(0, 1, TTL_MS - 1, TTL_MS, TTL_MS + 1),
    }),
    { minLength: 1, maxLength: 40 },
  );

  it("answers every request as a directory with no cache would, whatever order and pace the hosts arrive in", async () => {
    await fc.assert(
      fc.asyncProperty(stepsOfARun, async (steps) => {
        const cached = directoryWithFallback();
        for (const { host, waitMs } of steps) {
          vi.advanceTimersByTime(waitMs);

          const withCache = await idOfHost(host, cached);
          // Answers are cached per directory, so a directory made for one ask has no cache to share.
          const withoutCache = await idOfHost(host, directoryWithFallback());

          expect(withCache, host).toBe(withoutCache);
        }
      }),
      { seed: SEED, numRuns: 300 },
    );
  });

  it("asks again at exactly the end of the answer's lifetime, not one millisecond later", async () => {
    const directory = countingDirectory(directoryWithFallback());

    await idOfHost(ACME_HOST, directory);
    vi.advanceTimersByTime(TTL_MS);
    await idOfHost(ACME_HOST, directory);

    expect(directory.askedHosts).toEqual([ACME_HOST, ACME_HOST]);
  });

  it("takes a remapped host at the next ask after the lifetime, and not before", async () => {
    let mappedTo: "acme" | "beta" = "acme";
    const answers = {
      acme: directoryWithFallback(),
      beta: new FakeOrganizationDirectory({
        organizations: [LEMNARIA, ACME, BETA],
        domains: [{ host: ACME_HOST, organizationId: BETA.id }],
      }),
    };
    const directory: OrganizationDirectory = {
      resolveHost: (host) => answers[mappedTo].resolveHost(host),
      listOrganizations: (filter) =>
        answers[mappedTo].listOrganizations(filter),
    };

    expect(await idOfHost(ACME_HOST, directory)).toBe(ACME.id);
    mappedTo = "beta";
    vi.advanceTimersByTime(TTL_MS - 1);
    expect(await idOfHost(ACME_HOST, directory)).toBe(ACME.id);
    vi.advanceTimersByTime(1);

    expect(await idOfHost(ACME_HOST, directory)).toBe(BETA.id);
  });

  it("does not let one request's edit of the organization it was handed change the next request's answer", async () => {
    const directory = directoryWithFallback();
    const first = await outcomeOf(readerOf(ACME_HOST), directory);
    expect(first.status).toBe("resolved");
    const handedOut = (
      first as { organization: { id: unknown; status: unknown } }
    ).organization;

    try {
      handedOut.id = BETA.id;
      handedOut.status = "suspended";
    } catch {
      // A frozen organization refuses the edit, which is the other way to pass.
    }
    const second = await outcomeOf(readerOf(ACME_HOST), directory);

    expect(second).toMatchObject({
      status: "resolved",
      organization: { id: ACME.id, status: "active" },
    });
  });
});

describe("the organization's status, spelled", () => {
  function directoryWhoseFallbackIs(status: string): OrganizationDirectory {
    return new FakeOrganizationDirectory({
      organizations: [{ ...LEMNARIA, status }, ACME],
      domains: [{ host: ACME_HOST, organizationId: ACME.id }],
    });
  }

  it.each([
    "Active",
    "ACTIVE",
    "active ",
    " active",
    "",
    "activ",
    "suspended",
    "pending",
  ])(
    "refuses an unmapped host whose fallback organization has the status %j",
    async (status) => {
      expect(
        await idOfHost("unmapped.example", directoryWhoseFallbackIs(status)),
      ).toBe("not-found");
    },
  );

  it("still resolves a mapped, active organization when the fallback is not active", async () => {
    expect(
      await idOfHost(ACME_HOST, directoryWhoseFallbackIs("suspended")),
    ).toBe(ACME.id);
  });

  it("under no host source, refuses every request when the fallback is not active", async () => {
    const outcome = await resolveOrganizationOfRequest(readerOf(ACME_HOST), {
      environment: {},
      directory: directoryWhoseFallbackIs("suspended"),
    });

    expect(outcome).toEqual({ status: "not-found" });
  });
});
