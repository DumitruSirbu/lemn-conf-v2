import { NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readDesignRouteOrganization } from "@/lib/server/design-route-organization";
import { readRouteOrganization } from "@/lib/server/account/route-organization";
import { readOrganizationOrRefuse } from "@/lib/server/organization/read-organization-or-refuse";

import {
  serveRequestsAsConsumerOrganization,
  serveRequestsFrom,
  setRequestHeaders,
  useOrganizationDirectory,
} from "../../../support/request-world";
import {
  ACME,
  ACME_HOST,
  CONSUMER,
  LEMNARIA,
  SUSPENDED_HOST,
  directoryWithFallback,
  directoryWithoutFallback,
} from "./directory-for-tests";

const NO_REFUSAL_WANTED = {
  report: () => {
    throw new Error("the resolver should have told the organization");
  },
  unavailable: () => {
    throw new Error("the resolver should have told the organization");
  },
};

describe("the organization a route reads", () => {
  it("answers the kind of a consumer organization beside its id", async () => {
    serveRequestsAsConsumerOrganization();

    const answer = await readOrganizationOrRefuse(NO_REFUSAL_WANTED);

    expect(answer).toEqual({
      kind: "organization",
      organization: CONSUMER.id,
      organizationKind: "consumer",
      slug: CONSUMER.slug,
    });
  });

  it("answers the kind of a manufacturer organization, Lemnaria, for a host the fallback serves", async () => {
    setRequestHeaders({ host: "unmapped.example" });

    const answer = await readOrganizationOrRefuse(NO_REFUSAL_WANTED);

    expect(answer).toEqual({
      kind: "organization",
      organization: LEMNARIA.id,
      organizationKind: "manufacturer",
      slug: LEMNARIA.slug,
    });
  });

  it("answers the same kind through the design routes' wrapper", async () => {
    serveRequestsAsConsumerOrganization();

    const answer = await readDesignRouteOrganization("mint");

    expect(answer).toMatchObject({
      kind: "organization",
      organization: CONSUMER.id,
      organizationKind: "consumer",
    });
  });

  it("answers the same kind through the account routes' wrapper", async () => {
    serveRequestsAsConsumerOrganization();

    const answer = await readRouteOrganization("kitchen-duplicate");

    expect(answer).toMatchObject({
      kind: "organization",
      organization: CONSUMER.id,
      organizationKind: "consumer",
    });
  });

  it("still answers the route's own refusal, with no kind, when the directory cannot be asked", async () => {
    useOrganizationDirectory({
      resolveHost: () => Promise.reject(new Error("directory down")),
      listOrganizations: () => Promise.reject(new Error("directory down")),
    });
    serveRequestsFrom("any.example");
    const unavailable = NextResponse.json({}, { status: 503 });

    const answer = await readOrganizationOrRefuse({
      report: () => undefined,
      unavailable: () => unavailable,
    });

    expect(answer).toEqual({ kind: "refused", response: unavailable });
  });

  it("still lets the framework's not-found answer through for a host that resolves to nothing", async () => {
    useOrganizationDirectory(directoryWithoutFallback());
    serveRequestsFrom("unmapped.example");

    await expect(
      readOrganizationOrRefuse(NO_REFUSAL_WANTED),
    ).rejects.toMatchObject({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
  });
});

/**
 * M23 W1 S3: what a route reads before it judges any limit. Over the real resolver and a world's directory: a
 * suspended organization is the route's own `503` and is not a failure, so `report` writes nothing; every other thing
 * that stops the resolver is reported as before; the framework's `404` still passes through.
 */
const UNAVAILABLE_STATUS = 503;
const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404";

let reported: unknown[];
const refusal = () => ({
  report: (failure: unknown) => {
    reported.push(failure);
  },
  unavailable: () => new NextResponse(null, { status: UNAVAILABLE_STATUS }),
});

describe("readOrganizationOrRefuse", () => {
  beforeEach(() => {
    reported = [];
    useOrganizationDirectory(directoryWithFallback());
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("answers the organization of an active host", async () => {
    serveRequestsFrom(ACME_HOST);

    const read = await readOrganizationOrRefuse(refusal());

    expect(read).toEqual({
      kind: "organization",
      organization: ACME.id,
      organizationKind: ACME.kind,
      slug: ACME.slug,
    });
    expect(reported).toEqual([]);
  });

  it("answers the slug of the one resolution, asking the directory once", async () => {
    serveRequestsFrom(ACME_HOST);
    const directory = directoryWithFallback();
    const resolveHost = vi.spyOn(directory, "resolveHost");
    useOrganizationDirectory(directory);

    const read = await readOrganizationOrRefuse(refusal());

    expect(read).toMatchObject({ kind: "organization", slug: "acme" });
    expect(resolveHost).toHaveBeenCalledTimes(1);
  });

  it("refuses a suspended organization with the route's own 503 and reports no failure", async () => {
    serveRequestsFrom(SUSPENDED_HOST);

    const read = await readOrganizationOrRefuse(refusal());

    expect(read.kind).toBe("refused");
    if (read.kind === "refused") {
      expect(read.response.status).toBe(UNAVAILABLE_STATUS);
    }
    expect(reported).toEqual([]);
  });

  it("refuses a directory that cannot be asked with the same 503, and reports the failure once", async () => {
    const failure = new Error("the directory is down");
    serveRequestsFrom(ACME_HOST);
    useOrganizationDirectory({
      resolveHost: () => Promise.reject(failure),
      listOrganizations: () => Promise.reject(failure),
    });

    const read = await readOrganizationOrRefuse(refusal());

    expect(read.kind).toBe("refused");
    expect(reported).toEqual([failure]);
  });

  it("refuses a host source that names no source with the same 503, and reports the failure once", async () => {
    serveRequestsFrom(ACME_HOST);
    vi.stubEnv("TRUSTED_HOST_SOURCE", "not-a-host-source");

    const read = await readOrganizationOrRefuse(refusal());

    expect(read.kind).toBe("refused");
    expect(reported).toHaveLength(1);
  });

  it("lets the framework's 404 for a host nobody mapped pass through, and reports nothing", async () => {
    useOrganizationDirectory(directoryWithoutFallback());
    serveRequestsFrom("unmapped.example");

    const outcome: unknown = await readOrganizationOrRefuse(refusal()).catch(
      (thrown: unknown) => thrown,
    );

    expect(outcome).toMatchObject({ digest: NOT_FOUND_DIGEST });
    expect(reported).toEqual([]);
  });
});
