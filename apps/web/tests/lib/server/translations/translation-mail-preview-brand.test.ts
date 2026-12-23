import { describe, expect, it } from "vitest";

import type { PublicOrigin } from "@/lib/server/public-origin";
import {
  previewAccountMail,
  type MailPreviewRequest,
} from "@/lib/server/translations/translation-mail-preview";
import roMessages from "@/messages/ro.json";

import { usableNameForTest } from "../../../support/mail-display-name";
import { readSource } from "../server-source-support";

// M23 W2b S8, D13: the preview is the real mail builder over the catalogue with the organization's name for `brand`; the
// store is the preview's own and holds nothing.
const EMPTY_STORE = {
  readNewestVersionId: () =>
    Promise.resolve({ versionId: "translationVersion1", sequenceNumber: 1 }),
  readTexts: () => Promise.resolve({ kind: "found", texts: {} }),
  readReviews: () => Promise.resolve({ kind: "found", reviews: {} }),
  readDraft: () =>
    Promise.resolve({
      draftRevision: "R",
      changes: {},
      baseSequenceNumber: 1,
    }),
} as never;
const ORIGIN = "https://shop.acme.example" as PublicOrigin;

function requestOf(displayName: string): MailPreviewRequest {
  return {
    mail: "confirmEmail",
    locale: "ro",
    fields: {},
    origin: ORIGIN,
    displayName: usableNameForTest(displayName),
  };
}

describe("previewAccountMail", () => {
  it("names the organization where the files say `{brand}`, and keeps nothing of Lemnaria", async () => {
    const result = await previewAccountMail(
      EMPTY_STORE,
      requestOf("Acme Kuhni"),
    );

    expect(result.kind).toBe("previewed");
    if (result.kind !== "previewed") return;
    expect(result.content.subject).toBe(
      roMessages.accountMail.confirmEmail.subject.replace(
        "{brand}",
        "Acme Kuhni",
      ),
    );
    expect(result.content.html).not.toContain("Lemnaria");
    expect(result.content.text).not.toContain("Lemnaria");
  });

  it("is the files' own preview for the files' own name", async () => {
    const result = await previewAccountMail(EMPTY_STORE, requestOf("Lemnaria"));

    expect(result).toMatchObject({
      kind: "previewed",
      content: {
        subject: roMessages.accountMail.confirmEmail.subject.replace(
          "{brand}",
          roMessages.brand,
        ),
      },
    });
  });
});

describe("the preview's sources", () => {
  it("read no deployment origin: the handler takes the organization's identity and the example origin, and no environment", () => {
    const handlers = readSource(
      "lib/server/translations/translation-handlers.ts",
    );

    expect(handlers).not.toMatch(
      /readPublicOrigin\(\s*(?:environment|process\.env)/,
    );
    expect(handlers).not.toContain("previewOriginOf");
    expect(handlers).toContain("readMailIdentity(");
  });
});
