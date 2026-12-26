import { OrganizationDirectoryError } from "@lemnaria/persistence";
import { beforeEach, expect, it, vi } from "vitest";

import { TRUSTED_HOST_SOURCE_VARIABLE } from "@/lib/server/organization/host-source";
import { resolveRequestOrganization } from "@/lib/server/organization/request-organization";

import { ACME, ACME_HOST } from "./directory-for-tests";

// One render asks the directory once. React's `cache` keeps nothing outside a server render, so a stand-in that keeps the
// first answer, a rejected promise included, plays the render: what is proved is that the resolver goes through it.

vi.unmock("@/lib/server/organization/request-organization");

const directory = vi.hoisted(() => ({ resolveHost: vi.fn() }));
const render = vi.hoisted(() => ({ kept: new Map<unknown, unknown>() }));

vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: (ask: () => unknown) => () => {
    if (!render.kept.has(ask)) render.kept.set(ask, ask());
    return render.kept.get(ask);
  },
}));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers({ host: ACME_HOST })),
}));
vi.mock("@/lib/server/organization/organization-directory-instance", () => ({
  getOrganizationDirectory: () => directory,
}));

beforeEach(() => {
  vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
  render.kept.clear();
  directory.resolveHost.mockReset();
});

it("asks the directory once in a render that asks three times", async () => {
  directory.resolveHost.mockResolvedValue(ACME);

  await resolveRequestOrganization();
  await resolveRequestOrganization();
  await resolveRequestOrganization();

  expect(directory.resolveHost).toHaveBeenCalledTimes(1);
});

it("keeps an outage as the render's answer, so the next ask does not wait for the directory again", async () => {
  const outage = new OrganizationDirectoryError("unavailable");
  directory.resolveHost.mockRejectedValue(outage);

  await expect(resolveRequestOrganization()).rejects.toBe(outage);
  await expect(resolveRequestOrganization()).rejects.toBe(outage);

  expect(directory.resolveHost).toHaveBeenCalledTimes(1);
});

it("asks again in another render", async () => {
  directory.resolveHost.mockResolvedValue(ACME);
  await resolveRequestOrganization();
  render.kept.clear();

  await resolveRequestOrganization();

  expect(directory.resolveHost).toHaveBeenCalledTimes(2);
});
