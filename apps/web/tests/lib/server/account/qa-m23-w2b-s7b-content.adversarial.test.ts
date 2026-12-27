import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type {
  OrganizationId,
  OrganizationSettings,
} from "@lemnaria/persistence";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  AccountMailOrder,
  AccountMailPreparation,
} from "@/lib/server/account/queue-account-mail";
import type { CustomerMailMessage } from "@/lib/server/mail/customer-mail";
import {
  DEPLOYMENT_MAIL_IDENTITY,
  type MailSenderIdentity,
} from "@/lib/server/mail/mail-identity";
import {
  accountMailKey,
  accountMailLocaleOf,
  buildAccountMail,
  type AccountMailRequest,
} from "@/lib/server/mail/account-mail-messages";
import { readPublicOrigin } from "@/lib/server/public-origin";
import { loadEffectiveMessages } from "@/lib/server/translations/effective-messages";
import { sha256Hex } from "@/lib/server/sha256-hex";

import {
  LEMNARIA_DISPLAY_NAME,
  replaceSettingsRow,
  useMailReadyOrganizations,
} from "../../../support/mail-ready-organizations";
import { settingsWithOwnAddress } from "../../../support/organization-own-settings";
import {
  probeSettingsStore,
  resetSettingsWorld,
} from "../../../support/organization-settings-world";
import { useOrganizationDirectory } from "../../../support/request-world";
import {
  languageOfWords,
  ordersOfEveryKind,
  originsNamedIn,
} from "../../../support/qa-m23-w2b-s7b-support";
import { ACME, BETA, LEMNARIA } from "../organization/directory-for-tests";

/**
 * M23 W2b S7b, adversarial. What an account mail says and is sent as, over every kind of mail: another organization's
 * never carries the deployment's origin, the name "Lemnaria", or another organization's name, host or address, in the
 * sender's identity or in any part of the message, with organizations interleaved in one process; its language is the
 * account's when offered and the organization's own otherwise, for every pair; Lemnaria's is what the files and the
 * deployment's origin write, kind by kind and in both languages; and a name made of markup, ICU syntax or entities is
 * only ever text.
 */
const sent = vi.hoisted(() => [] as CustomerMailMessage[]);
const identityOfMessage = vi.hoisted(() => new Map<object, unknown>());
const afterTasks = vi.hoisted(() => [] as (() => unknown)[]);

vi.mock("@/lib/server/mail/create-customer-mail-sender", () => ({
  createCustomerMailSender: (_environment: unknown, identity: unknown) => {
    return {
      kind: "sender" as const,
      sender: {
        audience: "customer" as const,
        send: (message: CustomerMailMessage) => {
          sent.push(message);
          identityOfMessage.set(message, identity);
          return Promise.resolve({ ok: true as const });
        },
      },
    };
  },
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (task: () => unknown) => {
    afterTasks.push(task);
  },
}));

const { prepareAccountMail, queueAccountMail } = await import(
  "@/lib/server/account/queue-account-mail"
);

const DEPLOYMENT_ORIGIN = "https://deployment-sentinel.example";
const A_NAME = "Acme-Sentinel";
const B_NAME = "Beta-Sentinel";
const A_HOST = "shop.acme-sentinel.example";
const B_HOST = "shop.beta-sentinel.example";
const A_ADDRESS = "desk@acme-sentinel.example";
const B_ADDRESS = "desk@beta-sentinel.example";
const LEMNARIA_ID = LEMNARIA.id;

let recipients = 0;
function uniqueRecipient(): string {
  recipients += 1;
  return `person${String(recipients)}@recipient.example`;
}

async function drain(): Promise<void> {
  while (afterTasks.length > 0) await afterTasks.shift()?.();
}

beforeEach(() => {
  sent.length = 0;
  identityOfMessage.clear();
  afterTasks.length = 0;
  resetSettingsWorld();
  vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", DEPLOYMENT_ORIGIN);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function useSentinelOrganizations(
  names: { a: string; b: string } = { a: A_NAME, b: B_NAME },
): void {
  useOrganizationDirectory(
    new FakeOrganizationDirectory({
      organizations: [
        { ...LEMNARIA, displayName: LEMNARIA_DISPLAY_NAME },
        { ...ACME, displayName: names.a },
        { ...BETA, displayName: names.b },
      ],
      domains: [
        { host: A_HOST, organizationId: ACME.id, isCanonical: true },
        { host: B_HOST, organizationId: BETA.id, isCanonical: true },
        { host: "other.acme-sentinel.example", organizationId: ACME.id },
      ],
    }),
  );
  replaceSettingsRow(ACME.id, settingsWithOwnAddress(A_ADDRESS));
  replaceSettingsRow(BETA.id, settingsWithOwnAddress(B_ADDRESS));
}

async function readyOf(organization: OrganizationId) {
  const preparation: AccountMailPreparation =
    await prepareAccountMail(organization);
  if (preparation.kind !== "ready") throw new Error("expected a readiness");
  return preparation.readiness;
}

/**
 * One organization's mail of every kind, sent after the response: the messages to `recipient`, and the identity each
 * was sent as. Many runs may be under way at once, so a run is told from another's by its recipient alone.
 */
async function mailOf(
  organization: OrganizationId,
  recipient: string,
  locale: string,
): Promise<{ messages: CustomerMailMessage[]; identity: MailSenderIdentity }> {
  const readiness = await readyOf(organization);
  for (const order of ordersOfEveryKind(recipient, locale)) {
    queueAccountMail(readiness, order);
  }
  await drain();
  const messages = sent.filter((message) => message.recipient === recipient);
  const identitiesOfThem = new Set(
    messages.map((message) => JSON.stringify(identityOfMessage.get(message))),
  );
  expect([...identitiesOfThem]).toHaveLength(1);
  return {
    messages,
    identity: identityOfMessage.get(messages[0] ?? {}) as MailSenderIdentity,
  };
}

describe("organizations interleaved in one process", () => {
  it("writes each one's mail of every kind with its own name, host and address, and none of another's, of the deployment's, or Lemnaria's", async () => {
    useSentinelOrganizations();
    const mixed = await Promise.all(
      [ACME.id, BETA.id, LEMNARIA_ID, ACME.id, BETA.id].map(
        (organization, index) =>
          mailOf(
            organization,
            `person${String(index)}@recipient.example`,
            index % 2 === 0 ? "ro" : "ru",
          ),
      ),
    );
    const byOrganization = new Map([
      [A_NAME, [mixed[0], mixed[3]]],
      [B_NAME, [mixed[1], mixed[4]]],
    ]);

    for (const [name, runs] of byOrganization) {
      const own =
        name === A_NAME
          ? {
              host: A_HOST,
              address: A_ADDRESS,
              foreign: [B_NAME, B_HOST, B_ADDRESS, "beta-sentinel"],
            }
          : {
              host: B_HOST,
              address: B_ADDRESS,
              foreign: [A_NAME, A_HOST, A_ADDRESS, "acme-sentinel"],
            };
      for (const run of runs) {
        expect(run?.messages).toHaveLength(9);
        expect(run?.identity).toEqual({
          kind: "organization",
          displayName: name,
          replyTo: own.address,
        });
        const everything = JSON.stringify([
          run?.messages,
          run?.identity,
        ]).toLowerCase();
        expect(everything).not.toMatch(/lemnaria/);
        expect(everything).not.toContain("deployment-sentinel");
        for (const foreign of own.foreign) {
          expect(everything).not.toContain(foreign.toLowerCase());
        }
        for (const message of run?.messages ?? []) {
          const origins = originsNamedIn(
            `${message.text}\n${message.html ?? ""}`,
          );
          for (const origin of origins)
            expect(origin).toBe(`https://${own.host}`);
          expect(`${message.subject}${message.text}`).toContain(name);
        }
      }
    }
  });

  it("gives Lemnaria's mail the deployment's origin and the deployment's bare identity, whoever else is being served", async () => {
    useSentinelOrganizations();
    const [a, lemnaria, b] = await Promise.all([
      mailOf(ACME.id, "a@recipient.example", "ro"),
      mailOf(LEMNARIA_ID, "l@recipient.example", "ro"),
      mailOf(BETA.id, "b@recipient.example", "ro"),
    ]);

    expect(lemnaria.identity).toEqual(DEPLOYMENT_MAIL_IDENTITY);
    const everything = JSON.stringify(lemnaria.messages);
    expect(everything).not.toMatch(/acme-sentinel|beta-sentinel/i);
    for (const message of lemnaria.messages) {
      for (const origin of originsNamedIn(
        `${message.text}${message.html ?? ""}`,
      )) {
        expect(origin).toBe(DEPLOYMENT_ORIGIN);
      }
    }
    expect(a.messages).toHaveLength(9);
    expect(b.messages).toHaveLength(9);
  });

  it("holds under a store that answers each organization at a different, shuffled moment", async () => {
    useSentinelOrganizations();
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.constantFrom(ACME.id, BETA.id, LEMNARIA_ID), {
          minLength: 2,
          maxLength: 8,
        }),
        fc.array(fc.integer({ min: 0, max: 15 }), {
          minLength: 8,
          maxLength: 8,
        }),
        async (order, delays) => {
          sent.length = 0;
          resetSettingsWorld();
          useSentinelOrganizations();
          for (const [index, id] of [ACME.id, BETA.id].entries()) {
            const own = id === ACME.id ? A_ADDRESS : B_ADDRESS;
            probeSettingsStore(
              id,
              () =>
                new Promise<OrganizationSettings>((resolve) => {
                  setTimeout(() => {
                    resolve(settingsWithOwnAddress(own));
                  }, delays[index] ?? 0);
                }),
            );
          }
          const runs = await Promise.all(
            order.map((id, index) =>
              mailOf(id, `p${String(index)}@recipient.example`, "ro").then(
                (run) => ({ id, run }),
              ),
            ),
          );

          for (const { id, run } of runs) {
            const text = JSON.stringify(run.messages);
            if (id === ACME.id) {
              expect(text).not.toMatch(
                /beta-sentinel|lemnaria|deployment-sentinel/i,
              );
            }
            if (id === BETA.id) {
              expect(text).not.toMatch(
                /acme-sentinel|lemnaria|deployment-sentinel/i,
              );
            }
            if (id === LEMNARIA_ID)
              expect(text).not.toMatch(/acme-sentinel|beta-sentinel/i);
          }
        },
      ),
      { seed: 20_261_224, numRuns: 60 },
    );
  });
});

describe("a name made of markup, ICU syntax, entities or the placeholder itself", () => {
  const NAMES = [
    "<script>alert(1)</script>",
    '"><img src=x onerror=alert(1)>',
    "A & B <b>bold</b>",
    "{brand}",
    "{count, plural, other {x}}",
    "It's {x} a'b ''",
    "&amp; &lt;i&gt;",
    "Acme\u00a0Ltd",
    '<a href="https://evil.example">click</a>',
  ];

  it.each(NAMES)(
    "(%j) is text in the subject and the body, and is never read as markup or as a message",
    async (name) => {
      useSentinelOrganizations({ a: name, b: B_NAME });

      const { messages } = await mailOf(ACME.id, uniqueRecipient(), "ro");

      expect(messages).toHaveLength(9);
      for (const message of messages) {
        const html = message.html ?? "";
        expect(html).not.toMatch(
          /<script|<img|<b>|<i>|<a href="https:\/\/evil/i,
        );
        expect(message.subject).not.toMatch(/[\r\n]/);
        expect(message.text).toContain(name);
      }
      expect(
        messages
          .map(({ subject }) => subject)
          .some((subject) => subject.includes(name)),
      ).toBe(true);
    },
  );
});

describe("the language of an account's mail, over every offer and every stored language", () => {
  const OFFERS: readonly (readonly ["ro" | "ru", ...("ro" | "ru")[]])[] = [
    ["ro"],
    ["ru"],
    ["ro", "ru"],
    ["ru", "ro"],
  ];
  const STORED = [
    "ro",
    "ru",
    "ro-md",
    "ru-md",
    "RO",
    "Ru",
    "",
    " ",
    "en",
    "ro ",
    " ro",
    "ro\n",
    "ro\u0000",
    "__proto__",
    "constructor",
    "toString",
    "hasOwnProperty",
    "\u0440\u0443",
    "ro,ru",
    "ro;q=1",
    "../ru",
    "ro/../ru",
  ];

  function expectedLocale(
    offered: readonly string[],
    defaultLocale: string,
    stored: string,
  ): string {
    return offered.includes(stored) ? stored : defaultLocale;
  }

  it.each(
    OFFERS.flatMap((offer) =>
      offer.map((defaultLocale) => [offer, defaultLocale] as const),
    ),
  )(
    "offer %j with default %s: words, lang, link path and subject agree with the account's language when offered and with the default when not",
    async (offer, defaultLocale) => {
      for (const stored of STORED) {
        useMailReadyOrganizations();
        replaceSettingsRow(ACME.id, {
          ...settingsWithOwnAddress(),
          locales: [...offer],
          defaultLocale,
        });
        resetSettingsWorldReadings();
        const { messages } = await mailOf(ACME.id, uniqueRecipient(), stored);
        const expected = expectedLocale(offer, defaultLocale, stored);

        expect(messages, JSON.stringify(stored)).toHaveLength(9);
        for (const message of messages) {
          expect(
            languageOfWords(`${message.subject}${message.text}`),
            JSON.stringify([stored, message.subject]),
          ).toBe(expected);
          expect(message.html ?? "").toContain(`lang="${expected}"`);
          for (const origin of originsNamedIn(message.text))
            expect(origin).toBe("https://acme.example");
          const links = [
            ...message.text.matchAll(/https:\/\/acme\.example\/([^/\s#]*)\//g),
          ].map(([, language]) => language);
          for (const language of links) expect(language).toBe(expected);
        }
      }
    },
  );

  it("never reads a stored language off the prototype chain or as a path: no link of any mail has a segment other than `ro` or `ru`", async () => {
    useMailReadyOrganizations();
    for (const stored of [
      "__proto__",
      "constructor",
      "../ru",
      "ro/../ru",
      "ro\u0000",
    ]) {
      resetSettingsWorldReadings();
      const { messages } = await mailOf(ACME.id, uniqueRecipient(), stored);
      for (const message of messages) {
        for (const [
          ,
          segment,
        ] of `${message.text}${message.html ?? ""}`.matchAll(
          /https:\/\/acme\.example\/([^/\s"'#<]*)\//g,
        )) {
          expect(["ro", "ru"]).toContain(segment);
        }
      }
    }
  });
});

function resetSettingsWorldReadings(): void {
  Reflect.deleteProperty(
    globalThis,
    Symbol.for("lemnaria.organizationSettingsSnapshot"),
  );
}

describe("Lemnaria's account mail, as the parent commit wrote it", () => {
  function requestFor(
    order: AccountMailOrder,
    locale: "ro" | "ru",
  ): AccountMailRequest {
    const origin = readPublicOrigin({
      LEMNARIA_PUBLIC_ORIGIN: DEPLOYMENT_ORIGIN,
    });
    if (origin.status !== "configured") throw new Error("origin");
    const link = { origin: origin.origin };
    switch (order.kind) {
      case "confirm-email":
      case "reset-password":
      case "email-change":
      case "email-changed":
        return {
          kind: order.kind,
          locale,
          link: { ...link, token: order.token },
        };
      case "already-registered":
      case "email-change-address-in-use":
        return { kind: order.kind, locale, link };
      case "email-change-requested":
        return {
          kind: order.kind,
          locale,
          link,
          requestedAddress: order.requestedAddress,
        };
      case "password-changed":
      case "email-change-reverted":
        return { kind: order.kind, locale };
    }
  }

  it.each(["ro", "ru", "ro-md", "en", "", "constructor"])(
    "writes every kind for an account of %j with the key, the words, the link and the sender the parent wrote",
    async (stored) => {
      useMailReadyOrganizations();
      const recipient = uniqueRecipient();
      const { messages, identity } = await mailOf(
        LEMNARIA_ID,
        recipient,
        stored,
      );
      const orders = ordersOfEveryKind(recipient, stored);
      const parentLocale = accountMailLocaleOf(stored);
      const files = await loadEffectiveMessages(LEMNARIA_ID, parentLocale);

      expect(identity).toEqual(DEPLOYMENT_MAIL_IDENTITY);
      expect(messages).toHaveLength(orders.length);
      for (const [index, order] of orders.entries()) {
        const content = buildAccountMail(
          requestFor(order, parentLocale),
          files,
        );
        const key = accountMailKey(
          order.kind,
          "token" in order ? sha256Hex(order.token) : undefined,
        );
        const message = messages[index];

        expect(message?.recipient).toBe(recipient);
        expect({
          subject: message?.subject,
          text: message?.text,
          html: message?.html,
        }).toEqual(content);
        if ("token" in order) expect(message?.key).toBe(key);
        else
          expect(message?.key).toMatch(
            new RegExp(`^account-mail/${order.kind}/`),
          );
      }
    },
  );

  it("is unavailable for Lemnaria, as the parent was, exactly when the deployment's origin is missing or malformed", async () => {
    useMailReadyOrganizations();
    for (const value of [
      undefined,
      "",
      "not a url",
      "http://deployment-sentinel.example",
      "https://a.example/path",
    ]) {
      resetSettingsWorldReadings();
      if (value === undefined) vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", "");
      else vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", value);

      const preparation = await prepareAccountMail(LEMNARIA_ID);
      const parent = readPublicOrigin({ LEMNARIA_PUBLIC_ORIGIN: value });

      expect(preparation.kind === "ready", String(value)).toBe(
        parent.status === "configured",
      );
    }
  });
});
