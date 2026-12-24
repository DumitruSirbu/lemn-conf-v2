import "server-only";

import type { NextResponse } from "next/server";

import {
  reportDesignRefusal,
  reportPresetReadFailureOnce,
  type DesignOperation,
  type DesignRefusal,
  type PresetReadOperation,
} from "@/lib/server/design-failure-log";
import { UNRESOLVED_ORGANIZATION } from "@/lib/server/organization/log-organization";
import {
  readOrganizationOrRefuse,
  type OrganizationOrRefusal,
} from "@/lib/server/organization/read-organization-or-refuse";
import {
  mintUnavailableResponse,
  presetUnavailableResponse,
  readUnavailableResponse,
  saveUnavailableResponse,
  shareUnavailableResponse,
} from "@/lib/server/rate-limit/rate-limited-response";

const ORGANIZATION_UNRESOLVED_CODE = "ORGANIZATION_UNRESOLVED";

/** What the visitor resume sends instead of the `503` below: its every branch is a redirect. */
export const TEMPORARY_REDIRECT_STATUS = 307;

const SERVICE_UNAVAILABLE_STATUS = 503;

/** The log-only refusal of a request whose organization could not be told: the line carries the operation, this code
 *  and the status that was really sent, and nothing of what the resolver failed with. `resume` answers a redirect, never
 *  the `503` the other operations send. */
function organizationUnresolvedFor(operation: DesignOperation): DesignRefusal {
  return {
    code: ORGANIZATION_UNRESOLVED_CODE,
    status:
      operation === "resume"
        ? TEMPORARY_REDIRECT_STATUS
        : SERVICE_UNAVAILABLE_STATUS,
  };
}

/** The answer of each operation's own limiter when it cannot judge, so a client sees one `503` whatever the cause; the
 *  operations with no limiter of their own answer as a read does. Typed over every operation, so a new one is not
 *  compiled until it is placed here. */
const UNAVAILABLE_ANSWER_OF: Readonly<
  Record<DesignOperation, () => NextResponse>
> = {
  load: readUnavailableResponse,
  resume: readUnavailableResponse,
  mint: mintUnavailableResponse,
  save: saveUnavailableResponse,
  "share-issue": shareUnavailableResponse,
  "share-revoke": shareUnavailableResponse,
  "share-status": readUnavailableResponse,
  "share-read": readUnavailableResponse,
  "preset-save": presetUnavailableResponse,
};

/** What a design route reads before it judges any limit, written down by operation and a fixed code alone, so no thrown
 *  value reaches a log line. */
export function readDesignRouteOrganization(
  operation: DesignOperation,
): Promise<OrganizationOrRefusal> {
  return readOrganizationOrRefuse({
    report: () => {
      reportDesignRefusal({
        organizationId: UNRESOLVED_ORGANIZATION,
        operation,
        refusal: organizationUnresolvedFor(operation),
      });
    },
    unavailable: UNAVAILABLE_ANSWER_OF[operation],
  });
}

/** The same for a preset read, which writes the failure's name once for a process, an organization and an operation. */
export function readPresetRouteOrganization(
  operation: PresetReadOperation,
  unavailable: () => NextResponse,
): Promise<OrganizationOrRefusal> {
  return readOrganizationOrRefuse({
    report: (failure) => {
      reportPresetReadFailureOnce({
        organizationId: UNRESOLVED_ORGANIZATION,
        operation,
        error: failure,
      });
    },
    unavailable,
  });
}
