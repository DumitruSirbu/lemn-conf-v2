import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SESSION_COOKIE_NAME } from "@/lib/server/account/session-cookie";
import { IDLE_LIFETIME_SECONDS_BY_ROLE } from "@/lib/server/account/session-lifetimes";
import { mintEmailToken } from "@/lib/server/account/email-token";
import type { CustomerMailMessage } from "@/lib/server/mail/customer-mail";
import type { OrganizationId } from "@lemnaria/persistence";

import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
} from "../../../lib/server/organization/directory-for-tests";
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
  freshOrganizationAwareAccountWorld,
  hashOf,
  jsonOf,
  setCookieLinesOf,
  wireOf,
  type OrganizationAwareAccountWorld,
} from "../../../support/account-world";
import { serveRequestsFrom } from "../../../support/request-world";
import { useMailReadyOrganizations } from "../../../support/mail-ready-organizations";

const oldCostHashes = vi.hoisted(() => ({ areAllOutdated: false }));

vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareAccountStoreModule(),
  ),
);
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
vi.mock("@/lib/server/account/breached-password", () =>
  import("../../../support/account-world").then((world) =>
    world.breachedPasswordModule(),
  ),
);
vi.mock("@/lib/server/mail/create-customer-mail-sender", () =>
  import("../../../support/account-world").then((world) =>
    world.customerMailSenderModule(),
  ),
);
vi.mock("@/lib/server/account/password-hash", async (original) => {
  const actual =
    await original<typeof import("@/lib/server/account/password-hash")>();
  return {
    ...actual,
    needsRehash: (phc: string) =>
      oldCostHashes.areAllOutdated || actual.needsRehash(phc),
  };
});
vi.mock("next/server", async (original) => {
  const queue = await import("../../../support/after-queue");
  return queue.nextServerModule(await original<typeof import("next/server")>());
});

const { POST: signInRoute } = await import("@/app/api/account/login/route");
const { POST: registerRoute } = await import(
  "@/app/api/account/register/route"
);
const { POST: requestResetRoute } = await import(
  "@/app/api/account/password-reset/request/route"
);
const { POST: completeResetRoute } = await import(
  "@/app/api/account/password-reset/complete/route"
);
const { POST: verifyEmailRoute } = await import(
  "@/app/api/account/verify-email/route"
);

/**
 * M18 W4b slice WB, backlog 388's second gate (plan section 7, W4b-11 a to e) and getter honesty (W4b-10) for the four
 * entry points that look an account up by what a stranger types: sign-in, registration, the reset request and its
 * completion, and the address confirmation.
 *
 * Two organizations share one in-memory database. An account is planted in B, and each request goes to A's host with
 * B's real identifiers (its address, its token): A's answer must be the ordinary one, B's rows must be byte for byte
 * what they were, and nothing is mailed. Each case is also run on B's host with the same identifiers, so a "nothing
 * happened" on A's host cannot be a request that never worked. No address is planted in both organizations: that is
 * W8a's case, until the old global key is dropped.
 */

const A: OrganizationId = ACME.id;
const B: OrganizationId = BETA.id;
const A_HOST = ACME_HOST;
const B_HOST = BETA_HOST;

const B_ADDRESS = "bianca.beta@example.test";
const UNKNOWN_ADDRESS = "nobody.at.all@example.test";
const REGISTRATION_PASSWORD = "a registration passphrase 55";
const NEW_PASSWORD = "a reset passphrase 123";
const PRIVACY_NOTICE_VERSION = "2026-10-draft";
const ONE_HOUR_MS = 3_600_000;

let organizationWorld: OrganizationAwareAccountWorld;
let sentMail: readonly CustomerMailMessage[];

beforeEach(() => {
  organizationWorld = freshOrganizationAwareAccountWorld([A, B]);
  sentMail = freshAccountWorld().mail.sent;
  forgetAfterTasks();
  oldCostHashes.areAllOutdated = false;
  captureConsole();
  useMailReadyOrganizations();
  vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", PUBLIC_ORIGIN);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------------------------------------------------
// Requests: each one is received on a host, and so resolves to that host's organization

type Host = typeof A_HOST | typeof B_HOST;

function postTo(host: Host, path: string, json: unknown) {
  serveRequestsFrom(host);
  return accountRequest(path, {
    method: "POST",
    json,
    headers: { "x-forwarded-for": "192.0.2.10" },
  });
}

function signIn(host: Host, email: string, password = DEFAULT_PASSWORD) {
  return signInRoute(postTo(host, "/api/account/login", { email, password }));
}

function register(host: Host, email: string) {
  return registerRoute(
    postTo(host, "/api/account/register", {
      email,
      password: REGISTRATION_PASSWORD,
      locale: "ro",
      privacyNoticeVersion: PRIVACY_NOTICE_VERSION,
    }),
  );
}

function requestReset(host: Host, email: string) {
  return requestResetRoute(
    postTo(host, "/api/account/password-reset/request", { email }),
  );
}

function completeReset(host: Host, token: string) {
  return completeResetRoute(
    postTo(host, "/api/account/password-reset/complete", {
      token,
      newPassword: NEW_PASSWORD,
    }),
  );
}

function verifyEmail(host: Host, token: string) {
  return verifyEmailRoute(
    postTo(host, "/api/account/verify-email", {
      token,
      password: DEFAULT_PASSWORD,
    }),
  );
}

/** What a request answered and what it mailed once the work after the response had run. */
async function answerAndMailOf(
  call: () => Promise<Response>,
): Promise<{ answer: Response; mail: CustomerMailMessage[] }> {
  const mailedBefore = sentMail.length;
  const answer = await call();
  await drainAfterTasks();
  return { answer, mail: sentMail.slice(mailedBefore) };
}

// ---------------------------------------------------------------------------------------------------------------------
// The partitions

interface PlantedAccount {
  readonly id: string;
  readonly email: string;
  readonly passwordHash: string;
}

/** An account of `organization` with the password `DEFAULT_PASSWORD`, confirmed or not, made through that organization's
 *  stores alone. */
async function plantAccount(
  organization: OrganizationId,
  email: string,
  { isVerified }: { isVerified: boolean },
): Promise<PlantedAccount> {
  const { accounts } = organizationWorld.storesOf(organization);
  const passwordHash = await hashOf(DEFAULT_PASSWORD);
  const created = await accounts.createUnverified({
    email,
    emailNormalForm: email.toLowerCase(),
    phone: undefined,
    locale: "ro",
    privacyNoticeVersion: PRIVACY_NOTICE_VERSION,
    passwordHash,
  });
  if (created.kind !== "created") throw new Error("plant: address taken");
  const planted = { id: created.accountId, email, passwordHash };
  if (isVerified) await confirmAddressOf(organization, planted);
  return planted;
}

async function confirmAddressOf(
  organization: OrganizationId,
  { id, passwordHash }: PlantedAccount,
): Promise<void> {
  const { accounts } = organizationWorld.storesOf(organization);
  const token = await plantToken(organization, id, "verify-email");
  const confirmed = await accounts.confirmEmail({
    tokenHash: token.hash,
    accountId: id,
    verifiedPasswordHash: passwordHash,
  });
  if (confirmed.kind === "invalid") throw new Error("plant: not confirmed");
}

/** A live token of the account, as the mail would carry it: its value is what a person types, its hash is what is held. */
async function plantToken(
  organization: OrganizationId,
  accountId: string,
  purpose: "verify-email" | "reset-password",
): Promise<{ value: string; hash: string }> {
  const minted = mintEmailToken();
  const issued = await organizationWorld
    .storesOf(organization)
    .accounts.issueToken({
      accountId,
      purpose,
      tokenHash: minted.hash,
      expiresAt: new Date(organizationWorld.now().getTime() + ONE_HOUR_MS),
    });
  if (issued.kind !== "issued") throw new Error("plant: token refused");
  return { value: minted.value, hash: minted.hash };
}

/** A live session of the account, made through its organization's session store. */
async function plantSession(
  organization: OrganizationId,
  account: PlantedAccount,
): Promise<string> {
  const minted = mintEmailToken();
  const created = await organizationWorld
    .storesOf(organization)
    .sessions.create({
      tokenHash: minted.hash,
      accountId: account.id,
      expectedPasswordHash: account.passwordHash,
      absoluteExpiresAt: new Date(
        organizationWorld.now().getTime() + ONE_HOUR_MS,
      ),
    });
  if (created.kind !== "created") throw new Error("plant: session refused");
  return minted.hash;
}

async function isSessionLive(
  organization: OrganizationId,
  tokenHash: string,
): Promise<boolean> {
  const lookup = await organizationWorld
    .storesOf(organization)
    .sessions.findLive({
      tokenHash,
      idleLifetimeSeconds: IDLE_LIFETIME_SECONDS_BY_ROLE,
    });
  return lookup.kind === "live";
}

/** Every `accounts` and `account_email_tokens` row the organization holds, as bytes. Dates are written out, so a token
 *  that was spent or a hash that was replaced shows. */
function rowsOf(organization: OrganizationId): string {
  const { tables } = organizationWorld.storesOf(organization).accounts;
  const ofOrganization = <Row extends { organizationId: OrganizationId }>(
    rows: Iterable<Row>,
  ): Row[] => [...rows].filter((row) => row.organizationId === organization);
  return JSON.stringify({
    accounts: ofOrganization(tables.accountsById.values()),
    tokens: ofOrganization(tables.tokensByHash.values()),
  });
}

/** Counts every session either organization is asked to start. */
function watchSessionStarts() {
  return {
    A: vi.spyOn(organizationWorld.storesOf(A).sessions, "create"),
    B: vi.spyOn(organizationWorld.storesOf(B).sessions, "create"),
  };
}

function sessionCookieOf(answer: Response): string | undefined {
  return setCookieLinesOf(answer).find((line) =>
    line.startsWith(`${SESSION_COOKIE_NAME}=`),
  );
}

function unknownToken(): string {
  return mintEmailToken().value;
}

// ---------------------------------------------------------------------------------------------------------------------
// (a) Sign-in

describe("W4b-11 (a): sign-in with another organization's address and password", () => {
  it.each([
    ["a confirmed", true],
    ["an unconfirmed", false],
  ])(
    "answers B's e-mail and password, on A's host, as an unknown e-mail, with %s account in B left untouched",
    async (_label, isVerified) => {
      await plantAccount(B, B_ADDRESS, { isVerified });
      const sessionStarts = watchSessionStarts();
      const bRowsBefore = rowsOf(B);
      const unknown = await answerAndMailOf(() =>
        signIn(A_HOST, UNKNOWN_ADDRESS),
      );

      const strangers = await answerAndMailOf(() => signIn(A_HOST, B_ADDRESS));

      expect(strangers.answer.status).toBe(401);
      expect(await jsonOf(strangers.answer)).toEqual({
        status: "invalid-credentials",
      });
      expect(await wireOf(strangers.answer)).toBe(await wireOf(unknown.answer));
      expect(sessionCookieOf(strangers.answer)).toBeUndefined();
      expect(sessionStarts.A).not.toHaveBeenCalled();
      expect(sessionStarts.B).not.toHaveBeenCalled();
      expect(rowsOf(B)).toBe(bRowsBefore);
      expect(strangers.mail).toEqual([]);
    },
  );

  it("control: the same e-mail and password on B's host sign B's account in, with a session in B alone", async () => {
    await plantAccount(B, B_ADDRESS, { isVerified: true });
    const sessionStarts = watchSessionStarts();

    const { answer } = await answerAndMailOf(() => signIn(B_HOST, B_ADDRESS));

    expect(answer.status).toBe(200);
    expect(await jsonOf(answer)).toEqual({ status: "signed-in", claimable: 0 });
    expect(sessionCookieOf(answer)).toBeDefined();
    expect(sessionStarts.B).toHaveBeenCalledTimes(1);
    expect(sessionStarts.A).not.toHaveBeenCalled();
  });

  it("control: an unconfirmed account on B's host is refused as before and is sent its confirmation link", async () => {
    await plantAccount(B, B_ADDRESS, { isVerified: false });
    const bRowsBefore = rowsOf(B);

    const { answer, mail } = await answerAndMailOf(() =>
      signIn(B_HOST, B_ADDRESS),
    );

    expect(answer.status).toBe(401);
    expect(mail.map(({ recipient }) => recipient)).toEqual([B_ADDRESS]);
    expect(rowsOf(B)).not.toBe(bRowsBefore);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// (b) Registration

describe("W4b-11 (b): registration with the address of another organization's unconfirmed account", () => {
  it("leaves B's row byte for byte as it was, answers A's ordinary 202, and mails only A's own confirmation", async () => {
    const planted = await plantAccount(B, B_ADDRESS, { isVerified: false });
    const bRowsBefore = rowsOf(B);
    const ordinary = await answerAndMailOf(() =>
      register(A_HOST, UNKNOWN_ADDRESS),
    );

    const { answer, mail } = await answerAndMailOf(() =>
      register(A_HOST, B_ADDRESS),
    );

    expect(answer.status).toBe(202);
    expect(await wireOf(answer)).toBe(await wireOf(ordinary.answer));
    expect(rowsOf(B)).toBe(bRowsBefore);
    expect(mail.map(({ subject }) => subject)).toEqual(
      ordinary.mail.map(({ subject }) => subject),
    );
    expect(mail.map(({ recipient }) => recipient)).toEqual([B_ADDRESS]);
    const ownRow = await organizationWorld
      .storesOf(A)
      .accounts.findByNormalForm(B_ADDRESS.toLowerCase());
    expect(ownRow).toMatchObject({
      kind: "found",
      account: { isEmailVerified: false },
    });
    expect(ownRow.kind === "found" && ownRow.account.id).not.toBe(planted.id);
  });

  it("control: on B's host the same registration replaces B's unconfirmed password and mails its confirmation", async () => {
    const planted = await plantAccount(B, B_ADDRESS, { isVerified: false });
    const bRowsBefore = rowsOf(B);

    const { answer, mail } = await answerAndMailOf(() =>
      register(B_HOST, B_ADDRESS),
    );

    expect(answer.status).toBe(202);
    expect(rowsOf(B)).not.toBe(bRowsBefore);
    expect(
      organizationWorld.storesOf(B).accounts.passwordHashOf(planted.id),
    ).not.toBe(planted.passwordHash);
    expect(mail).toHaveLength(1);
  });

  // 0048's per-organization e-mail key makes this premise unreachable on Neon; the test audit decides it (plan Q9).
  describe("on Neon in the expand window A's insert reads address-taken while A's lookups see nothing", () => {
    function answerAddressTakenWhileAHoldsNothing(): void {
      vi.spyOn(
        organizationWorld.storesOf(A).accounts,
        "createUnverified",
      ).mockResolvedValueOnce({ kind: "address-taken" });
    }

    it("answers A's ordinary 202 with a defined body, no 500, and leaves B's rows byte for byte as they were", async () => {
      await plantAccount(B, B_ADDRESS, { isVerified: false });
      const bRowsBefore = rowsOf(B);
      const ordinary = await answerAndMailOf(() =>
        register(A_HOST, UNKNOWN_ADDRESS),
      );
      answerAddressTakenWhileAHoldsNothing();

      const { answer } = await answerAndMailOf(() =>
        register(A_HOST, B_ADDRESS),
      );

      expect(answer.status).toBe(202);
      expect(await jsonOf(answer)).toEqual({ status: "check-inbox" });
      expect(await wireOf(answer)).toBe(await wireOf(ordinary.answer));
      expect(rowsOf(B)).toBe(bRowsBefore);
    });

    // Plan section 7 W4b-11 (b) says "no mail" here. The route's `not-written` branch (register-account.ts, the
    // `already-registered` order) queues an "already-registered" mail to the typed address instead, as it does for a
    // confirmed address. That branch is under ADR 0172's equal-work rule and this slice is organization plumbing alone,
    // so the assertion stays as the plan states it and is marked `it.fails` until the coordinator rules on it.
    it.fails("sends no mail at all", async () => {
      await plantAccount(B, B_ADDRESS, { isVerified: false });
      answerAddressTakenWhileAHoldsNothing();

      const { mail } = await answerAndMailOf(() => register(A_HOST, B_ADDRESS));

      expect(mail).toEqual([]);
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// (c) Password-reset request

describe("W4b-11 (c): a reset request for another organization's address", () => {
  it("answers as it does for an unknown address, mails nothing and issues no token in B", async () => {
    await plantAccount(B, B_ADDRESS, { isVerified: true });
    const bRowsBefore = rowsOf(B);
    const unknown = await answerAndMailOf(() =>
      requestReset(A_HOST, UNKNOWN_ADDRESS),
    );

    const { answer, mail } = await answerAndMailOf(() =>
      requestReset(A_HOST, B_ADDRESS),
    );

    expect(answer.status).toBe(202);
    expect(await wireOf(answer)).toBe(await wireOf(unknown.answer));
    expect(mail).toEqual([]);
    expect(unknown.mail).toEqual([]);
    expect(rowsOf(B)).toBe(bRowsBefore);
  });

  it("control: on B's host the same request mails B's account a reset link and issues the token in B", async () => {
    await plantAccount(B, B_ADDRESS, { isVerified: true });
    const bRowsBefore = rowsOf(B);

    const { answer, mail } = await answerAndMailOf(() =>
      requestReset(B_HOST, B_ADDRESS),
    );

    expect(answer.status).toBe(202);
    expect(mail.map(({ recipient }) => recipient)).toEqual([B_ADDRESS]);
    expect(rowsOf(B)).not.toBe(bRowsBefore);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// (d) Password-reset completion

describe("W4b-11 (d): completing a reset with another organization's live token", () => {
  it("answers invalid as for an unknown token, and leaves B's hash, sessions and tokens unchanged", async () => {
    const owner = await plantAccount(B, B_ADDRESS, { isVerified: true });
    const link = await plantToken(B, owner.id, "reset-password");
    const session = await plantSession(B, owner);
    const bRowsBefore = rowsOf(B);
    const unknown = await answerAndMailOf(() =>
      completeReset(A_HOST, unknownToken()),
    );

    const { answer, mail } = await answerAndMailOf(() =>
      completeReset(A_HOST, link.value),
    );

    expect(answer.status).toBe(400);
    expect(await jsonOf(answer)).toEqual({ status: "link-invalid" });
    expect(await wireOf(answer)).toBe(await wireOf(unknown.answer));
    expect(rowsOf(B)).toBe(bRowsBefore);
    expect(await isSessionLive(B, session)).toBe(true);
    expect(mail).toEqual([]);
  });

  it("control: the same link on B's host, after A's refusal, still works: it changes the password, ends B's session and sends the notice", async () => {
    const owner = await plantAccount(B, B_ADDRESS, { isVerified: true });
    const link = await plantToken(B, owner.id, "reset-password");
    const session = await plantSession(B, owner);
    await completeReset(A_HOST, link.value);

    const { answer, mail } = await answerAndMailOf(() =>
      completeReset(B_HOST, link.value),
    );

    expect(answer.status).toBe(200);
    expect(await jsonOf(answer)).toEqual({ status: "password-changed" });
    expect(
      organizationWorld.storesOf(B).accounts.passwordHashOf(owner.id),
    ).not.toBe(owner.passwordHash);
    expect(await isSessionLive(B, session)).toBe(false);
    expect(mail.map(({ recipient }) => recipient)).toEqual([B_ADDRESS]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// (e) Address confirmation

describe("W4b-11 (e): confirming an address with another organization's live token", () => {
  it("answers invalid as for an unknown token, leaves B's account unconfirmed and starts no session", async () => {
    const owner = await plantAccount(B, B_ADDRESS, { isVerified: false });
    const link = await plantToken(B, owner.id, "verify-email");
    const sessionStarts = watchSessionStarts();
    const bRowsBefore = rowsOf(B);
    const unknown = await answerAndMailOf(() =>
      verifyEmail(A_HOST, unknownToken()),
    );

    const { answer, mail } = await answerAndMailOf(() =>
      verifyEmail(A_HOST, link.value),
    );

    expect(answer.status).toBe(400);
    expect(await jsonOf(answer)).toEqual({
      status: "link-or-password-invalid",
    });
    expect(await wireOf(answer)).toBe(await wireOf(unknown.answer));
    expect(sessionCookieOf(answer)).toBeUndefined();
    expect(sessionStarts.A).not.toHaveBeenCalled();
    expect(sessionStarts.B).not.toHaveBeenCalled();
    expect(rowsOf(B)).toBe(bRowsBefore);
    expect(mail).toEqual([]);
    const lookup = await organizationWorld
      .storesOf(B)
      .accounts.findById(owner.id);
    expect(lookup).toMatchObject({
      kind: "found",
      account: { isEmailVerified: false },
    });
  });

  it("control: the same token on B's host, after A's refusal, still works: B is confirmed and signed in, in B alone", async () => {
    const owner = await plantAccount(B, B_ADDRESS, { isVerified: false });
    const link = await plantToken(B, owner.id, "verify-email");
    await verifyEmail(A_HOST, link.value);
    const sessionStarts = watchSessionStarts();

    const { answer } = await answerAndMailOf(() =>
      verifyEmail(B_HOST, link.value),
    );

    expect(answer.status).toBe(200);
    expect(sessionCookieOf(answer)).toBeDefined();
    expect(sessionStarts.B).toHaveBeenCalledTimes(1);
    expect(sessionStarts.A).not.toHaveBeenCalled();
    const lookup = await organizationWorld
      .storesOf(B)
      .accounts.findById(owner.id);
    expect(lookup).toMatchObject({
      kind: "found",
      account: { isEmailVerified: true },
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// W4b-10 Getter honesty

interface EntryPoint {
  readonly name: string;
  readonly isSessionStarted: boolean;
  readonly run: (own: OwnPartition) => Promise<Response>;
  /** The one address the entry point mails, when it mails. */
  readonly mailedTo?: (own: OwnPartition) => string;
}

/** What an organization holds for the five entry points: a confirmed account with a live reset link, an unconfirmed
 *  one with a live confirmation link. Addresses are unique across organizations. */
interface OwnPartition {
  readonly organization: OrganizationId;
  readonly host: Host;
  readonly confirmed: PlantedAccount;
  readonly unconfirmed: PlantedAccount;
  readonly resetToken: string;
  readonly unconfirmedToken: string;
}

const ENTRY_POINTS: readonly EntryPoint[] = [
  {
    name: "sign-in",
    isSessionStarted: true,
    run: ({ host, confirmed }) => signIn(host, confirmed.email),
  },
  {
    name: "sign-in on an unconfirmed account (the confirmation is sent again)",
    isSessionStarted: false,
    run: ({ host, unconfirmed }) => signIn(host, unconfirmed.email),
    mailedTo: ({ unconfirmed }) => unconfirmed.email,
  },
  {
    name: "sign-in on a hash of an older cost (the hash is replaced)",
    isSessionStarted: true,
    run: ({ host, confirmed }) => {
      oldCostHashes.areAllOutdated = true;
      return signIn(host, confirmed.email);
    },
  },
  {
    name: "registration",
    isSessionStarted: false,
    run: ({ host, organization }) =>
      register(host, `fresh.${String(organization)}@example.test`),
  },
  {
    name: "reset request",
    isSessionStarted: false,
    run: ({ host, confirmed }) => requestReset(host, confirmed.email),
    mailedTo: ({ confirmed }) => confirmed.email,
  },
  {
    name: "reset completion",
    isSessionStarted: true,
    run: ({ host, resetToken }) => completeReset(host, resetToken),
  },
  {
    name: "reset completion whose acknowledgement was lost (the recovery reads the account again)",
    isSessionStarted: true,
    run: ({ organization, host, resetToken }) => {
      loseTheAcknowledgementOfTheNextReset(organization);
      return completeReset(host, resetToken);
    },
  },
  {
    name: "address confirmation",
    isSessionStarted: true,
    run: ({ host, unconfirmedToken }) => verifyEmail(host, unconfirmedToken),
  },
];

async function plantPartition(
  organization: OrganizationId,
  host: Host,
): Promise<OwnPartition> {
  const label = String(organization);
  const confirmed = await plantAccount(
    organization,
    `confirmed.${label}@example.test`,
    { isVerified: true },
  );
  const unconfirmed = await plantAccount(
    organization,
    `unconfirmed.${label}@example.test`,
    { isVerified: false },
  );
  return {
    organization,
    host,
    confirmed,
    unconfirmed,
    resetToken: (await plantToken(organization, confirmed.id, "reset-password"))
      .value,
    unconfirmedToken: (
      await plantToken(organization, unconfirmed.id, "verify-email")
    ).value,
  };
}

/** The reset commits and then its answer is lost, as a dropped connection loses it. */
function loseTheAcknowledgementOfTheNextReset(
  organization: OrganizationId,
): void {
  const { accounts } = organizationWorld.storesOf(organization);
  const commit = accounts.completeReset.bind(accounts);
  vi.spyOn(accounts, "completeReset").mockImplementationOnce(async (reset) => {
    await commit(reset);
    throw new Error("the acknowledgement was lost");
  });
}

function forgetAskedOrganizations(): void {
  const { asked } = organizationWorld;
  asked.accounts.length = 0;
  asked.sessions.length = 0;
  asked.kitchens.length = 0;
  asked.sentMarks.length = 0;
}

describe("W4b-10: every getter an entry point reaches is asked for the organization of the request's host", () => {
  const PARTITIONS: readonly [string, OrganizationId, Host][] = [
    ["A", A, A_HOST],
    ["B", B, B_HOST],
  ];

  describe.each(ENTRY_POINTS)("$name", (entry) => {
    it.each(PARTITIONS)(
      "on %s's host asks the account getter, and the session getter where a session is started, for %s alone",
      async (_label, organization, host) => {
        const own = await plantPartition(organization, host);
        forgetAskedOrganizations();

        const { answer, mail } = await answerAndMailOf(() => entry.run(own));

        expect(answer.status).toBeLessThan(500);
        if (entry.mailedTo !== undefined) {
          expect(mail.map(({ recipient }) => recipient)).toEqual([
            entry.mailedTo(own),
          ]);
        }
        const { asked } = organizationWorld;
        expect(asked.accounts.length).toBeGreaterThan(0);
        expect(new Set(asked.accounts)).toEqual(new Set([organization]));
        expect(new Set(asked.sessions)).toEqual(
          new Set(entry.isSessionStarted ? [organization] : []),
        );
        expect(asked.kitchens).toEqual([]);
        expect(asked.sentMarks).toEqual([]);
      },
    );
  });
});
