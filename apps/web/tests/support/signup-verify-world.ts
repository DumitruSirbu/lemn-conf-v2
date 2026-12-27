import { NextRequest } from "next/server";
import { vi } from "vitest";

import { FakeProvisioningStore } from "@lemnaria/persistence";
import type {
  FakeProvisioningDatabase,
  LinkReading,
  ProvisioningOutcome,
  ProvisioningRequest,
  ProvisioningStore,
} from "@lemnaria/persistence";

import { mintEmailToken } from "@/lib/server/account/email-token";

import {
  SIGNUP_HOST,
  stubSignUpSurfaceOn,
  TENANT_APEX,
} from "./signup-surface-world";
import { currentSignUpWorld, provisionWith } from "./signup-store";

// What a test of the two confirmation routes needs: the surface on with a network source named, a provisioning store
// over the world's fake database (or one the test scripts), a link planted as the owner would see it, and a browser's
// `POST` of either route.

export const READ_URL = `https://${SIGNUP_HOST}/api/signup/verify/read`;
export const CONFIRM_URL = `https://${SIGNUP_HOST}/api/signup/verify/confirm`;

/** A password the rules accept, and a second, so a test of two confirmations can tell which was stored. */
export const FIRST_PASSWORD = "first-password-phrase-4471";
export const SECOND_PASSWORD = "second-password-phrase-9082";

export const LINK_EMAIL = "owner@verify-marker.example";
export const LINK_SLUG = "verifyslug";
export const LINK_COMPANY = "Verify Marker SRL";

const HOUR_MS = 3_600_000;

/** The surface on, and one network source so that the ceilings count per `/24`. */
export function stubVerifyEnvironment(): void {
  stubSignUpSurfaceOn();
  vi.stubEnv("CLIENT_NETWORK_SOURCE", "vercel");
}

export interface VerifyPostOptions {
  readonly host?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly network?: string;
  /** The body's text, instead of the JSON of `body`. */
  readonly text?: string;
  readonly method?: string;
}

/** A browser's `POST`, on the sign-up host unless it says otherwise. */
export function verifyPost(
  url: string,
  body: Readonly<Record<string, unknown>>,
  {
    host = SIGNUP_HOST,
    headers = {},
    network = "203.0.113.9",
    text,
    method = "POST",
  }: VerifyPostOptions = {},
): NextRequest {
  return new NextRequest(url.replace(SIGNUP_HOST, host), {
    method,
    headers: {
      host,
      "content-type": "application/json",
      "x-forwarded-for": network,
      ...headers,
    },
    ...(method === "GET" ? {} : { body: text ?? JSON.stringify(body) }),
  });
}

let ids = 0;

/** A provisioning store over the world's fake database, as the real one is over the real: the world's tests share it. */
export function useFakeProvisioning(): FakeProvisioningStore {
  const store = new FakeProvisioningStore(currentSignUpWorld().database, {
    tenantApex: TENANT_APEX,
    platformSignUpHost: SIGNUP_HOST,
    mintId: () => `minted${String((ids += 1)).padStart(15, "0")}`,
  });
  provisionWith(store);
  return store;
}

export interface PlantedLink {
  /** What the mail carries and the page holds in its fragment. */
  readonly token: string;
  /** What the row holds: the digest of the token. */
  readonly tokenHash: string;
}

export interface PlantOptions {
  readonly slug?: string;
  readonly expiresInMs?: number;
  readonly isConsumed?: boolean;
  readonly defaultLocale?: string;
}

/** A sign-up row as the owner would see it, with the digest of a fresh token. Live for an hour unless told otherwise. */
export function plantLink({
  slug = LINK_SLUG,
  expiresInMs = HOUR_MS,
  isConsumed = false,
  defaultLocale = "ro",
}: PlantOptions = {}): PlantedLink {
  const { database } = currentSignUpWorld();
  const minted = mintEmailToken();
  const id = `link${String((ids += 1)).padStart(17, "0")}`;
  database.committed().signUps.set(id, {
    id,
    tokenHash: minted.hash,
    slug,
    displayName: LINK_COMPANY,
    email: isConsumed ? null : LINK_EMAIL,
    emailNormalForm: isConsumed ? null : LINK_EMAIL,
    locales: ["ro"],
    defaultLocale,
    expiresAtMs: Date.now() + expiresInMs,
    consumedAtMs: isConsumed ? Date.now() : null,
    organizationId: isConsumed ? 3 : null,
  });
  return { token: minted.value, tokenHash: minted.hash };
}

/** The password hashes the committed organizations hold for their accounts. */
export function storedPasswordHashes(
  database: FakeProvisioningDatabase,
): string[] {
  return [...database.committed().organizations.values()].flatMap((tables) =>
    (tables.accounts ?? []).map((row) => String(row.password_hash)),
  );
}

export interface Scripted {
  readLink?: (tokenHash: string) => Promise<LinkReading>;
  provisionOrganization?: (
    request: ProvisioningRequest,
  ) => Promise<ProvisioningOutcome>;
}

/** A store whose calls answer as the test says (or reject, or never settle) and are counted. */
export function scriptedProvisioning(script: Scripted): {
  readonly store: ProvisioningStore;
  readonly readLink: ReturnType<typeof vi.fn>;
  readonly provisionOrganization: ReturnType<typeof vi.fn>;
} {
  const readLink = vi.fn(
    script.readLink ?? (() => Promise.reject(new Error("unscripted"))),
  );
  const provisionOrganization = vi.fn(
    script.provisionOrganization ??
      (() => Promise.reject(new Error("unscripted"))),
  );
  const store = { readLink, provisionOrganization } as ProvisioningStore;
  provisionWith(store);
  return { store, readLink, provisionOrganization };
}
