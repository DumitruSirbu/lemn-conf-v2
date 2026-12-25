import "server-only";

import { NeonPublicSignUpStore } from "@lemnaria/persistence";
import type { PublicSignUpStore } from "@lemnaria/persistence";

/** What the platform's sign-up needs from the database. Today only the public side's store, which the nightly prune
 *  needs before the sign-up surface exists; the provisioning store and the live directory join it with the surface. */
export interface SignUpServices {
  readonly signUps: PublicSignUpStore;
}

let services: SignUpServices | undefined;

/**
 * The one place in the app that names a Neon sign-up store (the provisioning census holds it to that). Built on first
 * use and never at import or build, so no connection is opened where no sign-up is asked. A construction that throws
 * leaves nothing cached: the throw is the caller's, and the next call builds again. The store opens its connection on
 * its own first call and answers a missing `DATABASE_URL` as a store error. What it holds is no
 * organization's: the sign-up table is the platform's own, asked under no organization, and nothing read is kept here.
 */
export function getSignUpServices(): SignUpServices {
  services ??= { signUps: new NeonPublicSignUpStore() };
  return services;
}
