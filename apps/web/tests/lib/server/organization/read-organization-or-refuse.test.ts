import { NextResponse } from "next/server";
import { describe, expect, it } from "vitest";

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
  CONSUMER,
  LEMNARIA,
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
    });
  });

  it("answers the kind of a manufacturer organization, Lemnaria, for a host the fallback serves", async () => {
    setRequestHeaders({ host: "unmapped.example" });

    const answer = await readOrganizationOrRefuse(NO_REFUSAL_WANTED);

    expect(answer).toEqual({
      kind: "organization",
      organization: LEMNARIA.id,
      organizationKind: "manufacturer",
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
