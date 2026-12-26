import fc from "fast-check";
import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import { describe, expect, it } from "vitest";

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
const STATUS_HOST = "status.example";

const UNDER_HOST_SOURCE = { [TRUSTED_HOST_SOURCE_VARIABLE]: "host" };
const UNDER_NO_SOURCE = {};

function directoryWithOrganizationOfStatus(
  status: string,
): FakeOrganizationDirectory {
  return new FakeOrganizationDirectory({
    organizations: [LEMNARIA, { ...ACME, status }],
    domains: [{ host: STATUS_HOST, organizationId: ACME.id }],
  });
}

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

describe("the organization's status (D9)", () => {
  it("resolves an active organization", async () => {
    expect(await idOfHost(ACME_HOST)).toBe(ACME.id);
  });

  it("answers a mapped suspended host as suspended, never as the fallback that is present", async () => {
    const outcome = await resolveOrganizationOfRequest(
      readerOf(SUSPENDED_HOST),
      contextOf(UNDER_HOST_SOURCE, directoryWithFallback()),
    );

    expect(outcome).toEqual({ status: "suspended" });
  });

  it.each([["archived"], ["Suspended"], ["SUSPENDED"], [" suspended"], [""]])(
    "answers status %j as not found: only the exact names `active` and `suspended` are told apart",
    async (status) => {
      const directory = directoryWithOrganizationOfStatus(status);

      expect(
        await idOfHost(STATUS_HOST, contextOf(UNDER_HOST_SOURCE, directory)),
      ).toBe("not-found");
    },
  );

  it("answers a suspended fallback as suspended for an unmapped host", async () => {
    const directory = new FakeOrganizationDirectory({
      organizations: [{ ...LEMNARIA, status: "suspended" }],
      domains: [],
    });

    expect(
      await idOfHost(
        "unmapped.example",
        contextOf(UNDER_HOST_SOURCE, directory),
      ),
    ).toBe("suspended");
  });
});

describe("the answer is the caller's to keep", () => {
  it("asks the directory once for each request, remembering nothing itself", async () => {
    const directory = countingDirectory(directoryWithFallback());
    const context = contextOf(UNDER_HOST_SOURCE, directory);

    await idOfHost(ACME_HOST, context);
    await idOfHost(`${ACME_HOST.toUpperCase()}.:443`, context);

    expect(directory.askedHosts).toEqual([ACME_HOST, ACME_HOST]);
  });

  it("lets a failure of the directory through, and keeps none for the next request", async () => {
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

    await expect(idOfHost(ACME_HOST, context)).rejects.toThrow("down");
    isFailing = false;

    expect(await idOfHost(ACME_HOST, context)).toBe(ACME.id);
  });

  it("hands the next caller an organization unchanged by what the last one tried to write, though the directory shares one object", async () => {
    const shared = publicFieldsOf(ACME);
    const directory = {
      resolveHost: () => Promise.resolve(shared),
      listOrganizations: () => Promise.resolve([]),
    };
    const context = contextOf(UNDER_HOST_SOURCE, directory);
    const first = await resolveOrganizationOfRequest(
      readerOf(ACME_HOST),
      context,
    );
    if (first.status !== "resolved")
      throw new Error("expected a resolved outcome");

    expect(() => {
      (first.organization as { slug: string }).slug = "edited";
    }).toThrow(TypeError);
    const second = await resolveOrganizationOfRequest(
      readerOf(ACME_HOST),
      context,
    );

    expect(second).toEqual({
      status: "resolved",
      organization: publicFieldsOf(ACME),
    });
    expect(shared).toEqual(publicFieldsOf(ACME));
  });

  it("answers not found and suspended with objects no caller can edit", async () => {
    const notFound = await resolveOrganizationOfRequest(
      readerOf("unmapped.example"),
      contextOf(UNDER_HOST_SOURCE, directoryWithoutFallback()),
    );
    const suspended = await resolveOrganizationOfRequest(
      readerOf(SUSPENDED_HOST),
      contextOf(UNDER_HOST_SOURCE, directoryWithFallback()),
    );

    expect(Object.isFrozen(notFound)).toBe(true);
    expect(Object.isFrozen(suspended)).toBe(true);
  });
});

describe("the sign-up host (M23 W5-S2)", () => {
  const SIGN_UP_HOST = "signup.platform.example";
  const SURFACE_VARIABLES = {
    ...UNDER_HOST_SOURCE,
    PLATFORM_SIGNUP_HOST: SIGN_UP_HOST,
  };

  it.each([
    ["as configured", SIGN_UP_HOST],
    ["in upper case with a port", "SIGNUP.Platform.example:4330"],
    ["with a trailing dot", `${SIGN_UP_HOST}.`],
  ])(
    "written %s belongs to no organization, though a fallback exists, and asks no directory",
    async (_spelling, host) => {
      const directory = countingDirectory(directoryWithFallback());

      const outcome = await resolveOrganizationOfRequest(readerOf(host), {
        environment: SURFACE_VARIABLES,
        directory,
      });

      expect(outcome).toEqual({ status: "not-found" });
      expect(directory.askedHosts).toEqual([]);
    },
  );

  it("being configured changes nothing for a mapped host, an unmapped host or a host under the sign-up host", async () => {
    const context = contextOf(SURFACE_VARIABLES);

    expect(await idOfHost(ACME_HOST, context)).toBe(ACME.id);
    expect(await idOfHost("unmapped.example", context)).toBe(LEMNARIA.id);
    expect(await idOfHost(`x.${SIGN_UP_HOST}`, context)).toBe(LEMNARIA.id);
  });

  it("is not looked for with no host source: the fallback answers and no header is read", async () => {
    const context = contextOf({ PLATFORM_SIGNUP_HOST: SIGN_UP_HOST });

    expect(await idOfHost(SIGN_UP_HOST, context)).toBe(LEMNARIA.id);
  });
});
