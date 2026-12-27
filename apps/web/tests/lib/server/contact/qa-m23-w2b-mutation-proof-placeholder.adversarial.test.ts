import { describe, expect, it, vi } from "vitest";

import { proveTheNoticeIsBuildable } from "@/lib/server/contact/deliver-notice";
import type { MailMessage } from "@/lib/server/mail/mail-sender";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";

import { contentFor, type Catalogue } from "../../../support/catalogues";
import { designSubmission } from "../mail/lead-notice-fixtures";

const { composed } = vi.hoisted(() => ({ composed: [] as MailMessage[] }));

vi.mock("@/lib/server/mail/lead-notification", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/lib/server/mail/lead-notification")
    >();
  return {
    ...actual,
    composeLeadNotice: (
      input: Parameters<typeof actual.composeLeadNotice>[0],
    ) => {
      const message = actual.composeLeadNotice(input);
      composed.push(message);
      return message;
    },
  };
});

/**
 * M23 W2b mutation sweep: the proof that a notice can be built is made with the placeholder link in the notice's own
 * language, so the message proved is the one that carries a link, and not the one that says no link could be made
 * (which is what a placeholder in another language gets, since the allow check refuses it).
 */
describe("the proof that a notice is buildable", () => {
  it.each([
    ["ro", contentFor("ro", roMessages)],
    ["ru", contentFor("ru", ruMessages as Catalogue)],
  ] as const)(
    "composes, among its messages, one that links the placeholder under /%s/s/ and none under the other language",
    (locale, content) => {
      composed.length = 0;
      const other = locale === "ro" ? "ru" : "ro";

      proveTheNoticeIsBuildable(designSubmission(), { content, locale });

      expect(composed.length).toBeGreaterThanOrEqual(2);
      expect(
        composed.filter(({ html }) =>
          html?.includes(`/${locale}/s/000000000000`),
        ),
      ).not.toHaveLength(0);
      for (const { html, text } of composed) {
        expect(html ?? "").not.toContain(`/${other}/s/`);
        expect(text).not.toContain(`/${other}/s/`);
      }
    },
  );
});
