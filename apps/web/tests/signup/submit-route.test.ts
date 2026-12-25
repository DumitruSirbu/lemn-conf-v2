import { createHash } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildGmailMessage,
  type GmailMessageOptions,
} from "@/lib/server/mail/gmail-mail-sender";
import type { MailConfiguration } from "@/lib/server/mail/mail-configuration";
import { MAIL_SENT_CEILING } from "@/lib/server/rate-limit/limit-policy";
import roMessages from "@/messages/ro.json";
import { PLATFORM_NAME } from "@/signup/platform-name";

import { requireLeafAt } from "../support/catalogues";
import { currentPlatformCeilingStore } from "../support/platform-ceiling-store";
import { currentSignUpWorld } from "../support/signup-store";
import {
  forgetMintedTokens,
  forgetSenders,
  mintedTokens,
  scheduling,
  senders,
  sentMails,
} from "../support/signup-submit-mocks";
import {
  captureConsole,
  stubSiteverify,
  stubSubmitEnvironment,
  submitPost,
  VALID_FORM,
  VALID_NORMAL_FORM,
  wholeOf,
  type ConsoleCapture,
} from "../support/signup-submit-world";
import { drainAfterTasks, forgetAfterTasks } from "../support/after-queue";
import { SIGNUP_HOST } from "../support/signup-surface-world";
import {
  forbidNetwork,
  releaseNetwork,
} from "../lib/server/mail/mail-test-support";

vi.mock("next/server", async (original) => {
  const mocks = await import("../support/signup-submit-mocks");
  return mocks.nextServerWithRefusableAfter(
    await original<typeof import("next/server")>(),
  );
});
vi.mock("@/lib/server/mail/fake-mail-sender", async (original) => {
  const mocks = await import("../support/signup-submit-mocks");
  return mocks.fakeMailSenderModule(
    await original<typeof import("@/lib/server/mail/fake-mail-sender")>(),
  );
});
vi.mock("@/lib/server/account/email-token", async (original) => {
  const mocks = await import("../support/signup-submit-mocks");
  return mocks.emailTokenModule(
    await original<typeof import("@/lib/server/account/email-token")>(),
  );
});

const route = await import("@/app/api/signup/submit/route");

/**
 * M23 W5-S4a, the submit route's accepted path (plan section 5, row submit): what is held, what the mail is, whose it is
 * and where its token is. The order of the steps and the answers that must not differ are in the two files beside this.
 */

const NO_STORE = "private, no-store";
const MAILBOX = "Orders.Desk@Mail.Example.COM";
const CONFIGURATION: MailConfiguration = {
  senderAddress: MAILBOX,
  appPassword: "ZxQ8vK3pWmRt5Yn2",
  notificationAddress: "inbox@example.com",
};
const LINK_PATTERN = /https:\/\/[^\s"<]+#t=([A-Za-z0-9_-]+)/;

let output: ConsoleCapture;

beforeEach(() => {
  forbidNetwork();
  stubSubmitEnvironment();
  stubSiteverify();
  output = captureConsole();
  forgetSenders();
  forgetMintedTokens();
  forgetAfterTasks();
  scheduling.isRefused = false;
});

afterEach(() => {
  releaseNetwork();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function heldRows() {
  return [...currentSignUpWorld().database.committed().signUps.values()];
}

function sha256Hex(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** Submits, drains what was queued after the response, and gives the one mail that was sent. */
async function submittedAndMailed(form: Readonly<Record<string, unknown>>) {
  const response = await route.POST(submitPost(form));
  await drainAfterTasks();
  const [mail] = sentMails();
  if (mail === undefined) throw new Error("no mail was sent");
  return { response, mail };
}

/** The Romanian catalogue's sentence with the platform's name where `{brand}` stands, as the mail should say it. */
function wordsOf(key: string): string {
  return requireLeafAt(roMessages, key).replace("{brand}", PLATFORM_NAME);
}

function tokenOf(text: string): string {
  const token = LINK_PATTERN.exec(text)?.[1];
  if (token === undefined) throw new Error("the mail holds no link");
  return token;
}

describe("the route's segment configuration", () => {
  it("runs on Node, never prerendered, and with a function limit of 60 s, above the deadlines of its own steps and its mail", () => {
    expect(route.runtime).toBe("nodejs");
    expect(route.dynamic).toBe("force-dynamic");
    expect(route.maxDuration).toBe(60);
  });
});

describe("a valid sign-up", () => {
  it("answers 202 with the code and no sentence, uncached, and holds exactly one row", async () => {
    const response = await route.POST(submitPost());

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ status: "check-inbox" });
    expect(response.headers.get("cache-control")).toBe(NO_STORE);
    expect(heldRows()).toHaveLength(1);
  });

  it("holds the name and the facts as the form gave them, with the address in both forms and the visitor's own default language", async () => {
    await route.POST(submitPost());

    const [row] = heldRows();
    expect(row).toMatchObject({
      slug: "freshname",
      displayName: "Mobila Acme SRL",
      email: "Owner@Acme-Mobila.example.test",
      emailNormalForm: VALID_NORMAL_FORM,
      locales: ["ro", "ru"],
      defaultLocale: "ru",
      consumedAtMs: null,
      organizationId: null,
    });
    expect(row?.id).toMatch(/^[A-Za-z0-9_-]{21}$/);
  });

  it("sends the mail after the response and not before it, once, to the address the visitor typed (its domain written as the transport writes it)", async () => {
    const response = await route.POST(submitPost());

    expect(response.status).toBe(202);
    expect(sentMails()).toEqual([]);

    await drainAfterTasks();

    const mails = sentMails();
    expect(mails).toHaveLength(1);
    expect(mails[0]?.addressing.recipient).toEqual({
      kind: "address",
      address: "Owner@acme-mobila.example.test",
    });
  });

  it("does not look at the mail's fate: the answer is the same 202 whatever the send came to", async () => {
    senders.scriptedOutcomes.push({ ok: false, kind: "refused" });

    const response = await route.POST(submitPost());
    await drainAfterTasks();

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ status: "check-inbox" });
  });
});

describe("the token", () => {
  it("is 256 bits from the generator, and only its SHA-256 is stored", async () => {
    const { mail } = await submittedAndMailed(VALID_FORM);

    const token = tokenOf(mail.message.text);
    expect(mintedTokens).toEqual([token]);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, "base64url")).toHaveLength(32);
    expect(heldRows()[0]?.tokenHash).toBe(sha256Hex(token));
  });

  it("is a different one for each sign-up", async () => {
    await route.POST(submitPost(VALID_FORM));
    await route.POST(
      submitPost(
        { ...VALID_FORM, subdomain: "othername" },
        { network: "198.51.100.4" },
      ),
    );

    expect(mintedTokens).toHaveLength(2);
    expect(new Set(mintedTokens).size).toBe(2);
  });

  it("appears nowhere but the mail's link: not in the answer, a header, a line written, the row, the key, the sender or the subject", async () => {
    const { response, mail } = await submittedAndMailed(VALID_FORM);
    const token = tokenOf(mail.message.text);

    const everywhereElse = [
      JSON.stringify(await wholeOf(response)),
      ...output.linesWritten(),
      JSON.stringify(heldRows()),
      mail.message.key,
      mail.message.subject,
      JSON.stringify(mail.addressing),
    ];
    for (const place of everywhereElse) {
      expect(place).not.toContain(token);
    }
    expect(mail.message.text.split(token)).toHaveLength(2);
    expect(mail.message.html?.split(token)).toHaveLength(3);
  });

  it("has an idempotency key that is made of neither the token nor its hash", async () => {
    const { mail } = await submittedAndMailed(VALID_FORM);
    const token = tokenOf(mail.message.text);

    expect(mail.message.key).toMatch(/^signup-verification\/[0-9a-f]{32}$/);
    expect(mail.message.key).not.toContain(sha256Hex(token).slice(0, 16));
  });
});

describe("the link", () => {
  it("is built from the configured sign-up host, in Romanian, on the verify page, with the token in the fragment", async () => {
    const { mail } = await submittedAndMailed(VALID_FORM);

    const token = tokenOf(mail.message.text);
    expect(mail.message.text.split("\n")).toContain(
      `https://${SIGNUP_HOST}/ro/signup/verify#t=${token}`,
    );
    expect(mail.message.html).toContain(
      `<a href="https://${SIGNUP_HOST}/ro/signup/verify#t=${token}"`,
    );
  });

  it("never takes its host from the request: a spelling that normalises to the sign-up host does not reach it", async () => {
    stubSiteverify();
    const response = await route.POST(
      submitPost(VALID_FORM, { host: "SIGNUP.tenants.example:4330" }),
    );
    await drainAfterTasks();

    expect(response.status).toBe(202);
    const [mail] = sentMails();
    expect(mail?.message.text).toContain(`https://${SIGNUP_HOST}/ro/`);
    expect(mail?.message.text).not.toMatch(/4330|SIGNUP\./);
  });

  it("is refused as a deployment fault, with nothing held, when the configured host is no public name", async () => {
    vi.stubEnv("PLATFORM_SIGNUP_HOST", "signup");
    stubSiteverify({ success: true, action: "signup", hostname: "signup" });

    const response = await route.POST(
      submitPost(VALID_FORM, { host: "signup" }),
    );

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "unavailable" });
    expect(heldRows()).toEqual([]);
    expect(output.signUpLines()).toContainEqual({
      event: "verification-mail-not-sent",
      reason: "not-built",
    });
  });
});

describe("the mail", () => {
  it("is written in Romanian whatever the sign-up's default language, and the row keeps the language chosen", async () => {
    const { mail } = await submittedAndMailed({
      ...VALID_FORM,
      defaultLanguage: "ru",
    });

    expect(mail.message.text).toContain("Link-ul este valabil 24 de ore");
    expect(mail.message.html).toContain('lang="ro"');
    expect(/\p{Script=Cyrillic}/u.test(mail.message.text)).toBe(false);
    expect(/\p{Script=Cyrillic}/u.test(mail.message.subject)).toBe(false);
    expect(heldRows()[0]?.defaultLocale).toBe("ru");
  });

  it("speaks as the platform: its name is in the subject, the first sentence and the footer, and the sender is that name", async () => {
    const { mail } = await submittedAndMailed(VALID_FORM);

    expect(mail.message.subject).toBe(wordsOf("signUp.mail.subject"));
    expect(mail.message.text).toContain(wordsOf("signUp.mail.intro"));
    expect(mail.message.text).toContain(wordsOf("accountMail.noReply"));
    expect(wordsOf("signUp.mail.subject")).toContain(PLATFORM_NAME);
    expect(mail.addressing.identity).toEqual({
      kind: "organization",
      displayName: PLATFORM_NAME,
    });
  });

  it("is written on the wire from the deployment's own mailbox under that name, with no Reply-To and one recipient", async () => {
    const { mail } = await submittedAndMailed(VALID_FORM);
    const [fake] = senders.made;
    if (fake === undefined) throw new Error("no sender was made");

    const options: GmailMessageOptions = buildGmailMessage(
      mail.message,
      CONFIGURATION,
      fake.addressing,
    );

    expect(options.from).toEqual({
      name: "Furniture Builder",
      address: MAILBOX,
    });
    expect(options.to).toBe("Owner@acme-mobila.example.test");
    expect(options.replyTo).toBeUndefined();
  });

  it("says nothing of the deployed shop's name, in any part, in the sender or in the key", async () => {
    const { mail } = await submittedAndMailed(VALID_FORM);
    const [fake] = senders.made;
    if (fake === undefined) throw new Error("no sender was made");
    const options = buildGmailMessage(
      mail.message,
      CONFIGURATION,
      fake.addressing,
    );

    expect(JSON.stringify({ mail, options })).not.toMatch(/lemnaria/i);
  });

  it("says nothing the visitor typed except the address it goes to", async () => {
    const { mail } = await submittedAndMailed({
      ...VALID_FORM,
      companyName: "Mobila Acme SRL",
    });

    expect(JSON.stringify(mail.message)).not.toMatch(/mobila|acme|freshname/i);
  });

  it("goes through the platform's mail ceiling: the send counts one hit in the platform's counter first", async () => {
    await route.POST(submitPost());
    const counter = vi.spyOn(currentPlatformCeilingStore(), "recordHits");

    await drainAfterTasks();

    expect(counter).toHaveBeenCalledTimes(1);
    const [buckets] = counter.mock.calls[0] ?? [];
    expect(JSON.stringify(buckets)).not.toContain("@");
    expect(MAIL_SENT_CEILING.figure).toBeGreaterThan(1);
  });

  it("is refused by that ceiling when the day's figure is spent, and the answer to the visitor is still the same 202", async () => {
    const counter = currentPlatformCeilingStore();
    const answered = await route.POST(submitPost());
    vi.spyOn(counter, "recordHits").mockImplementation(() =>
      Promise.resolve([MAIL_SENT_CEILING.figure + 1]),
    );

    await drainAfterTasks();

    expect(answered.status).toBe(202);
    expect(sentMails()).toEqual([]);
    expect(output.signUpLines()).toContainEqual({
      event: "verification-mail-not-sent",
      reason: "send-failed",
    });
  });
});

describe("what is written down", () => {
  it("carries no address, name, slug, host, token or message, whatever went wrong", async () => {
    senders.scriptedOutcomes.push({ ok: false, kind: "unreachable" });
    scheduling.isRefused = false;
    await route.POST(submitPost());
    await drainAfterTasks();
    scheduling.isRefused = true;
    await route.POST(
      submitPost(
        { ...VALID_FORM, subdomain: "secondname" },
        { network: "198.51.100.4" },
      ),
    );

    const everything = output.linesWritten().join("\n");
    for (const value of [
      "Owner",
      "acme-mobila",
      "Mobila",
      "freshname",
      "secondname",
      SIGNUP_HOST,
      "tenants.example",
      ...mintedTokens,
    ]) {
      expect(everything).not.toContain(value);
    }
    expect(output.signUpLines()).toEqual([
      { event: "verification-mail-not-sent", reason: "send-failed" },
      { event: "verification-mail-not-sent", reason: "not-queued" },
    ]);
  });

  it("answers 202 when the mail cannot be queued at all, with the row held and one line", async () => {
    scheduling.isRefused = true;

    const response = await route.POST(submitPost());

    expect(response.status).toBe(202);
    expect(heldRows()).toHaveLength(1);
    expect(output.signUpLines()).toEqual([
      { event: "verification-mail-not-sent", reason: "not-queued" },
    ]);
  });
});
