import { AsyncLocalStorage } from "node:async_hooks";

import { fc } from "@fast-check/vitest";
import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import {
  FakeContactSubmissionStore,
  FakeContactSubmissionTables,
  FakeOrganizationDirectory,
  FakeSentKitchenViewRepository,
  type FakeOrganization,
  type OrganizationSettings,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { asciiMailboxOf } from "@/lib/server/mail/plain-mailbox";

import {
  bodyOf,
  callbackBodyOf,
} from "../../../lib/server/contact/submit-contact-harness";
import {
  ACME,
  BETA,
  LEMNARIA,
} from "../../../lib/server/organization/directory-for-tests";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { settingsWithOwnAddress } from "../../../support/organization-own-settings";
import {
  probeSettingsStore,
  resetSettingsWorld,
  seedSettings,
} from "../../../support/organization-settings-world";
import { freshPlatformCeilingStore } from "../../../support/platform-ceiling-store";
import { useOrganizationDirectory } from "../../../support/request-world";
import {
  resetRequestWorld,
  stubHostSourceAsHost,
  worldState,
} from "../../../support/request-world-state";

/**
 * M23 W2b S5, attack 1: leaks. The route is run through the real Gmail adapter with only the SMTP transport faked, so what
 * is observed is what would reach the wire: the recipient, the From, the Reply-To, the subject, the text and the html of
 * every notice, and every line written. The deployment's inbox and origin are sentinels no organization of the test holds,
 * and "Lemnaria" is the one name only Lemnaria's own mail may carry.
 */
const DEPLOYMENT_INBOX = "inbox-sentinel@inbox-sentinel.example";
const DEPLOYMENT_ORIGIN_HOST = "origin-sentinel.example";
const DEPLOYMENT_ORIGIN = `https://${DEPLOYMENT_ORIGIN_HOST}`;
const ACME_HOST = "shop.acme.example";
const BETA_HOST = "shop.beta.example";
const CUSTOMER_MARKER = "Zorba Fakeperson";

interface Wire {
  readonly to?: unknown;
  readonly from?: unknown;
  readonly replyTo?: unknown;
  readonly subject?: unknown;
  readonly text?: unknown;
  readonly html?: unknown;
}

const world = vi.hoisted(() => ({
  stores: new Map<number, unknown>(),
  views: new Map<number, unknown>(),
  wire: [] as unknown[],
}));

vi.mock("nodemailer", () => ({
  createTransport: () => ({
    sendMail: (options: unknown) => {
      world.wire.push(options);
      return Promise.resolve({
        accepted: [(options as Wire).to],
        rejected: [],
      });
    },
    close: () => undefined,
  }),
}));
vi.mock("@/lib/server/contact/contact-submission-store-instance", () => ({
  getContactSubmissionStore: (organization: number) =>
    world.stores.get(organization),
}));
vi.mock("@/lib/server/contact/sent-mark-store-instance", () =>
  import("../../../support/sent-mark-store-fake").then((fake) =>
    fake.fakeSentMarkStoreModule(),
  ),
);
vi.mock("@/lib/server/load-owned-design", () => ({
  loadOwnedDesign: () =>
    Promise.resolve({
      kind: "found",
      design: KITCHEN_L_DESIGN,
      revision: "1",
    }),
}));
vi.mock("@/lib/server/repository", () => ({
  getSentKitchenViewRepository: (organization: number) =>
    world.views.get(organization),
}));

let POST: typeof import("../../../../src/app/api/contact-submissions/route").POST;
let warn: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;
let requestCounter = 0;

const BETA_ORGANIZATION: FakeOrganization = {
  ...BETA,
  displayName: "Beta Mobila",
};

function directoryOf(
  acmeName: string,
  hasCanonicalHost: boolean,
): FakeOrganizationDirectory {
  return new FakeOrganizationDirectory({
    organizations: [
      { ...LEMNARIA, displayName: "Lemnaria" },
      { ...ACME, displayName: acmeName },
      BETA_ORGANIZATION,
    ],
    domains: [
      {
        host: ACME_HOST,
        organizationId: ACME.id,
        isCanonical: hasCanonicalHost,
      },
      { host: BETA_HOST, organizationId: BETA.id, isCanonical: true },
    ],
  });
}

/**
 * The request world holds the request's headers once, for the whole test, so two requests in flight at once would both
 * resolve their organization from whichever host was set last. Here each request has its own, as a server's has: the
 * headers the resolver reads are those of the request whose work is running.
 */
const headersOfTheRunningRequest = new AsyncLocalStorage<Headers>();

class PerRequestHeaders extends Headers {
  override get(name: string): string | null {
    return headersOfTheRunningRequest.getStore()?.get(name) ?? super.get(name);
  }
  override has(name: string): boolean {
    return headersOfTheRunningRequest.getStore()?.has(name) ?? super.has(name);
  }
}

/** A new process: modules, lines written once, stores and the settings readings. */
async function startProcess(): Promise<void> {
  vi.resetModules();
  ({ POST } = await import(
    "../../../../src/app/api/contact-submissions/route"
  ));
  const tables = new FakeContactSubmissionTables();
  for (const [organization, prefix] of [
    [LEMNARIA_ORGANIZATION_ID, "L"],
    [ACME.id, "A"],
    [BETA.id, "B"],
  ] as const) {
    let sequence = 0;
    world.stores.set(
      organization,
      new FakeContactSubmissionStore(
        organization,
        {
          proposeReference: () => {
            sequence += 1;
            return `LM-${prefix}${String(sequence).padStart(7, "0")}`;
          },
        },
        tables,
      ),
    );
    world.views.set(
      organization,
      new FakeSentKitchenViewRepository(organization),
    );
  }
  world.wire.length = 0;
  warn.mockClear();
  error.mockClear();
  resetSettingsWorld();
  resetRequestWorld();
  worldState().headers = new PerRequestHeaders();
  stubHostSourceAsHost();
  freshPlatformCeilingStore();
}

beforeEach(() => {
  vi.stubEnv("LEMNARIA_E2E_FAKE_MAIL", undefined);
  vi.stubEnv("GOOGLE_EMAIL", "mailer@mailer-account.example");
  vi.stubEnv("GOOGLE_APP_PASSWORD", "abcdefghijklmnop");
  vi.stubEnv("LEAD_NOTIFICATION_ADDRESS", DEPLOYMENT_INBOX);
  vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", DEPLOYMENT_ORIGIN);
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  error = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
});

function post(body: string, host: string | undefined): Promise<Response> {
  const served = host ?? "unmapped.example";
  return headersOfTheRunningRequest.run(new Headers({ host: served }), () =>
    POST(
      new NextRequest("https://lemnaria.test/api/contact-submissions", {
        method: "POST",
        body,
        headers: {
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
          "x-forwarded-for": `${String(20 + (requestCounter % 200))}.${String(requestCounter % 250)}.1.7`,
          ...(host === undefined ? {} : { host }),
        },
      }),
    ),
  );
}

function everythingWritten(): string {
  return JSON.stringify([...warn.mock.calls, ...error.mock.calls]);
}

function nextRequestId(): string {
  requestCounter += 1;
  return `req_qa${String(requestCounter).padStart(14, "0")}`;
}

/** Everything of one organization's notice that could carry a deployment value or another shop's name. */
function carriedBy(wire: unknown): string {
  return JSON.stringify(wire);
}

const FLAG_VALUES: readonly unknown[] = [
  false,
  undefined,
  null,
  "true",
  "TRUE",
  1,
  0,
  "yes",
  [true],
  { value: true },
];

const ADDRESSES: readonly (string | null)[] = [
  null,
  "shop@acme.md",
  "Shop.Owner@ACME.MD",
  " shop@acme.md ",
  "shop@acme.md,boss@acme.md",
  "Acme <shop@acme.md>",
  "shop@acme",
  "shop@@acme.md",
  "",
  "shop@bücher.example",
  "shop@acme.md\r\nBcc: spy@spy.example",
  '"shop"@acme.md',
  `${"x".repeat(250)}@acme.md`,
];

const NAMES: readonly string[] = [
  "Acme Kuhni",
  // eslint-disable-next-line no-restricted-syntax -- a Romanian name a customer organization may carry: the notice must hold it as data, not as the platform's wording
  "Bucătării Acme",
  "Кухни Акме",
  "A",
  "Acme <b>x</b>",
  "Acme {brand} {0}",
  "O'Brien's '{kitchens}'",
  'Acme & Sons "Ltd"; Bcc: x@y.z',
  "x".repeat(100),
];

const settingsArbitrary = fc.record({
  usesDeploymentNotificationAddress: fc.constantFrom(...FLAG_VALUES),
  usesDeploymentOrigin: fc.constantFrom(...FLAG_VALUES),
  usesDeploymentShopPhone: fc.constantFrom(...FLAG_VALUES),
  notificationAddress: fc.constantFrom(...ADDRESSES),
});

function acmeSettings(
  generated: Record<string, unknown>,
): OrganizationSettings {
  return {
    ...settingsWithOwnAddress(),
    ...generated,
  } as unknown as OrganizationSettings;
}

describe("an organization whose flags are not exactly true is never mailed with a deployment value", () => {
  it("carries no deployment inbox, no deployment origin and no 'Lemnaria' in any field of its notice or any line, over generated settings, names, hosts and bodies", async () => {
    await fc.assert(
      fc.asyncProperty(
        settingsArbitrary,
        fc.constantFrom(...NAMES),
        fc.boolean(),
        fc.boolean(),
        async (generated, name, hasCanonicalHost, isDesign) => {
          await startProcess();
          useOrganizationDirectory(directoryOf(name, hasCanonicalHost));
          const settings = acmeSettings(generated);
          probeSettingsStore(ACME.id, () => Promise.resolve(settings));

          const body = isDesign
            ? bodyOf({ clientRequestId: nextRequestId() })
            : callbackBodyOf({ clientRequestId: nextRequestId() });
          const answer = await post(body, ACME_HOST);

          const carried = carriedBy(world.wire) + everythingWritten();
          expect(carried).not.toContain(DEPLOYMENT_INBOX);
          expect(carried).not.toContain(DEPLOYMENT_ORIGIN_HOST);
          expect(carried.toLowerCase()).not.toContain("lemnaria");
          expect([200, 502, 503]).toContain(answer.status);
          expect(world.wire.length).toBeLessThanOrEqual(1);
          const [sent] = world.wire as Wire[];
          if (sent !== undefined) {
            expect(answer.status).toBe(200);
            expect(typeof sent.to).toBe("string");
            expect(sent.to).toBe(asciiMailboxOf(settings.notificationAddress));
            expect(String(sent.to)).not.toMatch(/[\s,<>;]/u);
            expect(JSON.stringify(sent.from)).toContain(
              "mailer@mailer-account.example",
            );
            expect(carriedBy(sent.replyTo)).not.toContain("lemnaria");
            expect(String(sent.html)).not.toContain("<b>x</b>");
          } else {
            expect(answer.status).not.toBe(200);
          }
        },
      ),
      { numRuns: 60 },
    );
  }, 120_000);
});

describe("an organization with a valid own address is mailed when it can be, whatever its other settings say", () => {
  it("answers 200 and sends exactly one notice to its own address exactly when the address is one plain mailbox and the name stands", async () => {
    await fc.assert(
      fc.asyncProperty(settingsArbitrary, async (generated) => {
        await startProcess();
        useOrganizationDirectory(directoryOf("Acme Kuhni", true));
        const settings = acmeSettings(generated);
        probeSettingsStore(ACME.id, () => Promise.resolve(settings));

        const answer = await post(
          callbackBodyOf({ clientRequestId: nextRequestId() }),
          ACME_HOST,
        );

        const mailbox = asciiMailboxOf(settings.notificationAddress);
        const hasDeploymentFlag =
          (settings.usesDeploymentNotificationAddress as unknown) === true;
        expect(hasDeploymentFlag).toBe(false);
        expect(world.wire).toHaveLength(mailbox === undefined ? 0 : 1);
        expect(answer.status).toBe(mailbox === undefined ? 502 : 200);
      }),
      { numRuns: 40 },
    );
  }, 120_000);
});

describe("requests of different organizations interleaved in one process", () => {
  it("keep each notice to its own recipient, name and origin, in whatever order they are made and however often", async () => {
    await fc.assert(
      fc.asyncProperty(
        // The every-request bucket of an organization admits three in a window, so no more than three of each.
        fc
          .array(fc.constantFrom("lemnaria", "acme", "beta"), {
            minLength: 2,
            maxLength: 9,
          })
          .filter((order) =>
            ["lemnaria", "acme", "beta"].every(
              (who) => order.filter((each) => each === who).length <= 3,
            ),
          ),
        async (order) => {
          await startProcess();
          useOrganizationDirectory(directoryOf("Acme Kuhni", true));
          seedSettings(ACME.id, settingsWithOwnAddress("shop@acme.md"));
          seedSettings(BETA.id, settingsWithOwnAddress("office@beta.md"));

          const answers = await Promise.all(
            order.map((who) =>
              post(
                bodyOf({ clientRequestId: nextRequestId() }),
                who === "lemnaria"
                  ? undefined
                  : who === "acme"
                    ? ACME_HOST
                    : BETA_HOST,
              ),
            ),
          );

          const bodies = await Promise.all(
            answers.map((answer) => answer.clone().text()),
          );
          expect(
            answers.map((answer) => answer.status),
            bodies.join(" | "),
          ).toEqual(order.map(() => 200));
          const sent = world.wire as Wire[];
          expect(sent).toHaveLength(order.length);
          for (const message of sent) {
            const body = `${String(message.text)}${String(message.html)}${String(message.subject)}`;
            const who = /LM-([LAB])/u.exec(body)?.[1];
            expect(who, "every notice names its own reference").toBeDefined();
            if (who === "L") {
              expect(message.to).toBe(DEPLOYMENT_INBOX);
              expect(message.replyTo).toBeUndefined();
              expect(body).toContain(`${DEPLOYMENT_ORIGIN}/ro/s/`);
              expect(body).not.toContain("Acme");
              expect(body).not.toContain("Beta");
            } else {
              const own = who === "A" ? "shop@acme.md" : "office@beta.md";
              const other = who === "A" ? "Beta" : "Acme";
              expect(message.to).toBe(own);
              expect(message.replyTo).toBe(own);
              expect(body).not.toContain(DEPLOYMENT_ORIGIN_HOST);
              expect(body).not.toContain(other);
              expect(body.toLowerCase()).not.toContain("lemnaria");
              expect(body).toContain(
                `https://shop.${who === "A" ? "acme" : "beta"}.example/ro/s/`,
              );
            }
          }
          expect(everythingWritten()).not.toContain(CUSTOMER_MARKER);
          expect(everythingWritten()).not.toContain("shop@acme.md");
          expect(everythingWritten()).not.toContain("office@beta.md");
        },
      ),
      { numRuns: 25 },
    );
  }, 120_000);
});
