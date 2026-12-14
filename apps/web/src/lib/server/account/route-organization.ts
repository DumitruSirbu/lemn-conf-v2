import "server-only";

import {
  reportAccountEvent,
  type AccountEvent,
} from "@/lib/server/account/account-log";
import { unavailableResponse } from "@/lib/server/account/account-responses";
import { UNRESOLVED_ORGANIZATION } from "@/lib/server/organization/log-organization";
import {
  readOrganizationOrRefuse,
  type OrganizationOrRefusal,
} from "@/lib/server/organization/read-organization-or-refuse";

/**
 * What an account or staff route reads before it judges any limit: its organization, or its `503`, written down by
 * event and outcome alone, so no thrown value reaches the framework's log. The line is written because no organization
 * could be told, so it names `"unresolved"`.
 */
export function readRouteOrganization(
  event: AccountEvent,
): Promise<OrganizationOrRefusal> {
  return readOrganizationOrRefuse({
    report: () => {
      reportAccountEvent({
        organizationId: UNRESOLVED_ORGANIZATION,
        event,
        outcome: "unavailable",
      });
    },
    unavailable: unavailableResponse,
  });
}
