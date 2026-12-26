import "server-only";

import {
  NeonLiveNameDirectory,
  NeonProvisioningStore,
  NeonPublicSignUpStore,
  provisioningConnectionState,
} from "@lemnaria/persistence";
import type {
  LiveNameDirectory,
  ProvisioningConnectionState,
  ProvisioningStore,
  PublicSignUpStore,
} from "@lemnaria/persistence";

import { claimFirstLine } from "@/lib/server/organization/first-line-claim";
import {
  selectHostSource,
  TRUSTED_HOST_SOURCE_VARIABLE,
} from "@/lib/server/organization/host-source";
import type { HostSource } from "@/lib/server/organization/host-source";
import {
  PLATFORM_SIGNUP_HOST_VARIABLE,
  readPlatformSignupHost,
  readTenantApex,
  TENANT_APEX_VARIABLE,
} from "@/lib/server/organization/platform-host-variables";
import type { SignUpHosts } from "@/lib/server/organization/signup-availability";
import {
  writePlatformHostLinkReachedProvisioning,
  writeProvisioningAttemptFailure,
  writeSignUpLine,
} from "@/lib/server/signup/signup-log";
import type { SurfaceVariable } from "@/lib/server/signup/signup-log";

/**
 * What the platform's sign-up needs from the database, each member made on its own first use and independent of the
 * others: the public side's store (the nightly prune asks for this one alone), the live directory, and the provisioning
 * store. A member that cannot be made throws where it is read and is not kept. Destructuring the object reads every
 * member, so a caller that needs one reads that one by name.
 */
export interface SignUpServices {
  readonly signUps: PublicSignUpStore;
  readonly liveNames: LiveNameDirectory;
  readonly provisioning: ProvisioningStore;
}

/** The surface is on, with the two hosts it serves, in exactly one combination of its four conditions (plan D1). */
export type SignUpSurface =
  | { readonly kind: "off" }
  | { readonly kind: "on"; readonly hosts: SignUpHosts };

const SURFACE_OFF: SignUpSurface = Object.freeze({ kind: "off" });

/** The scope of the surface's first-line claims: the line is about the platform, whichever organization asks. */
const SURFACE_SCOPE = "the platform";

let signUps: PublicSignUpStore | undefined;
let liveNames: LiveNameDirectory | undefined;
let provisioning: ProvisioningStore | undefined;
const announcedVariables = new Set<string>();

/**
 * Whether this deployment serves the sign-up surface (plan D1). It is on only when `TRUSTED_HOST_SOURCE` names a
 * header, `PLATFORM_SIGNUP_HOST` and `TENANT_APEX` are both well-formed hosts, and persistence says the provisioning
 * connection is configured and names the application's own database. Anything else is off, so sign-up cannot half-run.
 * A setting that is present and malformed, or the two connection variables disagreeing, is written down once for each
 * process, as a variable's name and nothing of its value; a setting that is absent is the owner's "off" and is silent.
 * It asks no store and no directory.
 */
export function readSignUpSurface(): SignUpSurface {
  const hostSource = selectHostSource(process.env);
  const platformHost = readPlatformSignupHost(process.env);
  const tenantApex = readTenantApex(process.env);
  const connection = provisioningConnectionState();
  announceMisconfigured({
    hostSource,
    isPlatformHostMalformed: platformHost.kind === "malformed",
    isTenantApexMalformed: tenantApex.kind === "malformed",
    connection,
  });
  if (
    hostSource.kind === "header" &&
    platformHost.kind === "configured" &&
    tenantApex.kind === "configured" &&
    connection === "configured"
  ) {
    return {
      kind: "on",
      hosts: {
        tenantApex: tenantApex.host,
        platformSignupHost: platformHost.host,
      },
    };
  }
  return SURFACE_OFF;
}

interface SurfaceReadings {
  readonly hostSource: HostSource;
  readonly isPlatformHostMalformed: boolean;
  readonly isTenantApexMalformed: boolean;
  readonly connection: ProvisioningConnectionState;
}

function announceMisconfigured(readings: SurfaceReadings): void {
  for (const variable of misconfiguredVariablesOf(readings)) {
    if (claimFirstLine(announcedVariables, SURFACE_SCOPE, variable)) {
      writeSignUpLine({ event: "surface-misconfigured", variable });
    }
  }
}

function misconfiguredVariablesOf(
  readings: SurfaceReadings,
): SurfaceVariable[] {
  const variables: SurfaceVariable[] = [];
  if (readings.hostSource.kind === "misconfigured") {
    variables.push(TRUSTED_HOST_SOURCE_VARIABLE);
  }
  if (readings.isPlatformHostMalformed) {
    variables.push(PLATFORM_SIGNUP_HOST_VARIABLE);
  }
  if (readings.isTenantApexMalformed) variables.push(TENANT_APEX_VARIABLE);
  if (readings.connection === "misconfigured") {
    variables.push("PROVISIONING_DATABASE_URL and DATABASE_URL");
  }
  return variables;
}

/**
 * The one place in the app that names a Neon sign-up class (the provisioning census holds it to that). Nothing is made
 * at import or build, so no connection is opened where no sign-up is asked, and a member is made when it is first read.
 * A construction that throws leaves nothing cached: the throw is the reader's, and the next read builds again. The
 * stores open their connections on their own first call. What is held is no organization's: the sign-up table is the
 * platform's own, asked under no organization, and nothing read is kept here.
 */
export function getSignUpServices(): SignUpServices {
  return {
    get signUps() {
      return (signUps ??= new NeonPublicSignUpStore());
    },
    get liveNames() {
      return liveNameDirectory();
    },
    get provisioning() {
      return (provisioning ??= newProvisioningStore());
    },
  };
}

/** Shared by the services' own member and the provisioning store, so one process holds one directory. */
function liveNameDirectory(): LiveNameDirectory {
  return (liveNames ??= new NeonLiveNameDirectory());
}

/**
 * The store gets the hosts the surface serves, the live directory and the two hooks, and nothing else: its other
 * options turn off a check (`connectionUrl` skips the one-database check), replace the id generator, or switch a
 * deadline off. A store asked for while the surface is off is a defect in the caller, and is refused.
 */
function newProvisioningStore(): ProvisioningStore {
  const surface = readSignUpSurface();
  if (surface.kind !== "on") {
    throw new Error(
      "The sign-up surface is off, so no provisioning store is made.",
    );
  }
  return new NeonProvisioningStore({
    tenantApex: surface.hosts.tenantApex,
    platformSignUpHost: surface.hosts.platformSignupHost,
    directory: liveNameDirectory(),
    onAttemptFailure: writeProvisioningAttemptFailure,
    onPlatformHostLink: writePlatformHostLinkReachedProvisioning,
  });
}
