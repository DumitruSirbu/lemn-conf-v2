import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
} from "../../../lib/server/organization/directory-for-tests";
import {
  captureConsole,
  freshAccountWorld,
} from "../../../support/account-world";
import { plantPresetOf } from "../../../support/preset-update-world";
import { serveRequestsFrom } from "../../../support/request-world";
import { requestWorldApi } from "../../../support/request-world-state";
import { freshStaffPresetWorld } from "../../../support/staff-preset-world";
import { freshMintWorld } from "../../../support/working-copy-mint-world";
import {
  administrator,
  startWorkingCopy,
} from "../../../support/working-copy-route-world";

/**
 * M18 W4a, A-18 for the staff working-copy route (S4b): the design is minted through the repository of the
 * organization the route resolved, and the request is resolved once. Served on two hosts, so a mint that kept one
 * organization would be seen on the other.
 */
const mintedFor = vi.hoisted(() => ({ organizationsAsked: [] as unknown[] }));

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
vi.mock("@/lib/server/repository", async () => {
  const world = await import("../../../support/working-copy-mint-world");
  return {
    getRepository: (organization: unknown) => {
      mintedFor.organizationsAsked.push(organization);
      return world.mintRepositoryModule().getRepository();
    },
  };
});

const HOSTS = [
  [ACME_HOST, ACME.id],
  [BETA_HOST, BETA.id],
] as const;

beforeEach(() => {
  freshAccountWorld();
  freshStaffPresetWorld();
  freshMintWorld();
  mintedFor.organizationsAsked.length = 0;
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each(HOSTS)("a working copy started on %s", (host, organization) => {
  it("is minted through the host's organization, and the request is resolved once", async () => {
    const { session } = await administrator();
    const preset = plantPresetOf();
    serveRequestsFrom(host);
    const resolutions = vi.spyOn(requestWorldApi(), "currentRequestHeaders");

    const answer = await startWorkingCopy(preset.id, {
      cookie: session.cookie,
    });

    expect(answer.status).toBe(200);
    expect(mintedFor.organizationsAsked).toEqual([organization]);
    expect(resolutions).toHaveBeenCalledTimes(1);
  });
});
