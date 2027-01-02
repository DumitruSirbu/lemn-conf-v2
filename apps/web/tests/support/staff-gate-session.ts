// What a signed-in read of the staff gate carries beside the frame and the kind, for a page test that answers the gate
// itself: a session that holds nothing, so no page reads anything on its behalf.
import {
  CAPABILITIES,
  hasCapability,
  type Role,
} from "@lemnaria/configurator-domain";

import type { StaffPageRead } from "@/lib/server/staff/staff-page";

import { LEMNARIA_ORGANIZATION_ID } from "./lemnaria-organization";

export type GateSession = Pick<
  Extract<StaffPageRead, { kind: "signed-in" }>,
  "organization" | "capabilities"
>;

export const GATE_SESSION: GateSession = {
  organization: LEMNARIA_ORGANIZATION_ID,
  capabilities: [],
};

/** What the real gate hands on for a confirmed account of the role in the seeded world. */
export function gateSessionOf(role: Role): GateSession {
  return {
    organization: LEMNARIA_ORGANIZATION_ID,
    capabilities: CAPABILITIES.filter((capability) =>
      hasCapability(role, capability),
    ),
  };
}
