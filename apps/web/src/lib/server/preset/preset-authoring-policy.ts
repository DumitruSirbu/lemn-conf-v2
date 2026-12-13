import "server-only";

import { unstable_rethrow } from "next/navigation";

import { reportAccountEvent } from "@/lib/server/account/account-log";
import { isCapabilityHeld } from "@/lib/server/account/require-capability";
import {
  readCurrentSessionOrThrow,
  type CurrentSession,
} from "@/lib/server/account/current-session";
import { resolveRequestOrganization } from "@/lib/server/organization/request-organization";

// Who may save a kitchen as a preset: one swappable function (ADR 0112 Amendment A). Both the
// save route and `GET /api/designs/{id}` ask it, so the server's answer decides whether the button is
// shown (ADR 0112 decision 2, bullet 3: the client never decides) and the route cannot disagree with it.

/** The part of a request a policy may read: its cookies and its headers, which is all a session lookup needs. A
 *  `NextRequest` satisfies it. */
export interface PresetAuthoringRequest {
  readonly cookies: {
    get(name: string): { readonly value: string } | undefined;
  };
  readonly headers: { get(name: string): string | null };
}

/**
 * Whether the session may author presets. The caller has already shown the design's own write token and visitor
 * (ADR 0114 decision G4), so a policy decides who may publish on top of that and never re-proves authorship.
 */
export type PresetAuthoringPolicy = (session: CurrentSession) => boolean;

/** A signed-in session whose account's current role holds `preset.create` (ADR 0172 decision 7), which needs a
 *  confirmed address. */
export const sessionHoldsPresetCreate: PresetAuthoringPolicy = (session) =>
  session.kind === "signed-in" && isCapabilityHeld(session, "preset.create");

/** The one place a policy is chosen. */
export const WIRED_PRESET_AUTHORING_POLICY: PresetAuthoringPolicy =
  sessionHoldsPresetCreate;

/**
 * The request's session, read by the variant that throws: a session store that is down reads as anonymous, never as a
 * guess, and is logged. It is read under the organization the request's host resolves (ADR 0197 decision 6), so a
 * session another organization issued is anonymous here, and so is a request whose organization cannot be told. The
 * framework's own answer for a host that maps to nothing (`404`) is let through.
 */
export async function readSessionFailingClosed(
  request: Pick<PresetAuthoringRequest, "cookies">,
): Promise<CurrentSession> {
  try {
    const { id: organization } = await resolveRequestOrganization();
    return await readCurrentSessionOrThrow(organization, request.cookies);
  } catch (failure) {
    unstable_rethrow(failure);
    reportAccountEvent({ event: "session-read", outcome: "unavailable" });
    return { kind: "anonymous" };
  }
}

/** The wired policy's answer for a session already read, failing closed: a policy that throws does not let it author. */
export function mayAuthorPresetsAs(session: CurrentSession): boolean {
  try {
    return WIRED_PRESET_AUTHORING_POLICY(session);
  } catch {
    return false;
  }
}

/** The wired policy's answer for a request, failing closed. */
export async function mayAuthorPresets(
  request: PresetAuthoringRequest,
): Promise<boolean> {
  return mayAuthorPresetsAs(await readSessionFailingClosed(request));
}
