import { judgeSubdomain } from "@lemnaria/configurator-domain";

// The sign-up form's availability answer, over ports (pure; nothing is read from the environment or the network here).
// The shape and the reserved words are `judgeSubdomain`'s; this adds the three things that need a store.

/**
 * The directory's two questions about a name. Each answers whether it is in use, or rejects. A name is in use by every
 * organization, a suspended one included: the answer must not depend on an organization's status.
 */
export interface SignUpDirectoryPort {
  hasOrganizationWithSlug(slug: string): Promise<boolean>;
  hasMappedHost(host: string): Promise<boolean>;
}

/**
 * The sign-up rows' one question about a name: whether a live, unconsumed row holds it. An expired row does not: the
 * store answers by its clock, and this module never reads one. (Persistence's own store is not exported to the web
 * application, so the question is declared here, with the shape of its `isNameHeld`.)
 */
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
 * `unanswerable`: a port failed and no other answered `taken`. It is an outcome of its own and is never read as
 * `available`: the caller says the name could not be checked.
 * The answer says nothing of which port failed: the caller holds the ports, so it is the one who can log which.
 */
export type SignUpAvailability =
  | { readonly kind: "available" }
  | { readonly kind: "taken" }
  | { readonly kind: "reserved" }
  | { readonly kind: "invalid" }
  | { readonly kind: "unanswerable" };

/**
 * Whether a name may be taken as a new organization's subdomain, judged exactly as typed.
 *
 * - `invalid` and `reserved` are answered by `judgeSubdomain`, with no port asked. So is `reserved` for the name whose
 *   whole host, `<name>.<tenantApex>`, is the sign-up host: whole hosts are compared, never labels.
 * - `taken`: an organization has the slug, a host is mapped as `<name>.<tenantApex>`, or an unexpired sign-up holds the
 *   name. One `true` is enough, whatever another port did.
 * - `unanswerable`: no port said `true` and one failed (rejected, or answered something that is not a boolean).
 * - `available`: every port said `false`, an expired sign-up's name included.
 */
export async function judgeSignUpAvailability(
  candidate: unknown,
  hosts: SignUpHosts,
  ports: SignUpAvailabilityPorts,
): Promise<SignUpAvailability> {
  const judgement = judgeSubdomain(candidate);
  if (!judgement.ok) return { kind: judgement.code };
  const { slug } = judgement;
  const host = `${slug}.${hosts.tenantApex}`;
  if (host === hosts.platformSignupHost) return { kind: "reserved" };

  const answers = await Promise.allSettled([
    ask(() => ports.directory.hasOrganizationWithSlug(slug)),
    ask(() => ports.directory.hasMappedHost(host)),
    ask(() => ports.signUps.isNameHeld(slug)),
  ]);
  if (answers.some(isTrue)) return { kind: "taken" };
  return answers.every(isFalse)
    ? { kind: "available" }
    : { kind: "unanswerable" };
}

/** Starts a question inside an async function, so a port that throws before it returns a promise fails like one that rejects. */
async function ask(question: () => Promise<boolean>): Promise<boolean> {
  return question();
}

function isTrue(answer: PromiseSettledResult<boolean>): boolean {
  return answer.status === "fulfilled" && (answer.value as unknown) === true;
}

function isFalse(answer: PromiseSettledResult<boolean>): boolean {
  return answer.status === "fulfilled" && (answer.value as unknown) === false;
}
