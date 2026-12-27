import { afterEach, describe, expect, it, vi } from "vitest";

import {
  HOST_LOOKUP_ADMISSION_DEADLINE_MS,
  REFUSES_EVERY_LOOKUP,
  admissionForHost,
} from "@/lib/server/organization/host-miss-allowance";
import type { HostLookupRequest } from "@/lib/server/organization/host-miss-allowance";
import { RATE_LIMIT_READ_DEADLINE_MS } from "@/lib/server/rate-limit/enforce-rate-limit";
import {
  DIRECTORY_MISS_BY_BLOCK_CEILING,
  platformCeilingFigureOf,
} from "@/lib/server/rate-limit/limit-policy";

import { currentPlatformCeilingStore } from "../../../support/platform-ceiling-store";
import { readSource, sourceFilesMatching } from "../server-source-support";

// The miss path's gate (M23 W4b-S3, plan D12 and D18): which hosts are looked up at all, and how a lookup is counted.

const APEX = "sirbu.xyz";
const DIGEST_SECRET =
  "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
const CEILING_FIGURE = platformCeilingFigureOf(DIRECTORY_MISS_BY_BLOCK_CEILING);
const A_NETWORK = "203.0.113.7";
const SAME_BLOCK = "203.0.113.200";
const ANOTHER_BLOCK = "198.51.100.9";

const ENVIRONMENT = {
  TENANT_APEX: APEX,
  DIGEST_SECRET,
  CLIENT_NETWORK_SOURCE: "vercel",
};

function requestOf(
  address: string | null = A_NETWORK,
  environment: Record<string, string> = ENVIRONMENT,
): HostLookupRequest {
  return {
    environment,
    headers: { get: (name) => (name === "x-forwarded-for" ? address : null) },
  };
}

function admissionOf(host: string, request = requestOf()) {
  const admission = admissionForHost(host, request);
  if (admission === undefined) throw new Error(`no admission for ${host}`);
  return admission;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("which hosts the miss path is for", () => {
  it.each([
    ["no apex", "acme.sirbu.xyz", {}],
    ["an apex with one label", "acme.sirbu.xyz", { TENANT_APEX: "xyz" }],
    ["a malformed apex", "acme.sirbu.xyz", { TENANT_APEX: "SIRBU.xyz" }],
    ["the apex itself", APEX, ENVIRONMENT],
    ["a deeper host", `a.b.${APEX}`, ENVIRONMENT],
    ["another domain", "acme.other.example", ENVIRONMENT],
    ["a label that is no subdomain shape", `ab.${APEX}`, ENVIRONMENT],
    ["a label of the punycode marker", `xn--abc.${APEX}`, ENVIRONMENT],
    ["a host with a port left on it", `acme.${APEX}:443`, ENVIRONMENT],
    ["the empty host", "", ENVIRONMENT],
  ])(
    "has no admission for %s: the directory answers as it always did",
    (_name, host, environment) => {
      expect(
        admissionForHost(host, requestOf(A_NETWORK, environment)),
      ).toBeUndefined();
    },
  );

  it("refuses every lookup, with nothing counted, for a reserved label and for the platform's sign-up host", async () => {
    const environment = {
      ...ENVIRONMENT,
      PLATFORM_SIGNUP_HOST: `join.${APEX}`,
    };
    const store = currentPlatformCeilingStore();
    const recording = vi.spyOn(store, "recordHits");

    for (const host of [
      `admin.${APEX}`,
      `www.${APEX}`,
      `signup.${APEX}`,
      `join.${APEX}`,
    ]) {
      const admission = admissionOf(host, requestOf(A_NETWORK, environment));
      expect(admission).toBe(REFUSES_EVERY_LOOKUP);
      expect(await admission.allowsLookup()).toBe(false);
    }

    expect(recording).not.toHaveBeenCalled();
  });

  it("has a counted admission for a one-label host of the apex that is none of those", () => {
    const admission = admissionOf(`acme.${APEX}`);

    expect(admission).not.toBe(REFUSES_EVERY_LOOKUP);
  });
});

describe("the count", () => {
  it("allows up to the ceiling's figure for one network block and refuses past it", async () => {
    const admission = admissionOf(`acme.${APEX}`);

    const answers: boolean[] = [];
    for (let n = 0; n < CEILING_FIGURE + 3; n += 1) {
      answers.push(await admission.allowsLookup());
    }

    expect(answers.filter(Boolean)).toHaveLength(CEILING_FIGURE);
    expect(answers.slice(CEILING_FIGURE)).toEqual([false, false, false]);
  });

  it("counts a block once whatever the address and whatever the host, and another block apart", async () => {
    for (let n = 0; n < CEILING_FIGURE; n += 1) {
      await admissionOf(
        `h${String(n)}a.${APEX}`,
        requestOf(A_NETWORK),
      ).allowsLookup();
    }

    expect(
      await admissionOf(`other.${APEX}`, requestOf(SAME_BLOCK)).allowsLookup(),
    ).toBe(false);
    expect(
      await admissionOf(
        `other.${APEX}`,
        requestOf(ANOTHER_BLOCK),
      ).allowsLookup(),
    ).toBe(true);
  });

  it("counts one hit for each ask, in the miss ceiling's own bucket", async () => {
    const store = currentPlatformCeilingStore();
    const recording = vi.spyOn(store, "recordHits");

    await admissionOf(`acme.${APEX}`).allowsLookup();

    expect(recording).toHaveBeenCalledTimes(1);
  });
});

describe("what it never allows", () => {
  it("refuses when the counter's store rejects, and when it is late, at the deadline and not before", async () => {
    vi.useFakeTimers();
    const store = currentPlatformCeilingStore();
    vi.spyOn(store, "recordHits").mockRejectedValueOnce(new Error("down"));
    expect(await admissionOf(`acme.${APEX}`).allowsLookup()).toBe(false);

    vi.spyOn(store, "recordHits").mockImplementation(
      () => new Promise<never>(() => undefined),
    );
    let isSettled = false;
    const late = admissionOf(`acme.${APEX}`)
      .allowsLookup()
      .then((answer) => {
        isSettled = true;
        return answer;
      });
    await vi.advanceTimersByTimeAsync(HOST_LOOKUP_ADMISSION_DEADLINE_MS - 1);
    expect(isSettled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(await late).toBe(false);
  });

  it.each([
    [
      "a misconfigured network source",
      { ...ENVIRONMENT, CLIENT_NETWORK_SOURCE: "cloudflare" },
    ],
    [
      "no digest secret",
      { TENANT_APEX: APEX, CLIENT_NETWORK_SOURCE: "vercel" },
    ],
    [
      "a ceiling flag beside a network source",
      { ...ENVIRONMENT, LEMNARIA_E2E_RATE_LIMIT_POLICY: "1" },
    ],
  ])("refuses, counting nothing, under %s", async (_name, environment) => {
    const store = currentPlatformCeilingStore();
    const recording = vi.spyOn(store, "recordHits");

    const isAllowed = await admissionOf(
      `acme.${APEX}`,
      requestOf(A_NETWORK, environment),
    ).allowsLookup();

    expect(isAllowed).toBe(false);
    expect(recording).not.toHaveBeenCalled();
  });

  it("refuses when the limiter cannot be loaded, and the gate for other hosts is unaffected", async () => {
    vi.resetModules();
    vi.doMock("@/lib/server/rate-limit/enforce-platform-ceiling", () => {
      throw new Error("the limiter could not load");
    });
    try {
      const fresh = await import(
        "@/lib/server/organization/host-miss-allowance"
      );
      const admission = fresh.admissionForHost(`acme.${APEX}`, requestOf());

      expect(await admission?.allowsLookup()).toBe(false);
      expect(
        fresh.admissionForHost(`a.b.${APEX}`, requestOf()),
      ).toBeUndefined();
    } finally {
      vi.doUnmock("@/lib/server/rate-limit/enforce-platform-ceiling");
      vi.resetModules();
    }
  });
});

describe("the module", () => {
  it("holds the deadline the limiter's own read deadline holds", () => {
    expect(HOST_LOOKUP_ADMISSION_DEADLINE_MS).toBe(RATE_LIMIT_READ_DEADLINE_MS);
  });

  it("imports no part of the limiter statically, so a limiter that cannot load never takes the host path with it", () => {
    const source = readSource("lib/server/organization/host-miss-allowance.ts");
    const staticImports = [
      ...source.matchAll(/^import\s+(?!type\b)[^;]*?from\s+"([^"]+)";/gms),
    ].map((match) => match[1] ?? "");

    expect(
      staticImports.filter((path) =>
        /rate-limit|digest|persistence/.test(path),
      ),
    ).toEqual([]);
    expect(staticImports).toContain(
      "@/lib/server/organization/tenant-subdomain-host",
    );
    expect(source).toContain(
      'import("@/lib/server/rate-limit/enforce-platform-ceiling")',
    );
  });

  it("is imported by the resolver and, for its types, by the snapshot and its instance, and writes no line", () => {
    expect(
      sourceFilesMatching(
        /from "@\/lib\/server\/organization\/host-miss-allowance"/,
      ).sort(),
    ).toEqual([
      "lib/server/organization/organization-directory-instance.ts",
      "lib/server/organization/organization-of-request.ts",
      "lib/server/organization/snapshot-organization-directory.ts",
    ]);
    expect(
      readSource("lib/server/organization/host-miss-allowance.ts"),
    ).not.toMatch(/console/);
  });
});
