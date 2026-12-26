import { PROVISIONING_ROLE_NAME } from "../../src/provisioning-role.js";
import { TEXT_OID } from "./scripted-neon-fetch.js";
import type { ScriptedResult } from "./scripted-neon-fetch.js";

/** The roles a draw says the connection is: `current_user`, then `session_user`. Each is the accepted one unless said. */
export interface DrawnRoles {
  readonly connectedRole?: string | null;
  readonly sessionRole?: string | null;
}

/** What the draw of an organization id answers: the id, and the two roles the connection says it is. */
export function drawReplyOf(
  id: string | null,
  {
    connectedRole = PROVISIONING_ROLE_NAME,
    sessionRole = PROVISIONING_ROLE_NAME,
  }: DrawnRoles = {},
): ScriptedResult {
  return {
    fields: [
      ["organization_id", TEXT_OID],
      ["connected_role", TEXT_OID],
      ["session_role", TEXT_OID],
    ],
    rows: [[id, connectedRole, sessionRole]],
  };
}
