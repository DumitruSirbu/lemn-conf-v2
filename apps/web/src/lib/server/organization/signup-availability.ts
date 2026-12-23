import { judgeSubdomain } from "@lemnaria/configurator-domain";
import type { SubdomainRefusalCode } from "@lemnaria/configurator-domain";

import type { SignUpAvailability } from "@/signup/signup-availability-answer";

// The sign-up form's availability answer over ports: pure, nothing is read from the environment or the network here.

/**
 * The directory's two questions, both live reads of the table and never the 30 s snapshot, since the snapshot lags a
 * name that is being created. A name is in use by every organization, a suspended one included.
 */
export interface SignUpDirectoryPort {
  hasOrganizationWithSlug(slug: string): Promise<boolean>;
  hasMappedHost(host: string): Promise<boolean>;
}

/** Whether a live, unconsumed sign-up row holds the name; an expired row does not, by the store's clock. */
export interface SignUpNameStorePort {
  isNameHeld(slug: string): Promise<boolean>;
}

export interface SignUpAvailabilityPorts {
  readonly directory: SignUpDirectoryPort;
  readonly signUps: SignUpNameStorePort;
}

/** The two hosts the answer is judged against, as `readTenantApex` and `readPlatformSignupHost` read them. */
export interface SignUpHosts {
  readonly tenantApex: string;
  readonly platformSignupHost: string;
}

/**
 * Judged exactly as typed: `invalid` or `reserved` by the domain's rule or when the whole host is the sign-up host,
 * `taken` on any `true`, `unanswerable` when none said `true` and one failed, otherwise `available`.
 * The store is asked first and the directory after it, so a name being created is never found in neither.
 */
export async function judgeSignUpAvailability(
  candidate: unknown,
  hosts: SignUpHosts,
  ports: SignUpAvailabilityPorts,
): Promise<SignUpAvailability> {
  const judgement = judgeSubdomain(candidate);
  if (!judgement.ok) return refusalAnswerOf(judgement.code);
  const { slug } = judgement;
  const host = `${slug}.${hosts.tenantApex}`;
  if (host === hosts.platformSignupHost) return { kind: "reserved" };

  const held = await settle(() => ports.signUps.isNameHeld(slug));
  const inDirectory = await Promise.all([
    settle(() => ports.directory.hasOrganizationWithSlug(slug)),
    settle(() => ports.directory.hasMappedHost(host)),
  ]);
  const answers = [held, ...inDirectory];
  if (answers.some(isTrue)) return { kind: "taken" };
  return answers.every(isFalse)
    ? { kind: "available" }
    : { kind: "unanswerable" };
}

/** Each domain code is mapped by name, so a code added there does not compile here until it is given an answer. */
function refusalAnswerOf(code: SubdomainRefusalCode): SignUpAvailability {
  switch (code) {
    case "reserved":
      return { kind: "reserved" };
    case "invalid":
      return { kind: "invalid" };
  }
}

/** Asks inside the try, so a port that throws before it returns a promise fails like one that rejects. */
async function settle(
  question: () => Promise<boolean>,
): Promise<PromiseSettledResult<boolean>> {
  try {
    return { status: "fulfilled", value: await question() };
  } catch (reason) {
    return { status: "rejected", reason };
  }
}

function isTrue(answer: PromiseSettledResult<boolean>): boolean {
  return answer.status === "fulfilled" && (answer.value as unknown) === true;
}

function isFalse(answer: PromiseSettledResult<boolean>): boolean {
  return answer.status === "fulfilled" && (answer.value as unknown) === false;
}
