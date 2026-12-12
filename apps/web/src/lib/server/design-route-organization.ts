import "server-only";

import type { NextResponse } from "next/server";

import {
  reportDesignRefusal,
  reportPresetReadFailureOnce,
  type DesignOperation,
  type DesignRefusal,
  type PresetReadOperation,
} from "@/lib/server/design-failure-log";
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

/** The log-only code of a request whose organization could not be told: the line carries the operation and this code,
 *  and nothing of what the resolver failed with. */
const ORGANIZATION_UNRESOLVED: DesignRefusal = {
  code: "ORGANIZATION_UNRESOLVED",
  status: 503,
};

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
      reportDesignRefusal(operation, ORGANIZATION_UNRESOLVED);
    },
    unavailable: UNAVAILABLE_ANSWER_OF[operation],
  });
}

/** The same for a preset read, which writes the failure's name once for a process and an operation. */
export function readPresetRouteOrganization(
  operation: PresetReadOperation,
  unavailable: () => NextResponse,
): Promise<OrganizationOrRefusal> {
  return readOrganizationOrRefuse({
    report: (failure) => {
      reportPresetReadFailureOnce(operation, failure);
    },
    unavailable,
  });
}
