import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  normalizedHostOrUndefined,
  resolveOrganizationOfRequest,
} from "@/lib/server/organization/organization-of-request";
import type { HostResolutionContext } from "@/lib/server/organization/organization-of-request";
import { TRUSTED_HOST_SOURCE_VARIABLE } from "@/lib/server/organization/host-source";
import type { HeaderReader } from "@/lib/server/rate-limit/network-source";

import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
  countingDirectory,
  directoryWithFallback,
  directoryWithoutFallback,
  IDN_HOST_AS_WRITTEN,
  LEMNARIA,
  publicFieldsOf,
  SUSPENDED_HOST,
} from "./directory-for-tests";

const SWEEP_SEED = 20_261_212;
const SWEEP_RUNS = 300;
const TTL_MS = 30_000;

const UNDER_HOST_SOURCE = { [TRUSTED_HOST_SOURCE_VARIABLE]: "host" };
const UNDER_NO_SOURCE = {};

function headersOf(record: Record<string, string>): Headers {
  return new Headers(record);
}

/** A reader that answers any name with one value: a host a `Headers` would not hold (it takes bytes, not text). */
function readerOf(host: string): HeaderReader {
  return { get: () => host };
}

function contextOf(
  environment: Record<string, string>,
  directory = directoryWithFallback(),
): HostResolutionContext {
  return { environment, directory };
}

async function idOfHost(
  host: string,
  context: HostResolutionContext = contextOf(UNDER_HOST_SOURCE),
) {
  const outcome = await resolveOrganizationOfRequest(readerOf(host), context);
  return outcome.status === "resolved"
    ? outcome.organization.id
    : outcome.status;
}

describe("host source absent (W3-4)", () => {
  it("reads no header at all and resolves to the fallback", async () => {
    const reads: string[] = [];
    const spy: HeaderReader = {
      get(name) {
        reads.push(name);
        return ACME_HOST;
      },
    };

    const outcome = await resolveOrganizationOfRequest(
      spy,
      contextOf(UNDER_NO_SOURCE),
    );

    expect(reads).toEqual([]);
    expect(outcome).toEqual({
      status: "resolved",
      organization: publicFieldsOf(LEMNARIA),
    });
  });

  it("resolves a request for another organization's host to the fallback, not to that organization", async () => {
    const outcome = await resolveOrganizationOfRequest(
      headersOf({ host: "other.example" }),
      contextOf(UNDER_NO_SOURCE),
    );
    const mappedElsewhere = await resolveOrganizationOfRequest(
      headersOf({ host: ACME_HOST }),
      contextOf(UNDER_NO_SOURCE),
    );

    expect(outcome).toMatchObject({ organization: { id: LEMNARIA.id } });
    expect(mappedElsewhere).toMatchObject({
      organization: { id: LEMNARIA.id },
    });
  });

  it("is not found when there is no fallback", async () => {
    const outcome = await resolveOrganizationOfRequest(
      headersOf({ host: ACME_HOST }),
      contextOf(UNDER_NO_SOURCE, directoryWithoutFallback()),
    );

    expect(outcome).toEqual({ status: "not-found" });
  });
});

describe("host source misconfigured (W3-4)", () => {
  it("refuses any value but the source's name, never resolving to the fallback and never asking the directory", async () => {
    const directory = countingDirectory(directoryWithFallback());

    await fc.assert(
      fc.asyncProperty(
        fc.string().filter((value) => value !== "host"),
        async (value) => {
          const outcome = await resolveOrganizationOfRequest(
            headersOf({ host: ACME_HOST }),
            {
              environment: { [TRUSTED_HOST_SOURCE_VARIABLE]: value },
              directory,
            },
          );

          expect(outcome).toEqual({
            status: "misconfigured",
            variable: TRUSTED_HOST_SOURCE_VARIABLE,
          });
        },
      ),
      { seed: SWEEP_SEED, numRuns: SWEEP_RUNS },
    );
    expect(directory.askedHosts).toEqual([]);
  });

  it("refuses the empty string", async () => {
    const outcome = await resolveOrganizationOfRequest(
      headersOf({ host: ACME_HOST }),
      contextOf({ [TRUSTED_HOST_SOURCE_VARIABLE]: "" }),
    );

    expect(outcome.status).toBe("misconfigured");
  });
});

describe("host source `host`: only the Host header decides (W3-5)", () => {
  it("resolves the host's own organization", async () => {
    expect(await idOfHost(ACME_HOST)).toBe(ACME.id);
    expect(await idOfHost(BETA_HOST)).toBe(BETA.id);
  });

  it("resolves an unmapped host to the fallback", async () => {
    expect(await idOfHost("unmapped.example")).toBe(LEMNARIA.id);
  });

  it("is not found for an unmapped host when there is no fallback", async () => {
    const context = contextOf(UNDER_HOST_SOURCE, directoryWithoutFallback());

    expect(await idOfHost("unmapped.example", context)).toBe("not-found");
    expect(await idOfHost(ACME_HOST, context)).toBe(ACME.id);
  });

  it("is moved by no forwarded or organization header a client sends", async () => {
    const forged = {
      host: ACME_HOST,
      "x-forwarded-host": BETA_HOST,
      forwarded: `host=${BETA_HOST}`,
      "x-lemnaria-organization": String(BETA.id),
      "x-lemnaria-organization-id": String(BETA.id),
      "x-original-host": BETA_HOST,
      "x-host": BETA_HOST,
    };

    const outcome = await resolveOrganizationOfRequest(
      headersOf(forged),
      contextOf(UNDER_HOST_SOURCE),
    );

    expect(outcome).toMatchObject({ organization: { id: ACME.id } });
  });

  it("does not resolve a forwarded host when the Host header is the one asked for and is absent", async () => {
    const outcome = await resolveOrganizationOfRequest(
      headersOf({ "x-forwarded-host": ACME_HOST }),
      contextOf(UNDER_HOST_SOURCE),
    );

    expect(outcome).toEqual({ status: "not-found" });
  });
});

describe("host normalization", () => {
  it.each([
    ["case", "ACME.Example"],
    ["a port", `${ACME_HOST}:8443`],
    ["an empty port", `${ACME_HOST}:`],
    ["a trailing dot", `${ACME_HOST}.`],
    ["all three", "Acme.EXAMPLE.:443"],
    ["a fullwidth trailing dot", `${ACME_HOST}。`],
  ])("finds the stored host through %s", async (_what, written) => {
    expect(await idOfHost(written)).toBe(ACME.id);
  });

  it("finds an internationalized host by its punycode", async () => {
    expect(await idOfHost(IDN_HOST_AS_WRITTEN)).toBe(BETA.id);
    expect(await idOfHost(IDN_HOST_AS_WRITTEN.toUpperCase())).toBe(BETA.id);
    expect(await idOfHost(`${IDN_HOST_AS_WRITTEN}.:8080`)).toBe(BETA.id);
  });

  it("is not found for a header that is not a string, however it arrives", async () => {
    const directory = countingDirectory(directoryWithFallback());
    const notStrings: unknown[] = [
      null,
      undefined,
      42,
      [ACME_HOST],
      { toString: () => ACME_HOST },
    ];

    for (const value of notStrings) {
      const reader = { get: () => value } as unknown as HeaderReader;
      const outcome = await resolveOrganizationOfRequest(
        reader,
        contextOf(UNDER_HOST_SOURCE, directory),
      );
      expect(outcome).toEqual({ status: "not-found" });
    }
    expect(directory.askedHosts).toEqual([]);
  });

  it("sends nothing but a stored-shape host or the empty host to the directory, whatever the header holds", async () => {
    const directory = countingDirectory(directoryWithFallback());
    const stored = /^[a-z0-9_.-]{0,253}$/;

    await fc.assert(
      fc.asyncProperty(fc.string({ unit: "binary" }), async (written) => {
        await resolveOrganizationOfRequest(
          { get: () => written },
          contextOf(UNDER_HOST_SOURCE, directory),
        );
      }),
      { seed: SWEEP_SEED, numRuns: SWEEP_RUNS },
    );

    expect(directory.askedHosts.length).toBeGreaterThan(0);
    expect(
      directory.askedHosts.every(
        (host) => stored.test(host) && !host.endsWith("."),
      ),
    ).toBe(true);
  });

  it("maps a host that is no domain name to the empty host, which names no organization", () => {
    expect(normalizedHostOrUndefined("a b@c/d?e")).toBe("");
    expect(normalizedHostOrUndefined("acme.example\u0000")).toBe("");
    expect(normalizedHostOrUndefined("")).toBe("");
  });

  it("keeps an IPv6 literal out of the stored shape", () => {
    expect(normalizedHostOrUndefined("[::1]:3000")).not.toMatch(
      /^[a-z0-9_.-]+$/,
    );
  });
});

describe("the organization's status", () => {
  it("resolves only an active organization", async () => {
    expect(await idOfHost(SUSPENDED_HOST)).toBe("not-found");
    expect(await idOfHost(ACME_HOST)).toBe(ACME.id);
  });
});

describe("the in-process cache", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("asks the directory once for every spelling of one host, keyed by the normalized host", async () => {
    const directory = countingDirectory(directoryWithFallback());
    const context = contextOf(UNDER_HOST_SOURCE, directory);

    await idOfHost(ACME_HOST, context);
    await idOfHost(`${ACME_HOST.toUpperCase()}.:443`, context);
    await idOfHost(`${ACME_HOST}.`, context);

    expect(directory.askedHosts).toEqual([ACME_HOST]);
  });

  it("asks the directory once for a burst of requests that arrive before the first answer", async () => {
    const directory = countingDirectory(directoryWithFallback());
    const context = contextOf(UNDER_HOST_SOURCE, directory);

    const ids = await Promise.all(
      Array.from({ length: 10 }, () => idOfHost(ACME_HOST, context)),
    );

    expect(directory.askedHosts).toEqual([ACME_HOST]);
    expect(ids).toEqual(Array.from({ length: 10 }, () => ACME.id));
  });

  it("does not keep a failed in-flight ask for the next request", async () => {
    const answers = directoryWithFallback();
    let isFailing = true;
    const directory = {
      resolveHost: (host: string) =>
        isFailing
          ? Promise.reject(new Error("the directory is down"))
          : answers.resolveHost(host),
      listOrganizations: answers.listOrganizations.bind(answers),
    };
    const context = contextOf(UNDER_HOST_SOURCE, directory);

    const burst = await Promise.allSettled([
      idOfHost(ACME_HOST, context),
      idOfHost(ACME_HOST, context),
    ]);
    isFailing = false;

    expect(burst.map((outcome) => outcome.status)).toEqual([
      "rejected",
      "rejected",
    ]);
    expect(await idOfHost(ACME_HOST, context)).toBe(ACME.id);
  });

  it("keeps two hosts apart", async () => {
    const directory = countingDirectory(directoryWithFallback());
    const context = contextOf(UNDER_HOST_SOURCE, directory);

    expect(await idOfHost(ACME_HOST, context)).toBe(ACME.id);
    expect(await idOfHost(BETA_HOST, context)).toBe(BETA.id);
    expect(await idOfHost(ACME_HOST, context)).toBe(ACME.id);

    expect(directory.askedHosts).toEqual([ACME_HOST, BETA_HOST]);
  });

  it("asks again once the answer is older than its lifetime", async () => {
    const directory = countingDirectory(directoryWithFallback());
    const context = contextOf(UNDER_HOST_SOURCE, directory);

    await idOfHost(ACME_HOST, context);
    vi.advanceTimersByTime(TTL_MS - 1);
    await idOfHost(ACME_HOST, context);
    vi.advanceTimersByTime(2);
    await idOfHost(ACME_HOST, context);

    expect(directory.askedHosts).toEqual([ACME_HOST, ACME_HOST]);
  });

  it("does not keep a failure of the directory", async () => {
    const answers = directoryWithFallback();
    let isFailing = true;
    const asked: string[] = [];
    const directory = {
      resolveHost: (host: string) => {
        asked.push(host);
        return isFailing
          ? Promise.reject(new Error("the directory is down"))
          : answers.resolveHost(host);
      },
      listOrganizations: answers.listOrganizations.bind(answers),
    };
    const context = contextOf(UNDER_HOST_SOURCE, directory);

    await expect(idOfHost(ACME_HOST, context)).rejects.toThrow("down");
    isFailing = false;

    expect(await idOfHost(ACME_HOST, context)).toBe(ACME.id);
    expect(asked).toEqual([ACME_HOST, ACME_HOST]);
  });

  it("keeps one cache per directory, so another world never sees this one's answers", async () => {
    const first = contextOf(UNDER_HOST_SOURCE, directoryWithFallback());
    const second = contextOf(UNDER_HOST_SOURCE, directoryWithoutFallback());

    expect(await idOfHost("unmapped.example", first)).toBe(LEMNARIA.id);
    expect(await idOfHost("unmapped.example", second)).toBe("not-found");
  });

  it("is bounded however many hosts a client invents", async () => {
    const directory = countingDirectory(directoryWithFallback());
    const context = contextOf(UNDER_HOST_SOURCE, directory);
    const bound = 500;

    for (let n = 0; n < bound + 10; n += 1) {
      await idOfHost(`host-${String(n)}.example`, context);
    }
    await idOfHost("host-0.example", context);
    await idOfHost(`host-${String(bound + 9)}.example`, context);

    const askedAboutFirst = directory.askedHosts.filter(
      (host) => host === "host-0.example",
    );
    const askedAboutLast = directory.askedHosts.filter(
      (host) => host === `host-${String(bound + 9)}.example`,
    );
    expect(askedAboutFirst).toHaveLength(2);
    expect(askedAboutLast).toHaveLength(1);
  });
});
