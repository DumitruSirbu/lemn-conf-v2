import "server-only";

import type {
  Organization,
  OrganizationId,
  OrganizationKind,
} from "@lemnaria/persistence";
import { notFound, unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";

import { readOrganizationOrRefuse } from "@/lib/server/organization/read-organization-or-refuse";
import {
  OrganizationSuspendedError,
  resolveRequestOrganization,
} from "@/lib/server/organization/request-organization";
import { unplacedKindFailure } from "@/lib/server/organization/unplaced-kind-failure";
import {
  getPaymentConfiguration,
  type PaymentsOn,
} from "@/lib/server/payments/payment-gateway-instance";
import {
  reportUnavailablePayments,
  reportUnresolvedPaymentOrganization,
} from "@/lib/server/payments/payment-log";

// The one gate of every payment route and page (M22 plan D20): the organization by host, then its kind, then the
// payment configuration. Nothing of a request is read before it admits, so that an address that is off cannot be told
// from one that does not exist.

export interface AdmittedPayments {
  readonly kind: "admitted";
  /** A consumer organization: the only kind a payment store may be asked for. */
  readonly organization: OrganizationId;
  readonly payments: PaymentsOn;
}

/** `absent` is answered as an address that does not exist. */
export type PaymentRouteAdmission =
  | AdmittedPayments
  | { readonly kind: "absent" }
  | { readonly kind: "unavailable"; readonly response: NextResponse };

export type PaymentPageAdmission =
  | AdmittedPayments
  | { readonly kind: "unavailable" };

type PaymentStanding =
  | AdmittedPayments
  | { readonly kind: "absent" }
  | { readonly kind: "unavailable" };

const ABSENT = Object.freeze({ kind: "absent" } as const);
const UNAVAILABLE = Object.freeze({ kind: "unavailable" } as const);
const UNAVAILABLE_STATUS = 503;

/** An unmapped host ends in the framework's `404`, which passes through. */
export async function admitPaymentRoute(): Promise<PaymentRouteAdmission> {
  const read = await readOrganizationOrRefuse({
    report: reportUnresolvedPaymentOrganization,
    unavailable: () => emptyPaymentAnswer(UNAVAILABLE_STATUS),
  });
  if (read.kind === "refused") {
    return { kind: "unavailable", response: read.response };
  }
  const standing = standingOf(read.organization, read.organizationKind);
  if (standing.kind !== "unavailable") return standing;
  return {
    kind: "unavailable",
    response: emptyPaymentAnswer(UNAVAILABLE_STATUS),
  };
}

/** A page that is absent is the framework's `404`, thrown before anything of the caller is read. */
export async function admitPaymentPage(): Promise<PaymentPageAdmission> {
  const organization = await organizationOfPage();
  if (organization === undefined) return UNAVAILABLE;
  const standing = standingOf(organization.id, organization.kind);
  if (standing.kind === "absent") notFound();
  return standing;
}

/** A payment route's answer with no body, which nothing may store. */
export function emptyPaymentAnswer(status: number): NextResponse {
  return new NextResponse(null, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

// The kind is placed before the configuration is read, so a manufacturer never meets a payment error.
function standingOf(
  organization: OrganizationId,
  organizationKind: OrganizationKind,
): PaymentStanding {
  switch (organizationKind) {
    case "manufacturer":
      return ABSENT;
    case "consumer":
      return consumerStanding(organization);
    default:
      throw unplacedKindFailure("The payment gate", organizationKind);
  }
}

function consumerStanding(organization: OrganizationId): PaymentStanding {
  try {
    const payments = getPaymentConfiguration();
    if (payments.kind !== "on") return ABSENT;
    return { kind: "admitted", organization, payments };
  } catch (failure) {
    reportUnavailablePayments({ organizationId: organization, failure });
    return UNAVAILABLE;
  }
}

/** Nothing when it cannot be told; the framework's `404` and a suspended organization are let through. */
async function organizationOfPage(): Promise<Organization | undefined> {
  try {
    return await resolveRequestOrganization();
  } catch (failure) {
    unstable_rethrow(failure);
    if (failure instanceof OrganizationSuspendedError) throw failure;
    reportUnresolvedPaymentOrganization(failure);
    return undefined;
  }
}
