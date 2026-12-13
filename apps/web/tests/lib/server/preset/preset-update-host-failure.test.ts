import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SESSION_COOKIE_NAME } from "@/lib/server/account/session-cookie";
import { HostSourceMisconfiguredError } from "@/lib/server/organization/request-organization";
import { readSessionFailingClosed } from "@/lib/server/preset/preset-authoring-policy";
import { TRUSTED_HOST_SOURCE_VARIABLE } from "@/lib/server/organization/host-source";

import { freshAccountWorld } from "../../../support/account-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";
import { freshDesignTable } from "../../../support/preset-update-world";
import { freshStaffPresetWorld } from "../../../support/staff-preset-world";
import { signedInAs } from "../../../support/staff-world";
import { directoryWithoutFallback } from "../organization/directory-for-tests";

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-preset-store-instance", () =>
  import("../../../support/staff-preset-world").then((world) =>
    world.staffPresetStoreModule(),
  ),
);

const reportDesignFailure = vi.hoisted(() => vi.fn());
vi.mock("@/lib/server/design-failure-log", () => ({ reportDesignFailure }));

const { presetUpdateCandidateOf } = await import(
  "@/lib/server/preset/preset-update-candidate"
);
const { presetToUpdateOf } = await import(
  "@/lib/server/preset/preset-update-target"
);

const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404";
const DESIGN_ID = "a-design-id-0000000A";

// A request whose organization cannot be told is the resolver's to answer. Reported as a design that failed to load, it
// would send the operator looking at the design store for a fault in the host configuration.

beforeEach(() => {
  freshAccountWorld();
  freshStaffPresetWorld();
  freshDesignTable();
  reportDesignFailure.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function administratorCookies() {
  const { session } = await signedInAs(
    { role: "administrator" },
    "admin-host@example.test",
  );
  return {
    get: (name: string) =>
      name === SESSION_COOKIE_NAME ? { value: session.value } : undefined,
  };
}

function serveAnUnmappedHost(): void {
  useOrganizationDirectory(directoryWithoutFallback());
  serveRequestsFrom("unmapped.example");
}

function serveAMisconfiguredHostSource(): void {
  serveRequestsFrom("unmapped.example");
  vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "not-a-host-source");
}

describe.each([
  ["presetUpdateCandidateOf", candidateOfAdministrator],
  ["presetToUpdateOf", targetOfAdministrator],
])("%s on a request whose organization cannot be told", (_name, ask) => {
  it("lets the framework's 404 through and writes no design load failure", async () => {
    serveAnUnmappedHost();

    const failure = await ask().catch((error: unknown) => error);

    expect(failure).toMatchObject({ digest: NOT_FOUND_DIGEST });
    expect(reportDesignFailure).not.toHaveBeenCalled();
  });

  it("lets a misconfigured host source through and writes no design load failure", async () => {
    serveAMisconfiguredHostSource();

    const failure = await ask().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(HostSourceMisconfiguredError);
    expect(reportDesignFailure).not.toHaveBeenCalled();
  });
});

async function candidateOfAdministrator(): Promise<unknown> {
  return presetUpdateCandidateOf(DESIGN_ID, await administratorCookies());
}

async function targetOfAdministrator(): Promise<unknown> {
  const session = await readSessionFailingClosed({
    cookies: await administratorCookies(),
  });
  return presetToUpdateOf(DESIGN_ID, KITCHEN_L_DESIGN, session);
}
