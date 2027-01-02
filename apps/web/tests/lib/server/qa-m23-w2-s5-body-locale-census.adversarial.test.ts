import { describe, expect, it } from "vitest";

import { accountMailLocaleOf } from "@/lib/server/mail/account-mail-messages";

import { readSource, sourceFilesMatching } from "./server-source-support";

/**
 * Every place on the server that takes a language from a request, so that a new one is read
 * before it is trusted (three do: registration, contact and the checkout). The classification is the answer to "which store or
 * mail a language the organization dropped": the two checks refuse it, the staff's translation routes accept any
 * platform language for a draft, and an account keeps the language it registered with for every mail it is sent.
 */
const JUDGES_A_REQUEST_LOCALE =
  /\bvalidateRegistration\(|\bvalidateContactSubmission\(|\bparseContactRequest\(|\bisDeclaredLocale\(|\bisLocaleRefused\(/;

const SERVER_PREFIXES = ["lib/server/", "app/api/"];

const CLASSIFIED: Readonly<Record<string, string>> = {
  "lib/server/account/register-account.ts":
    "body: the registration's language, judged against the platform's, then against the organization's offer",
  "lib/server/contact/parse-contact-request.ts":
    "body: the contact request's parse, handed its list of languages",
  "lib/server/contact/contact-production-ports.ts":
    "body: the first parse (platform) and the list the judgement is given",
  "lib/server/contact/submit-contact.ts":
    "body: the judgement, with the list the ports carry",
  "lib/server/organization/organization-presentation-of-request.ts":
    "the judgement itself: a locale the organization does not offer, and only when its settings were read",
  "lib/server/payments/start-pack-checkout.ts":
    "body: the language of the return page, judged against the platform's, then against the organization's offer",
  "lib/server/visitor-resume.ts":
    "path: the locale of the address a visitor resumes on, which is a 404 where the organization does not offer it",
  "lib/server/translations/translation-requests.ts":
    "staff: a draft's language and the page's, judged against every platform language, never the organization's offer",
};

function serverFilesJudgingALocale(): string[] {
  return sourceFilesMatching(JUDGES_A_REQUEST_LOCALE)
    .filter((path) => SERVER_PREFIXES.some((prefix) => path.startsWith(prefix)))
    .sort();
}

describe("the places on the server that judge a language a request names", () => {
  it("are the eight classified, and a ninth is read before it is trusted", () => {
    expect(serverFilesJudgingALocale()).toEqual(Object.keys(CLASSIFIED).sort());
  });

  it("is not an empty scan", () => {
    expect(sourceFilesMatching(/./).length).toBeGreaterThan(300);
  });
});

describe("the registration's two judgements", () => {
  const source = readSource("lib/server/account/register-account.ts");
  const calls = [
    ...source.matchAll(/validateRegistration\(\s*body,\s*([^)]+?)\s*\)/g),
  ].map((match) => match[1]);

  it("are the platform's list and the organization's offer, and no third", () => {
    expect([...calls].sort()).toEqual([
      "presentation.offeredLocales",
      "routing.locales",
    ]);
  });

  it("read the settings only after the limiter and before the account is touched", () => {
    const body = source.slice(
      source.indexOf("export async function registerAccount"),
      source.indexOf("async function refusalOfLocaleNotOffered"),
    );
    const order = [
      "parseJsonObject(",
      "refusalOfChallenge(",
      "judgeRegistrationInput(",
      "prepareAccountMail(",
      "judgeAccountSubject(",
      "refusalOfLocaleNotOffered(",
      "registerAddress(",
    ].map((marker) => body.indexOf(marker));

    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(source.match(/presentationOfOrganization\(/g)).toHaveLength(1);
  });
});

describe("the contact request's one parse in the admission", () => {
  const source = readSource("lib/server/contact/contact-production-ports.ts");

  it("is made once, against the platform's list; the judgement that follows is the orchestration's own", () => {
    const lists = [
      ...source.matchAll(/parseContactRequest\(\s*[a-z]+,\s*([^)]+?)\s*\)/g),
    ].map((match) => match[1]);

    expect(lists).toEqual(["routing.locales"]);
  });

  it("reads the settings only after the every-request bucket, only for a body that parse accepts, and before any price", () => {
    const admit = source.slice(
      source.indexOf("export async function admitContactRequest"),
    );
    const order = [
      "judge.everyRequest()",
      "parseContactRequest(text, routing.locales)",
      "servedLocalesOf(id, shape)",
      "identityOfAdmittedRequest(id, shape)",
      "withMailAndNotice(id, ports, mail)",
      "readTheRequestsBook()",
    ].map((marker) => admit.indexOf(marker));

    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(source.match(/presentationOfOrganization\(/g)).toHaveLength(1);
    const servedLocalesOf = source.slice(
      source.indexOf("async function servedLocalesOf"),
    );
    expect(servedLocalesOf.indexOf('shape.kind === "refused"')).toBeLessThan(
      servedLocalesOf.indexOf("presentationOfOrganization("),
    );
  });

  it("leaves an account mail's language to the platform's list, so a stored account keeps the language it registered with", () => {
    expect(readSource("lib/server/mail/account-mail-messages.ts")).toMatch(
      /hasLocale\(routing\.locales, locale\)/,
    );
  });
});

describe("the mail an account is sent after its organization dropped the account's language", () => {
  it("is written in the account's own language, since the choice of a mail's language takes the language and no organization", () => {
    expect(accountMailLocaleOf.length).toBe(1);
    expect(accountMailLocaleOf("ro")).toBe("ro");
    expect(accountMailLocaleOf("ru")).toBe("ru");
    expect(accountMailLocaleOf("xx")).toBe("ro");
  });
});
