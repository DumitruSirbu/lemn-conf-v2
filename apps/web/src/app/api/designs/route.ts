import {
  KITCHEN_L_DESIGN,
  stampedDesignOf,
  type Design,
} from "@lemnaria/configurator-domain";
import type { OrganizationId, OrganizationKind } from "@lemnaria/persistence";
import { NextResponse, type NextRequest } from "next/server";

import { accountIdToOwnNewDesign } from "@/lib/server/account/design-owner";
import { isCrossSiteRequest } from "@/lib/server/cross-site-request";
import {
  reportDesignFailure,
  reportDesignRefusal,
  reportMintLimit,
  type DesignRefusal,
} from "@/lib/server/design-failure-log";
import { readDesignRouteOrganization } from "@/lib/server/design-route-organization";
import { judgeConsumerMint } from "@/lib/server/entitlement/consumer-mint";
import { organizationOfFailedRequest } from "@/lib/server/organization/organization-of-failed-request";
import { judgeMintRequest } from "@/lib/server/rate-limit/judge-mint-request";
import { limitExemptionOf } from "@/lib/server/rate-limit/limit-exemption";
import { refusalOfWriteLimit } from "@/lib/server/rate-limit/refusal-of-write-limit";
import {
  mintLimitReachedResponse,
  mintUnavailableResponse,
} from "@/lib/server/rate-limit/rate-limited-response";
import { readNewKitchenDefaults } from "@/lib/server/price-dashboard/new-kitchen-defaults";
import { getRepository } from "@/lib/server/repository";
import { resolveVisitorForMint, setVisitorCookie } from "@/lib/server/visitor";
import { mintWriteToken, setWriteTokenCookie } from "@/lib/server/write-token";

/** The one refusal this route can answer: a log-only code, like `writeForbiddenResponse` in
 *  `design-errors.ts`. The response says nothing more than 403, since naming the reason to a caller just refused
 *  would hand back the signal being withheld. */
const CROSS_SITE_MINT_REFUSED: DesignRefusal = {
  code: "CROSS_SITE_MINT_REFUSED",
  status: 403,
};

/**
 * Mints a design row, announcing any failure before the platform swallows its name: without the `try`/`catch` a
 * driver failure on mint reached Next as an unlabelled 500 with only a digest (ADR 0096, Consequences). The error is
 * rethrown untouched and the response is unchanged; only a log line naming the operation, the error and a bounded
 * reason is new. `request` is read for its headers and cookies only, never its body.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  if (isCrossSiteRequest(request)) return await crossSiteMintRefusedResponse();
  // Outside the `try`: a host that resolves to nothing is the framework's `404`, not a mint that failed.
  const requested = await readDesignRouteOrganization("mint");
  if (requested.kind === "refused") return requested.response;
  const { organization, organizationKind } = requested;
  try {
    const refusal = await refusalOfTheLimiter(organization, request);
    if (refusal !== undefined) return refusal;
    return await mintForKind({ organization, organizationKind }, request);
  } catch (error) {
    reportDesignFailure({
      organizationId: organization,
      operation: "mint",
      error,
    });
    throw error;
  }
}

/**
 * Asked after the cross-site guard and before the visitor is read or anything is minted, so a refused mint resolves
 * no visitor, sets no cookie and writes no row. The limiter is outside the mint's work, not inside it. Nothing thrown
 * here is kept: it answers as unavailable.
 *
 * An exempt session (ADR 0187) is neither judged nor counted: it asks for the exemption first, under its own deadline,
 * and any failure of that ask leaves the request judged as it always was. The mint's own session read, which decides
 * who owns the design, stays after this and is not affected by it.
 */
async function refusalOfTheLimiter(
  organization: OrganizationId,
  request: NextRequest,
): Promise<NextResponse | undefined> {
  if (await limitExemptionOf(organization, request.cookies)) return undefined;
  return refusalOfWriteLimit(
    () => judgeMintRequest(organization, request.headers),
    {
      refused: mintLimitReachedResponse,
      unavailable: mintUnavailableResponse,
      reportRefused: (policy) => {
        reportMintLimit({
          kind: "refused",
          organizationId: organization,
          policy,
        });
      },
      reportUnavailable: (cause) => {
        reportMintLimit({
          kind: "unavailable",
          organizationId: organization,
          cause,
        });
      },
    },
  );
}

async function crossSiteMintRefusedResponse(): Promise<NextResponse> {
  reportDesignRefusal({
    organizationId: await organizationOfFailedRequest(),
    operation: "mint",
    refusal: CROSS_SITE_MINT_REFUSED,
  });
  return NextResponse.json(
    { error: "Design mint not authorized." },
    { status: CROSS_SITE_MINT_REFUSED.status },
  );
}

/**
 * The seeded L-kitchen stamped with the new-kitchen defaults, at the fixture's depth: only the browser can move a depth.
 * Read after the guard and the limiter, so a refused mint reads nothing.
 */
async function seededKitchen(organization: OrganizationId): Promise<Design> {
  return stampedDesignOf(
    KITCHEN_L_DESIGN,
    await readNewKitchenDefaults(organization),
  );
}

interface MintingOrganization {
  readonly organization: OrganizationId;
  readonly organizationKind: OrganizationKind;
}

/**
 * Asked after the limiter, so an organization this route cannot place is refused after the limit as every request is.
 * A kind outside the union throws, and the route's own failure answer follows: never treated as "not a consumer".
 */
function mintForKind(
  { organization, organizationKind }: MintingOrganization,
  request: NextRequest,
): Promise<NextResponse> {
  switch (organizationKind) {
    case "consumer":
      return mintForConsumer(organization, request);
    case "manufacturer":
      return mintDesignRow(organization, request, () =>
        accountIdToOwnNewDesign(organization, request.cookies),
      );
    default:
      return Promise.reject(unplacedKindFailure(organizationKind));
  }
}

function unplacedKindFailure(organizationKind: never): Error {
  return new Error(
    `The mint cannot place an organization of kind ${JSON.stringify(organizationKind)}.`,
  );
}

/** A consumer organization's mint: judged, and spent for, before anything is resolved or written. */
async function mintForConsumer(
  organization: OrganizationId,
  request: NextRequest,
): Promise<NextResponse> {
  const judgement = await judgeConsumerMint(organization, request.cookies);
  if (judgement.kind === "refused") return judgement.response;
  const { accountId } = judgement;
  return await mintDesignRow(organization, request, () =>
    Promise.resolve(accountId),
  );
}

/** Mints the first design row and the credential that authorises writing to it (ADR 0019 decision 1): the creating
 *  browser is the only party that ever holds the token. The design's own link opens only in the browser that owns
 *  the visitor cookie (ADR 0114 Amendment H2); a read-only view is a separate share link (Amendment C). The seeded
 *  L-kitchen fixture is the only creation trigger for now.
 *
 *  Every mint issues a fresh visitor value (ADR 0114 Amendment H1, *"Rotate on mint"*): a well-formed one the request
 *  carried is rotated away from, never re-emitted, and the repository moves that browser's rows to the fresh value in
 *  the insert's transaction, so a mint leaves the browser with exactly one identity. `ownerOf` says which account the
 *  design is stored under: a manufacturer's mint made while a verified account is signed in stores that account (ADR
 *  0172 D8), every other is exactly as it was, and a consumer's always names the account it spent for. */
async function mintDesignRow(
  organization: OrganizationId,
  request: NextRequest,
  ownerOf: () => Promise<string | undefined>,
): Promise<NextResponse> {
  const writeToken = mintWriteToken();
  const visitor = resolveVisitorForMint(request);
  const accountId = await ownerOf();
  const { id, revision } = await getRepository(organization).mint({
    design: await seededKitchen(organization),
    writeTokenHash: writeToken.hash,
    visitor: visitor.mintVisitor,
    ...(accountId === undefined ? {} : { accountId }),
  });

  // The token and the visitor value travel in `Set-Cookie` headers only, absent from the JSON body where script
  // could read them and a proxy or log retain them. The revision belongs in the body: without it the first save
  // has no expectation to state.
  const response = NextResponse.json({ id, revision }, { status: 201 });
  setWriteTokenCookie(response, { designId: id, token: writeToken.token });
  setVisitorCookie(response, visitor.value);
  return response;
}
