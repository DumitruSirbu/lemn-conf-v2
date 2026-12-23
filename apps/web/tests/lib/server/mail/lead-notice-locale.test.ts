import { describe, expect, it } from "vitest";

import { composeLeadNotice } from "@/lib/server/mail/lead-notification";
import ruMessages from "@/messages/ru.json";
import roMessages from "@/messages/ro.json";

import { contentFor, type Catalogue } from "../../../support/catalogues";
import { parseNotice } from "./notice-html-dom-support";
import {
  designSubmission,
  FIXTURE_ORIGIN,
  FIXTURE_PUBLIC_ORIGIN,
  FIXTURE_REFERENCE,
  FIXTURE_TOKEN,
} from "./lead-notice-fixtures";
import { readSource, sourceFilesMatching } from "../server-source-support";

/**
 * M23 W2b S6, D8: the notice has one language, the input's. Its words, its `lang`, the path of its kitchen link and the
 * language its allow check accepts are that one value, so a link in another language is refused as a link on another
 * origin is.
 */
const RO = contentFor("ro", roMessages);
const RU = contentFor("ru", ruMessages as Catalogue);
const KITCHEN_PATH = `/s/${FIXTURE_TOKEN}`;

function noticeIn(locale: "ro" | "ru", linkLocale: "ro" | "ru") {
  return composeLeadNotice({
    reference: FIXTURE_REFERENCE,
    submission: designSubmission(),
    content: locale === "ro" ? RO : RU,
    locale,
    kitchenLink: {
      kind: "link",
      url: `${FIXTURE_ORIGIN}/${linkLocale}${KITCHEN_PATH}`,
    },
    publicOrigin: FIXTURE_PUBLIC_ORIGIN,
  });
}

function hrefsOf(html: string): string[] {
  const { document } = parseNotice(html);
  return [...document.querySelectorAll("a")].map(
    (anchor) => anchor.getAttribute("href") ?? "",
  );
}

describe("a notice in Russian", () => {
  it("is written with `lang` ru, and links and prints the kitchen under /ru/s/", () => {
    const message = noticeIn("ru", "ru");

    const { document } = parseNotice(message.html ?? "");
    expect(document.documentElement.getAttribute("lang")).toBe("ru");
    const link = `${FIXTURE_ORIGIN}/ru${KITCHEN_PATH}`;
    expect(hrefsOf(message.html ?? "")).toContain(link);
    expect(message.text.split("\n")[0]).toContain(link);
  });

  it("is in Russian: the heading is the Russian files' and not the Romanian", () => {
    const message = noticeIn("ru", "ru");

    expect(message.html).toContain(ruMessages.leadNotice.heading);
    expect(message.html).not.toContain(roMessages.leadNotice.heading);
  });
});

describe("a link in another language than the notice's", () => {
  it.each([
    ["ro", "ru"],
    ["ru", "ro"],
  ] as const)(
    "of a %s notice, written under /%s/, is refused as one on another origin is: no href, no printed link, the unavailable sentence",
    (locale, linkLocale) => {
      const message = noticeIn(locale, linkLocale);

      const other = `${FIXTURE_ORIGIN}/${linkLocale}${KITCHEN_PATH}`;
      expect(hrefsOf(message.html ?? "")).not.toContain(other);
      expect(message.text).not.toContain(other);
      expect(message.html).toContain(
        (locale === "ro" ? roMessages : ruMessages).leadNotice.kitchen
          .unavailable,
      );
    },
  );
});

describe("a notice in Romanian", () => {
  it("links and prints the kitchen under /ro/s/, with `lang` ro, as it always did", () => {
    const message = noticeIn("ro", "ro");

    const { document } = parseNotice(message.html ?? "");
    expect(document.documentElement.getAttribute("lang")).toBe("ro");
    expect(hrefsOf(message.html ?? "")).toContain(
      `${FIXTURE_ORIGIN}/ro${KITCHEN_PATH}`,
    );
  });
});

describe("the source", () => {
  it("names no constant for the notice's language anywhere in src", () => {
    expect(sourceFilesMatching(/\bNOTICE_LOCALE\b/)).toEqual([]);
  });

  it("makes the notice's link in the module that mints it from the one locale it is handed", () => {
    expect(readSource("lib/server/contact/sent-kitchen-link.ts")).toMatch(
      /ports\.locale/,
    );
  });
});
