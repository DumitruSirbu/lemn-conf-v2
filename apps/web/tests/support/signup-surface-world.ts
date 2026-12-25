import { NextRequest } from "next/server";
import { vi } from "vitest";
import type { MockInstance } from "vitest";

import { currentPlatformCeilingStore } from "./platform-ceiling-store";
import { currentSignUpWorld } from "./signup-store";

/** The sign-up surface's own settings, as the tests of its handlers set them and the baseline's names for them. */
export const APPLICATION_DATABASE =
  "postgres://application:placeholder@database.surface.invalid/application";
export const PROVISIONING_DATABASE =
  "postgres://provisioning:placeholder@database.surface.invalid/application";
export const ANOTHER_DATABASE =
  "postgres://provisioning:placeholder@database.surface.invalid/another";
export const TENANT_APEX = "tenants.example";
export const SIGNUP_HOST = "signup.tenants.example";
export const TENANT_HOST = "acme.tenants.example";
export const AVAILABILITY_URL = `https://${SIGNUP_HOST}/api/signup/availability`;
const DIGEST_SECRET = "00".repeat(32);

/** Every setting the surface reads, in the one combination under which it is on, plus the digest key a ceiling needs. */
export function stubSignUpSurfaceOn(): void {
  vi.stubEnv("TRUSTED_HOST_SOURCE", "host");
  vi.stubEnv("PLATFORM_SIGNUP_HOST", SIGNUP_HOST);
  vi.stubEnv("TENANT_APEX", TENANT_APEX);
  vi.stubEnv("DATABASE_URL", APPLICATION_DATABASE);
  vi.stubEnv("PROVISIONING_DATABASE_URL", PROVISIONING_DATABASE);
  vi.stubEnv("DIGEST_SECRET", DIGEST_SECRET);
  vi.stubEnv("CLIENT_NETWORK_SOURCE", undefined);
}

export interface PostOptions {
  readonly host?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
}

/** A browser's `POST` of the availability form, on `host` unless it says otherwise. */
export function availabilityPost(
  subdomain: unknown,
  { host = SIGNUP_HOST, headers = {}, body }: PostOptions = {},
): NextRequest {
  return new NextRequest(`https://${host}/api/signup/availability`, {
    method: "POST",
    headers: { host, "content-type": "application/json", ...headers },
    body: body ?? JSON.stringify({ subdomain }),
  });
}

/** Counts of what a handler asked of the three things a surface that is off must never touch. */
export interface CallSpies {
  readonly signUpRows: MockInstance<
    ReturnType<typeof currentSignUpWorld>["store"]["isNameHeld"]
  >;
  readonly directory: MockInstance<
    ReturnType<typeof currentSignUpWorld>["liveNames"]["holdsSlugOrHost"]
  >;
  readonly counter: MockInstance<
    ReturnType<typeof currentPlatformCeilingStore>["recordHits"]
  >;
  totalCalls(): number;
}

/** Spies on the sign-up rows, the live directory and the platform's counter of the running test, letting each through. */
export function spyOnEveryStore(): CallSpies {
  const { store, liveNames } = currentSignUpWorld();
  const signUpRows = vi.spyOn(store, "isNameHeld");
  const directory = vi.spyOn(liveNames, "holdsSlugOrHost");
  const counter = vi.spyOn(currentPlatformCeilingStore(), "recordHits");
  return {
    signUpRows,
    directory,
    counter,
    totalCalls: () =>
      signUpRows.mock.calls.length +
      directory.mock.calls.length +
      counter.mock.calls.length,
  };
}
