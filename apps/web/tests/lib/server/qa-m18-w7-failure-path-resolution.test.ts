import {
  DashboardStoreError,
  OrganizationDirectoryError,
} from "@lemnaria/persistence";
import { notFound, redirect } from "next/navigation";
import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { answerUnavailableOnFailureOfRequest } from "@/lib/server/account/account-request";
import { UNRESOLVED_ORGANIZATION } from "@/lib/server/organization/log-organization";
import { organizationOfFailedRequest } from "@/lib/server/organization/organization-of-failed-request";
import { HostSourceMisconfiguredError } from "@/lib/server/organization/request-organization";
import { absorbStoreFailure } from "@/lib/server/price-dashboard/admitted-failure";
import { DashboardStateUnreadableError } from "@/lib/server/price-dashboard/dashboard-state";

import { ACME, BETA } from "./organization/directory-for-tests";

/**
 * M18 W7 QA probes 2, 5 and 9 (C3.2, §9.1 "unresolved reachable from a path that had resolved"). The failure path reads
 * the request's organization only when a line is about to be written, and writes `unresolved` only when that read itself
 * failed.
 */
const resolution = vi.hoisted(() => ({
  resolve: undefined as unknown as () => Promise<{ id: number }>,
  asked: 0,
}));

vi.mock("@/lib/server/organization/request-organization", async (original) => ({
  ...(await original<
    typeof import("@/lib/server/organization/request-organization")
  >()),
  resolveRequestOrganization: () => {
    resolution.asked += 1;
    return resolution.resolve();
  },
}));

const contactSpies = vi.hoisted(() => ({
  submitContact: vi.fn(),
  admitContactRequest: vi.fn(),
  reportContactRefused: vi.fn(),
}));

vi.mock("@/lib/server/contact/submit-contact", () => ({
  submitContact: contactSpies.submitContact,
}));
vi.mock("@/lib/server/contact/contact-production-ports", () => ({
  admitContactRequest: contactSpies.admitContactRequest,
}));
vi.mock("@/lib/server/contact/contact-log", async (original) => ({
  ...(await original<typeof import("@/lib/server/contact/contact-log")>()),
  reportContactRefused: contactSpies.reportContactRefused,
}));

const contactRoute = await import(
  "../../../src/app/api/contact-submissions/route"
);

/** Rejects with anything at all: the resolver's failures are not all `Error`s. */
function rejectedWith(reason: unknown): Promise<never> {
  return Promise.reject(reason as Error);
}

const SECRET_IN_A_FAILURE = "postgres://owner:s3cr3t@db.invalid/neon";
const EVENT = "staff-prices";

let errors: unknown[][];
let warnings: unknown[][];

beforeEach(() => {
  resolution.asked = 0;
  resolution.resolve = () => Promise.resolve({ id: ACME.id });
  errors = [];
  warnings = [];
  vi.spyOn(console, "error").mockImplementation((...parts: unknown[]) => {
    errors.push(parts);
  });
  vi.spyOn(console, "warn").mockImplementation((...parts: unknown[]) => {
    warnings.push(parts);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function everythingWritten(): string {
  return JSON.stringify([...errors, ...warnings]);
}

function thrownBy(throwing: () => never): unknown {
  try {
    throwing();
  } catch (failure) {
    return failure;
  }
  throw new Error("The function did not throw.");
}

const RESOLVER_FAILURES: readonly (readonly [string, () => unknown])[] = [
  ["an unmapped host (the framework's 404)", () => thrownBy(() => notFound())],
  ["a redirect", () => thrownBy(() => redirect("/elsewhere"))],
  ["a misconfigured host source", () => new HostSourceMisconfiguredError()],
  [
    "a directory that cannot be asked",
    () => new OrganizationDirectoryError("unavailable"),
  ],
  [
    "a directory whose connection variable is wrong",
    () => new OrganizationDirectoryError("misconfigured"),
  ],
  [
    "a plain error carrying a connection string",
    () => new Error(SECRET_IN_A_FAILURE),
  ],
  ["a rejection that is not an Error", () => "just text"],
  ["a null rejection", () => null],
];

describe("the organization a failure line is about (probe 5)", () => {
  it("is the id the request resolves to, and it asks once for each line", async () => {
    resolution.resolve = () => Promise.resolve({ id: BETA.id });

    await expect(organizationOfFailedRequest()).resolves.toBe(BETA.id);
    await expect(organizationOfFailedRequest()).resolves.toBe(BETA.id);
    expect(resolution.asked).toBe(2);
  });

  it.each(RESOLVER_FAILURES)(
    "is `unresolved`, and nothing else, when the resolver stops with %s",
    async (_name, makeFailure) => {
      resolution.resolve = () => rejectedWith(makeFailure());

      await expect(organizationOfFailedRequest()).resolves.toBe(
        UNRESOLVED_ORGANIZATION,
      );
    },
  );

  it("is a number for a resolved organization and the constant text otherwise, never organization 2 by default", async () => {
    resolution.resolve = () => Promise.reject(new Error("down"));
    const unresolved = await organizationOfFailedRequest();
    resolution.resolve = () => Promise.resolve({ id: BETA.id });
    const resolved = await organizationOfFailedRequest();

    expect(unresolved).toBe("unresolved");
    expect(resolved).not.toBe(2);
    expect(resolved).toBe(BETA.id);
  });
});

describe("answerUnavailableOnFailureOfRequest (probe 5)", () => {
  function unavailable503(): Promise<NextResponse> {
    return Promise.resolve(NextResponse.json({ ok: true }));
  }

  it("asks the resolver for nothing when the work succeeds: it resolves only on failure", async () => {
    const answer = await answerUnavailableOnFailureOfRequest(
      EVENT,
      unavailable503,
    );

    expect(answer.status).toBe(200);
    expect(resolution.asked).toBe(0);
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it("asks the resolver after the work has run, so the route's own steps keep their order", async () => {
    const order: string[] = [];
    resolution.resolve = () => {
      order.push("resolve");
      return Promise.resolve({ id: ACME.id });
    };

    await answerUnavailableOnFailureOfRequest(EVENT, () => {
      order.push("work");
      return Promise.reject(new Error("store down"));
    });

    expect(order).toEqual(["work", "resolve"]);
  });

  it("answers 503 and names the resolved organization when the work fails", async () => {
    resolution.resolve = () => Promise.resolve({ id: BETA.id });

    const answer = await answerUnavailableOnFailureOfRequest(EVENT, () =>
      Promise.reject(new Error(SECRET_IN_A_FAILURE)),
    );

    expect(answer.status).toBe(503);
    expect(everythingWritten()).toContain(
      `"organizationId":${String(BETA.id)}`,
    );
    expect(everythingWritten()).not.toContain("unresolved");
    expect(everythingWritten()).not.toContain("s3cr3t");
  });

  it.each(RESOLVER_FAILURES)(
    "still answers 503, with `unresolved` on its line and none of the failure's text, when the resolver stops with %s",
    async (_name, makeFailure) => {
      resolution.resolve = () => rejectedWith(makeFailure());

      const answer = await answerUnavailableOnFailureOfRequest(EVENT, () =>
        Promise.reject(new Error(SECRET_IN_A_FAILURE)),
      );

      expect(answer.status).toBe(503);
      expect(everythingWritten()).toContain('"organizationId":"unresolved"');
      expect(everythingWritten()).not.toContain("s3cr3t");
      expect(everythingWritten()).not.toContain(SECRET_IN_A_FAILURE);
    },
  );

  it.each([
    ["notFound", () => thrownBy(() => notFound())],
    ["redirect", () => thrownBy(() => redirect("/elsewhere"))],
  ])(
    "lets the framework's %s pass through: no 503, no line, and the resolver is never asked",
    async (_name, makeFailure) => {
      const thrown = makeFailure();

      await expect(
        answerUnavailableOnFailureOfRequest(EVENT, () => rejectedWith(thrown)),
      ).rejects.toBe(thrown);
      expect(resolution.asked).toBe(0);
      expect(errors).toEqual([]);
      expect(warnings).toEqual([]);
    },
  );

  it("writes `unresolved` only on a path that failed to resolve: a resolved request's line never says it", async () => {
    await answerUnavailableOnFailureOfRequest(EVENT, () =>
      Promise.reject(new Error("store down")),
    );
    resolution.resolve = () => Promise.reject(new Error("directory down"));
    await answerUnavailableOnFailureOfRequest(EVENT, () =>
      Promise.reject(new Error("store down")),
    );

    const organizations = [...errors, ...warnings].map(
      ([, line]) => (line as { organizationId?: unknown }).organizationId,
    );
    expect(organizations).toEqual([ACME.id, "unresolved"]);
  });
});

describe("a store failure on an admitted page when the organization cannot then be told (probe 2)", () => {
  const STORE_FAILURE = new DashboardStoreError(
    "read the price draft",
    "database",
  );

  it("names the organization on the one line it writes, with the store's facts and nothing else", async () => {
    resolution.resolve = () => Promise.resolve({ id: BETA.id });

    await absorbStoreFailure(STORE_FAILURE);

    expect(errors).toEqual([
      [
        "[price-book]",
        {
          event: "no-price-book",
          organizationId: BETA.id,
          cause: "store-failed",
          operation: "read the price draft",
          kind: "database",
        },
      ],
    ]);
  });

  it("lets the framework's 404 through, so the visitor sees not-found, and writes no price-book line", async () => {
    const missing = thrownBy(() => notFound());
    resolution.resolve = () => rejectedWith(missing);

    await expect(absorbStoreFailure(STORE_FAILURE)).rejects.toBe(missing);
    expect(errors).toEqual([]);
  });

  it.each([
    ["a directory outage", () => new OrganizationDirectoryError("unavailable")],
    ["a misconfigured host source", () => new HostSourceMisconfiguredError()],
    ["a plain error", () => new Error(SECRET_IN_A_FAILURE)],
  ])(
    "absorbs the store failure and writes it with `unresolved` when the resolver stops with %s: the page answers unavailable, not the error boundary",
    async (_name, makeFailure) => {
      resolution.resolve = () => rejectedWith(makeFailure());

      await expect(absorbStoreFailure(STORE_FAILURE)).resolves.toBeUndefined();
      expect(errors).toEqual([
        [
          "[price-book]",
          {
            event: "no-price-book",
            organizationId: UNRESOLVED_ORGANIZATION,
            cause: "store-failed",
            operation: "read the price draft",
            kind: "database",
          },
        ],
      ]);
      expect(everythingWritten()).not.toContain("s3cr3t");
    },
  );

  it("writes an unreadable state with `unresolved` too, when the resolver stops with a directory outage", async () => {
    resolution.resolve = () =>
      rejectedWith(new OrganizationDirectoryError("unavailable"));

    await expect(
      absorbStoreFailure(new DashboardStateUnreadableError("draft")),
    ).resolves.toBeUndefined();
    expect(JSON.stringify(errors)).toContain('"organizationId":"unresolved"');
  });

  it("still throws a defect that is neither a store's failure nor an unreadable state, without asking the resolver", async () => {
    const defect = new TypeError("a defect of ours");

    await expect(absorbStoreFailure(defect)).rejects.toBe(defect);
    expect(resolution.asked).toBe(0);
  });
});

describe("a refused contact request when the organization cannot be told (probe 9)", () => {
  const BODY_BOUND_BYTES = 8 * 1024;
  const JSON_HEADERS = { "content-type": "application/json" };

  const REFUSED_REQUESTS: readonly (readonly [
    string,
    string,
    () => NextRequest,
  ])[] = [
    [
      "cross-site",
      "CONTACT_CROSS_SITE",
      () =>
        new NextRequest("https://lemnaria.test/api/contact-submissions", {
          method: "POST",
          headers: { ...JSON_HEADERS, "sec-fetch-site": "cross-site" },
          body: "{}",
        }),
    ],
    [
      "media type",
      "CONTACT_NOT_JSON",
      () =>
        new NextRequest("https://lemnaria.test/api/contact-submissions", {
          method: "POST",
          headers: { "content-type": "text/plain" },
          body: "{}",
        }),
    ],
    [
      "body size",
      "CONTACT_BODY_TOO_LARGE",
      () =>
        new NextRequest("https://lemnaria.test/api/contact-submissions", {
          method: "POST",
          headers: JSON_HEADERS,
          body: "x".repeat(BODY_BOUND_BYTES + 1),
        }),
    ],
  ];

  async function refusalOf(
    makeRequest: () => NextRequest,
  ): Promise<{ status: number; body: unknown }> {
    const answer = await contactRoute.POST(makeRequest());
    return { status: answer.status, body: await answer.json() };
  }

  beforeEach(() => {
    contactSpies.submitContact.mockClear();
    contactSpies.admitContactRequest.mockClear();
    contactSpies.reportContactRefused.mockClear();
  });

  it.each(REFUSED_REQUESTS)(
    "%s: a healthy resolver is asked once, for the line, and the request is refused unadmitted",
    async (_name, code, makeRequest) => {
      resolution.resolve = () => Promise.resolve({ id: BETA.id });

      const { status } = await refusalOf(makeRequest);

      expect(status).toBeGreaterThanOrEqual(400);
      expect(resolution.asked).toBe(1);
      expect(contactSpies.reportContactRefused).toHaveBeenCalledExactlyOnceWith(
        {
          organizationId: BETA.id,
          code,
        },
      );
      expect(contactSpies.admitContactRequest).not.toHaveBeenCalled();
      expect(contactSpies.submitContact).not.toHaveBeenCalled();
    },
  );

  describe.each(REFUSED_REQUESTS)("%s", (_name, code, makeRequest) => {
    it.each(RESOLVER_FAILURES)(
      "refuses exactly as it does for a healthy resolver, never admits, and names `unresolved`, when the resolver stops with %s",
      async (_failure, makeFailure) => {
        resolution.resolve = () => Promise.resolve({ id: ACME.id });
        const healthy = await refusalOf(makeRequest);
        contactSpies.reportContactRefused.mockClear();
        resolution.resolve = () => rejectedWith(makeFailure());

        const refused = await refusalOf(makeRequest);

        expect(refused).toEqual(healthy);
        expect(
          contactSpies.reportContactRefused,
        ).toHaveBeenCalledExactlyOnceWith({
          organizationId: UNRESOLVED_ORGANIZATION,
          code,
        });
        expect(contactSpies.admitContactRequest).not.toHaveBeenCalled();
        expect(contactSpies.submitContact).not.toHaveBeenCalled();
        expect(JSON.stringify(refused.body)).not.toContain("s3cr3t");
      },
    );
  });

  it("admits a well-formed same-site JSON request that the resolver can place, as the control for the refusals above", async () => {
    resolution.resolve = () => Promise.resolve({ id: ACME.id });
    contactSpies.admitContactRequest.mockResolvedValue({
      kind: "limited",
      answer: NextResponse.json({ limited: true }, { status: 429 }),
    });

    const answer = await contactRoute.POST(
      new NextRequest("https://lemnaria.test/api/contact-submissions", {
        method: "POST",
        headers: JSON_HEADERS,
        body: "{}",
      }),
    );

    expect(answer.status).toBe(429);
    expect(contactSpies.admitContactRequest).toHaveBeenCalledOnce();
    expect(contactSpies.reportContactRefused).not.toHaveBeenCalled();
  });
});
