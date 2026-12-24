import { PROVISIONING_ROLE_NAME } from "../../src/provisioning-role.js";
import { TEXT_OID } from "./scripted-neon-fetch.js";
import type { ScriptedResult } from "./scripted-neon-fetch.js";

/** What the draw of an organization id answers: the id and the role the connection says it is (the accepted one unless said). */
export function drawReplyOf(
  id: string | null,
  connectedRole: string | null = PROVISIONING_ROLE_NAME,
): ScriptedResult {
  return {
    fields: [
      ["organization_id", TEXT_OID],
      ["connected_role", TEXT_OID],
    ],
    rows: [[id, connectedRole]],
  };
}
