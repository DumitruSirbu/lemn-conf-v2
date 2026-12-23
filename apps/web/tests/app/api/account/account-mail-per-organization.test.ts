import type { OrganizationId } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { schedulePasswordChangedNotice } from "@/lib/server/account/password-changed-notice";
import { scheduleEmailChangeRevertedNotice } from "@/lib/server/account/email-change-reverted-notice";
import type { CustomerMailMessage } from "@/lib/server/mail/customer-mail";

import {
  drainAfterTasks,
  forgetAfterTasks,
} from "../../../support/after-queue";
import {
  DEFAULT_PASSWORD,
  PUBLIC_ORIGIN,
  accountRequest,
  captureConsole,
  freshAccountWorld,
  hashOf,
  sha256Hex,
  type OrganizationAwareAccountWorld,
} from "../../../support/account-world";
import {
  replaceSettingsRow,
  useOrganizationsWithoutCanonicalHost,
  useMailReadyOrganizations,
} from "../../../support/mail-ready-organizations";
import { settingsWithOwnAddress } from "../../../support/organization-own-settings";
import {
  probeSettingsStore,
  resetSettingsWorld,
} from "../../../support/organization-settings-world";
import { serveRequestsFrom } from "../../../support/request-world";
import {
  HOST_OF_A,
  ORGANIZATION_A,
  accountRowsOf,
  aTokenValue,
  plantClient,
  plantPendingEmailChange,
  worldOfAAndB,
  type PlantedClient,
} from "./two-organization-account-fixtures";

// M23 W2b S7b (D11, plan section 9 rows S7b): the seven callers of `prepareAccountMail`, each with an organization whose
// mail cannot be written, and the order and the wait of the three that take an address, whoever the address is.

/** The store's asks about an address or its account: not the session's own (the change request's signed-in client). */
const LOOKS_AT_AN_ADDRESS =
  /^accounts\.(?:find|createUnverified|issue|isReserved)/;

const probe = vi.hoisted(() => ({
  events: [] as string[],
  identities: [] as unknown[],
  sent: [] as unknown[],
}));
const flag = vi.hoisted(() => ({ on: true }));

vi.mock("@/account/profile/email-change-enabled", () => ({
  get EMAIL_CHANGE_ENABLED() {
    return flag.on;
  },
}));
// The asks are recorded at the getter, bound to the store itself, so a store's calls to its own methods are not counted.
vi.mock("@/lib/server/account/account-store-instance", async () => {
  const world = await import("../../../support/account-world");
  const inner = world.organizationAwareAccountStoreModule();
  return {
    getAccountStore: (organization: number) => {
      const store = inner.getAccountStore(organization as never);
      return new Proxy(store, {
        get(target, property) {
          const member: unknown = Reflect.get(target, property, target);
          if (typeof member !== "function" || typeof property !== "string") {
            return member;
          }
          return (...args: unknown[]): unknown => {
            probe.events.push(`accounts.${property}`);
            return (member as (...rest: unknown[]) => unknown).apply(
              target,
              args,
            );
          };
        },
      });
    },
  };
});
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareSessionStoreModule(),
  ),
);
vi.mock("@/lib/server/account/account-kitchen-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareAccountKitchenStoreModule(),
  ),
);
vi.mock("@/lib/server/contact/sent-mark-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareSentMarkStoreModule(),
  ),
);
vi.mock("@/lib/server/account/turnstile-verification", () =>
  import("../../../support/account-world").then((world) =>
    world.turnstileModule(),
  ),
);
vi.mock("@/lib/server/account/breached-password", () => ({
  isBreachedPassword: () => Promise.resolve("not-breached" as const),
}));
vi.mock("@/lib/server/mail/create-customer-mail-sender", () => ({
  createCustomerMailSender: (_environment: unknown, identity: unknown) => {
    probe.events.push("sender-built");
    probe.identities.push(identity);
    return {
      kind: "sender" as const,
      sender: {
        audience: "customer" as const,
        send: (message: unknown) => {
          probe.events.push("mail-sent");
          probe.sent.push(message);
          return Promise.resolve({ ok: true as const });
        },
      },
    };
  },
}));
vi.mock("next/server", async (original) => {
  const queue = await import("../../../support/after-queue");
  return queue.nextServerModule(await original<typeof import("next/server")>());
});

const { POST: registerRoute } = await import(
  "@/app/api/account/register/route"
);
const { POST: requestResetRoute } = await import(
  "@/app/api/account/password-reset/request/route"
);
const { POST: requestChangeRoute } = await import(
  "@/app/api/account/email-change/route"
);
const { POST: confirmChangeRoute } = await import(
  "@/app/api/account/email-change/confirm/route"
);
const { POST: signInRoute } = await import("@/app/api/account/login/route");

const A: OrganizationId = ORGANIZATION_A.id;
const OWNER_ADDRESS = "owner@example.test";
const KNOWN_ADDRESS = "known@example.test";
const UNKNOWN_ADDRESS = "unknown@example.test";
const PASSWORD = "a registration passphrase 55";
const MOVED_ADDRESS = "moved@example.test";
/** What a mail waits for the settings store's own answer (the reader's figure, spelled here as its tests do). */
const MAIL_SETTINGS_DEADLINE_MS = 5_000;

let world: OrganizationAwareAccountWorld;
let capture: ReturnType<typeof captureConsole>;

function startWorld(): void {
  freshAccountWorld();
  world = worldOfAAndB();
  forgetAfterTasks();
  probe.events.length = 0;
  probe.identities.length = 0;
  probe.sent.length = 0;
  resetSettingsWorld();
  useMailReadyOrganizations();
}

beforeEach(() => {
  flag.on = true;
  capture = captureConsole();
  vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", PUBLIC_ORIGIN);
  startWorld();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function recordTheSettingsReadsOfA(): void {
  probeSettingsStore(A, () => {
    probe.events.push("settings-read");
    return Promise.resolve(settingsWithOwnAddress());
  });
}

function postToA(path: string, json: unknown, cookie?: string) {
  serveRequestsFrom(HOST_OF_A);
  return accountRequest(path, {
    method: "POST",
    json,
    ...(cookie === undefined ? {} : { cookie }),
    headers: { "x-forwarded-for": "192.0.2.10" },
  });
}

function register(email: string) {
  return registerRoute(
    postToA("/api/account/register", {
      email,
      password: PASSWORD,
      locale: "ro",
      privacyNoticeVersion: "2026-10-draft",
    }),
  );
}

function requestReset(email: string) {
  return requestResetRoute(
    postToA("/api/account/password-reset/request", { email }),
  );
}

function requestChange(client: PlantedClient, newEmail: string) {
  return requestChangeRoute(
    postToA(
      "/api/account/email-change",
      { currentPassword: DEFAULT_PASSWORD, newEmail },
      client.cookie,
    ),
  );
}

async function plantAccountOfA(
  email: string,
  { isVerified }: { isVerified: boolean },
): Promise<void> {
  if (isVerified) {
    await plantClient(world, A, email);
    return;
  }
  const { accounts } = world.storesOf(A);
  await accounts.createUnverified({
    email,
    emailNormalForm: email,
    phone: undefined,
    locale: "ro",
    privacyNoticeVersion: "placeholder",
    passwordHash: await hashOf(DEFAULT_PASSWORD),
  });
}

async function plantRussianAccountOfA(email: string): Promise<void> {
  const { accounts } = world.storesOf(A);
  const passwordHash = await hashOf(DEFAULT_PASSWORD);
  const created = await accounts.createUnverified({
    email,
    emailNormalForm: email,
    phone: undefined,
    locale: "ru",
    privacyNoticeVersion: "placeholder",
    passwordHash,
  });
  if (created.kind !== "created") throw new Error("plant: address taken");
  const tokenHash = sha256Hex(`verify-${created.accountId}`);
  await accounts.issueToken({
    accountId: created.accountId,
    purpose: "verify-email",
    tokenHash,
    expiresAt: new Date(world.now().getTime() + 3_600_000),
  });
  await accounts.confirmEmail({
    tokenHash,
    accountId: created.accountId,
    verifiedPasswordHash: passwordHash,
  });
}

function rowsOfA(): string {
  return accountRowsOf(world.storesOf(A));
}

function mailEventsOfA(): string[] {
  return capture
    .accountLines()
    .filter(({ event }) => event === "mail")
    .map(({ outcome }) => outcome);
}

describe("an organization whose identity cannot be used (no canonical host, no deployment flag)", () => {
  beforeEach(() => {
    useOrganizationsWithoutCanonicalHost();
  });

  it("registers no account, and answers unavailable, before any row changes", async () => {
    const before = rowsOfA();

    const answer = await register(UNKNOWN_ADDRESS);
    await drainAfterTasks();

    expect(answer.status).toBe(503);
    expect(rowsOfA()).toBe(before);
    expect(probe.events).toEqual([]);
  });

  it("issues no reset token, and answers unavailable, for an address whose account exists", async () => {
    await plantAccountOfA(KNOWN_ADDRESS, { isVerified: true });
    const before = rowsOfA();

    const answer = await requestReset(KNOWN_ADDRESS);
    await drainAfterTasks();

    expect(answer.status).toBe(503);
    expect(rowsOfA()).toBe(before);
    expect(probe.sent).toEqual([]);
  });

  it("starts no address change, and answers unavailable", async () => {
    const client = await plantClient(world, A, OWNER_ADDRESS);
    const before = rowsOfA();

    const answer = await requestChange(client, MOVED_ADDRESS);
    await drainAfterTasks();

    expect(answer.status).toBe(503);
    expect(rowsOfA()).toBe(before);
    expect(probe.sent).toEqual([]);
  });

  it("consumes no change token and moves no address, so the person can click again", async () => {
    const client = await plantClient(world, A, OWNER_ADDRESS);
    const token = await plantPendingEmailChange(world, client, MOVED_ADDRESS);
    const before = rowsOfA();

    serveRequestsFrom(HOST_OF_A);
    const answer = await confirmChangeRoute(
      postToA("/api/account/email-change/confirm", { token }),
    );
    await drainAfterTasks();

    expect(answer.status).toBe(503);
    expect(rowsOfA()).toBe(before);
    expect(probe.sent).toEqual([]);
  });

  it("issues no confirmation token and sends nothing when an unconfirmed account signs in with its password", async () => {
    await plantAccountOfA(KNOWN_ADDRESS, { isVerified: false });
    const before = rowsOfA();

    await signInRoute(
      postToA("/api/account/login", {
        email: KNOWN_ADDRESS,
        password: DEFAULT_PASSWORD,
      }),
    );
    await drainAfterTasks();

    expect(rowsOfA()).toBe(before);
    expect(probe.events).not.toContain("accounts.issueToken");
    expect(probe.sent).toEqual([]);
    expect(mailEventsOfA()).toEqual(["unavailable"]);
  });

  it("sends no password-changed notice, and says so once", async () => {
    schedulePasswordChangedNotice(A, {
      email: KNOWN_ADDRESS,
      locale: "ro",
    });
    await drainAfterTasks();

    expect(probe.sent).toEqual([]);
    expect(mailEventsOfA()).toEqual(["unavailable"]);
  });

  it("sends no notice of a reverted address change, and says so once", async () => {
    scheduleEmailChangeRevertedNotice({
      organization: A,
      leftEmail: KNOWN_ADDRESS,
      restoredEmail: OWNER_ADDRESS,
      locale: "ro",
    });
    await drainAfterTasks();

    expect(probe.sent).toEqual([]);
    expect(mailEventsOfA()).toEqual(["unavailable"]);
  });
});

describe("an organization whose identity can be used", () => {
  function theMailOf(index: number): CustomerMailMessage {
    return probe.sent[index] as CustomerMailMessage;
  }

  it("sends the notice after a password change as the organization, with a link on its own origin, from after()", async () => {
    schedulePasswordChangedNotice(A, { email: KNOWN_ADDRESS, locale: "ro" });
    expect(probe.sent).toEqual([]);

    await drainAfterTasks();

    expect(probe.identities).toEqual([
      {
        kind: "organization",
        displayName: "acme",
        replyTo: "shop@acme.md",
      },
    ]);
    expect(theMailOf(0).recipient).toBe(KNOWN_ADDRESS);
    expect(JSON.stringify(theMailOf(0))).not.toMatch(/lemnaria/i);
    expect(mailEventsOfA()).toEqual(["succeeded"]);
  });

  it("sends the confirmation link of a sign-in as the organization, on the organization's origin", async () => {
    await plantAccountOfA(KNOWN_ADDRESS, { isVerified: false });

    await signInRoute(
      postToA("/api/account/login", {
        email: KNOWN_ADDRESS,
        password: DEFAULT_PASSWORD,
      }),
    );
    await drainAfterTasks();

    expect(probe.sent).toHaveLength(1);
    expect(theMailOf(0).text).toContain("https://acme.example/ro/account/");
    expect(theMailOf(0).text).not.toContain(PUBLIC_ORIGIN);
  });

  it("sends a registration's confirmation as the organization, on its origin, in Romanian, with its address to answer", async () => {
    const answer = await register(UNKNOWN_ADDRESS);
    await drainAfterTasks();

    expect(answer.status).toBe(202);
    expect(probe.identities).toEqual([
      { kind: "organization", displayName: "acme", replyTo: "shop@acme.md" },
    ]);
    expect(theMailOf(0).recipient).toBe(UNKNOWN_ADDRESS);
    expect(theMailOf(0).text).toContain(
      "https://acme.example/ro/account/verify-email",
    );
    expect(JSON.stringify(theMailOf(0))).not.toMatch(/lemnaria/i);
  });

  it("writes the reset mail of an account stored in Russian in Romanian when the organization offers Romanian alone", async () => {
    replaceSettingsRow(A, {
      ...settingsWithOwnAddress(),
      locales: ["ro"],
      defaultLocale: "ro",
    });
    await plantRussianAccountOfA(KNOWN_ADDRESS);

    const answer = await requestReset(KNOWN_ADDRESS);
    await drainAfterTasks();

    expect(answer.status).toBe(202);
    expect(theMailOf(0).text).toContain(
      "https://acme.example/ro/account/reset-password",
    );
    expect(theMailOf(0).text).not.toContain("/ru/");
    expect(JSON.stringify(theMailOf(0))).not.toMatch(/[\u0400-\u04FF]/);
  });

  it("sends the notice after a reverted address change as the organization", async () => {
    scheduleEmailChangeRevertedNotice({
      organization: A,
      leftEmail: KNOWN_ADDRESS,
      restoredEmail: OWNER_ADDRESS,
      locale: "ro",
    });
    await drainAfterTasks();

    expect(probe.identities).toHaveLength(1);
    expect(mailEventsOfA()).toEqual(["succeeded"]);
  });
});

/** What a request does before its answer is sent, in order: the asks of the settings, the sender and the store. */
interface AddressPath {
  readonly name: string;
  /** Registration's three statements differ by name between a free and a held address, by design (L4a). */
  readonly statementsDifferByName: boolean;
  readonly prepare: (address: string, isKnown: boolean) => Promise<void>;
  readonly send: (address: string) => Promise<Response>;
}

/** The signed-in client the address change request is made as, planted by that path's `prepare`. */
let owner: PlantedClient;

const ADDRESS_PATHS: readonly AddressPath[] = [
  {
    name: "registration",
    statementsDifferByName: true,
    prepare: async (address, isKnown) => {
      if (isKnown) await plantAccountOfA(address, { isVerified: true });
    },
    send: register,
  },
  {
    name: "the reset request",
    statementsDifferByName: false,
    prepare: async (address, isKnown) => {
      if (isKnown) await plantAccountOfA(address, { isVerified: true });
    },
    send: requestReset,
  },
  {
    name: "the address change request",
    statementsDifferByName: false,
    prepare: async (address, isKnown) => {
      owner = await plantClient(world, A, OWNER_ADDRESS);
      if (isKnown) await plantAccountOfA(address, { isVerified: true });
    },
    send: (address) => requestChange(owner, address),
  },
];

/** One request on a fresh world; the order of the asks it made before the answer, and the answer's status. */
async function askedBeforeTheAnswer(
  path: AddressPath,
  address: string,
  isKnown: boolean,
): Promise<{ events: string[]; status: number }> {
  startWorld();
  recordTheSettingsReadsOfA();
  await path.prepare(address, isKnown);
  probe.events.length = 0;
  const answer = await path.send(address);
  return { events: [...probe.events], status: answer.status };
}

/** The calls as compared: each statement of the store named for its place alone where its name is allowed to differ. */
function comparableCalls(
  path: AddressPath,
  events: readonly string[],
): string[] {
  return events.map((event) =>
    path.statementsDifferByName && event.startsWith("accounts.")
      ? "accounts.<statement>"
      : event,
  );
}

describe("whether an address has an account", () => {
  it.each(ADDRESS_PATHS)(
    "asks the same calls in the same order for an address with an account and one without, in $name, before it answers",
    async (path) => {
      const known = await askedBeforeTheAnswer(path, KNOWN_ADDRESS, true);
      const unknown = await askedBeforeTheAnswer(path, UNKNOWN_ADDRESS, false);

      expect(known.status).toBe(unknown.status);
      expect(comparableCalls(path, known.events)).toEqual(
        comparableCalls(path, unknown.events),
      );
    },
  );

  it.each(ADDRESS_PATHS)(
    "looks at no address in $name until the identity is read",
    async (path) => {
      const asks = await askedBeforeTheAnswer(path, KNOWN_ADDRESS, true);

      const identityRead = asks.events.indexOf("sender-built");
      const askedBefore = asks.events
        .slice(0, identityRead)
        .filter((event) => LOOKS_AT_AN_ADDRESS.test(event));
      expect(identityRead).toBeGreaterThanOrEqual(0);
      expect(askedBefore).toEqual([]);
    },
  );

  it.each(ADDRESS_PATHS)(
    "does not change how long $name waits for an organization whose settings never answer",
    async (path) => {
      const waits: number[] = [];
      for (const [address, isKnown] of [
        [KNOWN_ADDRESS, true],
        [UNKNOWN_ADDRESS, false],
      ] as const) {
        vi.useRealTimers();
        startWorld();
        await path.prepare(address, isKnown);
        probeSettingsStore(A, () => new Promise(() => undefined));
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        waits.push(await timeOfAnswer(path.send(address)));
      }

      expect(waits).toEqual([
        MAIL_SETTINGS_DEADLINE_MS,
        MAIL_SETTINGS_DEADLINE_MS,
      ]);
    },
  );
});

/** The fake milliseconds a request took to answer unavailable, ticking one at a time up to a bound. */
async function timeOfAnswer(pending: Promise<Response>): Promise<number> {
  let answer: Response | undefined;
  void pending.then((made) => {
    answer = made;
  });
  const startedAt = Date.now();
  await vi.advanceTimersByTimeAsync(MAIL_SETTINGS_DEADLINE_MS - 1);
  expect(answer).toBeUndefined();
  await vi.advanceTimersByTimeAsync(1);
  await pending;
  expect(answer?.status).toBe(503);
  return Date.now() - startedAt;
}

describe("a token the confirm link is given", () => {
  it("is judged for its form before the identity is read: a malformed one answers link-invalid and asks nothing", async () => {
    useOrganizationsWithoutCanonicalHost();

    const answer = await confirmChangeRoute(
      postToA("/api/account/email-change/confirm", { token: "short" }),
    );

    expect(answer.status).toBe(400);
    expect(probe.events).toEqual([]);
  });

  it("is looked for after the identity is read: a well-formed one is unavailable when the identity is not usable", async () => {
    useOrganizationsWithoutCanonicalHost();

    const answer = await confirmChangeRoute(
      postToA("/api/account/email-change/confirm", { token: aTokenValue() }),
    );

    expect(answer.status).toBe(503);
  });
});
