import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as savePreset } from "@/app/api/designs/[id]/preset/route";

import {
  ACME_HOST,
  directoryWithoutFallback,
} from "../../../lib/server/organization/directory-for-tests";
import {
  endPresetWorld,
  saveParams,
  saveRequest,
  sessionCookieOfRole,
  startPresetWorld,
  storedPresetCount,
} from "../../../support/preset-exemption-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";
import { worldState } from "../../../support/request-world-state";

/**
 * M18 W1b, QA: `POST /api/designs/{id}/preset` resolves the organization only after its credentials and the authoring
 * gate (an administrator's session), so the census, which sends neither, never reaches it. Here an administrator with the
 * design's credentials saves a preset in a healthy world, and then with an organization that cannot be told: the
 * framework's 404 or the route's own 503, nothing counted, and no preset stored.
 */
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/repository", () =>
  import("../../../support/preset-exemption-world").then((world) =>
    world.presetRepositoriesModule(),
  ),
);
vi.mock("@/lib/server/preset/preset-repository-instance", () =>
  import("../../../support/preset-exemption-world").then((world) =>
    world.presetRepositoryInstanceModule(),
  ),
);

const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404";
const RESOLVER_TEXT_CANARY = "PRESET-RESOLVER-TEXT-CANARY-7a90";

function hitsCounted(): number {
  return worldState().rateLimitTables?.windowsByIdentity.size ?? 0;
}

let cookie: string;
let logged: string[];

beforeEach(async () => {
  startPresetWorld();
  logged = [];
  for (const method of ["debug", "error", "info", "log", "warn"] as const) {
    vi.spyOn(console, method).mockImplementation((...line: unknown[]) => {
      logged.push(JSON.stringify(line));
    });
  }
  cookie = await sessionCookieOfRole("administrator");
});

afterEach(endPresetWorld);

function save(): Promise<Response> {
  return savePreset(saveRequest({ cookie }), saveParams());
}

describe("an administrator's preset save, with the organization of the request unknown", () => {
  it("is stored and counted in a healthy world, so the arms below start from a request that reaches the limiter", async () => {
    serveRequestsFrom(ACME_HOST);

    const answer = await save();

    expect(answer.status).toBe(201);
    expect(hitsCounted()).toBeGreaterThan(0);
    expect(storedPresetCount()).toBe(1);
  });

  it("is the framework's 404 for a host that maps to nothing, with nothing counted and no preset stored", async () => {
    useOrganizationDirectory(directoryWithoutFallback());
    serveRequestsFrom("unmapped-preset-host.example");

    const failure = await save().catch((thrown: unknown) => thrown);

    expect(failure).toMatchObject({ digest: NOT_FOUND_DIGEST });
    expect(hitsCounted()).toBe(0);
    expect(storedPresetCount()).toBe(0);
  });

  it("is 503, with nothing counted, nothing stored and no resolver text in any line, for a directory that rejects", async () => {
    serveRequestsFrom(ACME_HOST);
    useOrganizationDirectory({
      resolveHost: () => Promise.reject(new Error(RESOLVER_TEXT_CANARY)),
      listOrganizations: () => Promise.reject(new Error(RESOLVER_TEXT_CANARY)),
    });

    const answer = await save();

    expect(answer.status).toBe(503);
    expect(hitsCounted()).toBe(0);
    expect(storedPresetCount()).toBe(0);
    expect(logged.join("\n")).not.toContain(RESOLVER_TEXT_CANARY);
    expect(logged.join("\n")).not.toContain(ACME_HOST);
  });

  it("is 503, with nothing counted and nothing stored, for a host source that names no source", async () => {
    serveRequestsFrom(ACME_HOST);
    vi.stubEnv("TRUSTED_HOST_SOURCE", "not-a-host-source-7a90");

    const answer = await save();

    expect(answer.status).toBe(503);
    expect(hitsCounted()).toBe(0);
    expect(storedPresetCount()).toBe(0);
    expect(logged.join("\n")).not.toContain("not-a-host-source-7a90");
  });
});
