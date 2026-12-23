import type { OrganizationId } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getTranslationStore, readActiveCreatedRows, connection, job } =
  vi.hoisted(() => ({
    getTranslationStore: vi.fn(),
    readActiveCreatedRows: vi.fn(),
    connection: vi.fn(),
    job: {
      newest: undefined as undefined | (() => Promise<unknown>),
      texts: undefined as undefined | (() => Promise<unknown>),
    },
  }));

vi.mock("@/lib/server/translations/translation-stores", () => ({
  getTranslationStore,
}));
vi.mock("@/lib/server/translations/translation-created-rows", () => ({
  readActiveCreatedRows,
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection,
}));
vi.mock("@lemnaria/persistence", async (original) => ({
  ...(await original<typeof import("@lemnaria/persistence")>()),
  NeonTranslationStore: class {
    readNewestVersionId() {
      return (
        job.newest ??
        (() =>
          Promise.resolve({
            versionId: "translationVersion9000",
            sequenceNumber: 9000,
          }))
      )();
    }
    readTexts() {
      return (
        job.texts ?? (() => Promise.resolve({ kind: "found", texts: {} }))
      )();
    }
  },
}));

import { isSendableMailMessage } from "@/lib/server/mail/mail-sender";
import {
  buildAccountMail,
  type AccountMailRequest,
} from "@/lib/server/mail/account-mail-messages";
import { readPublicOrigin } from "@/lib/server/public-origin";
import {
  loadEffectiveMessages,
  loadEffectiveMessagesForRequest,
  loadJobMailMessages,
  loadMailMessages as loadMailMessagesOfName,
  type DeployedMessages,
} from "@/lib/server/translations/effective-messages";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";

import { unjudgedNameForTest } from "../../../support/mail-display-name";

/**
 * M23 W2b S2, adversarial. The mail loader and the job's wrapper put the organization's name in `brand`: for each
 * organization its own, in both languages; Lemnaria's the files' own object; an override of `brand` over the name; no
 * `connection()` however the overlay's store fails; and, for any name, the very catalogue the request's loader gives.
 */
const FILES = {
  ro: roMessages,
  ru: ruMessages as DeployedMessages,
};
const LOCALES = ["ro", "ru"] as const;
type Locale = (typeof LOCALES)[number];
const AN_EXECUTOR = { name: "the job's one executor" } as never;

let texts: unknown = {};
let versionNumber = 9_100;

function nextVersion(): number {
  versionNumber += 1;
  return versionNumber;
}

const NAMES = [
  "Acme",
  "Acme Kuhni",
  "O'Brien's",
  "A'{b}c",
  "{}",
  "<b>x</b>",
  "{n, plural, one {#} other {# x}}",
  "{address} {brand}",
  "#1 | 2",
  String.raw`C:\Kitchens`,
  "Line one\nLine two",
  "مطبخ الأحلام",
  "Кухня 🍳🪵",
  "Я".repeat(120),
  "a\ud800b",
  "  Acme  ",
  "Lemnaria™",
];

beforeEach(() => {
  vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", "");
  texts = {};
  job.newest = undefined;
  job.texts = () => Promise.resolve({ kind: "found", texts });
  const version = nextVersion();
  connection.mockResolvedValue(undefined);
  getTranslationStore.mockImplementation(() => ({
    readNewestVersionId: () =>
      Promise.resolve({
        versionId: `translationVersion${String(version)}`,
        sequenceNumber: version,
      }),
    readTexts: () => Promise.resolve({ kind: "found", texts }),
  }));
  readActiveCreatedRows.mockResolvedValue({ bookVersionId: "b", rows: [] });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  getTranslationStore.mockReset();
  readActiveCreatedRows.mockReset();
  connection.mockReset();
});

/** The loader asks for a judged name; this test is about what it does with any text, so it hands it one unjudged. */
function loadMailMessages(
  organization: OrganizationId,
  locale: Locale,
  displayName: string,
) {
  return loadMailMessagesOfName(
    organization,
    locale,
    unjudgedNameForTest(displayName),
  );
}

function jobOf(
  organization: OrganizationId,
  locale: Locale,
  displayName: string,
) {
  return loadJobMailMessages({
    overlayOrganization: organization,
    locale,
    displayName: unjudgedNameForTest(displayName),
    executor: AN_EXECUTOR,
  });
}

describe.each(LOCALES)("each organization's own name, in %s", (locale) => {
  const ACME = 61 as OrganizationId;
  const BETA = 62 as OrganizationId;
  const LEMNARIA = 2 as OrganizationId;

  it("is its own in `brand`, whichever organization asked before, and no other part of the catalogue differs from the files", async () => {
    for (const [organization, name] of [
      [ACME, "Acme"],
      [BETA, "Beta Kuhni"],
      [ACME, "Acme"],
      [BETA, "Beta Kuhni"],
    ] as const) {
      const mail = await loadMailMessages(organization, locale, name);
      const job = await jobOf(organization, locale, name);

      expect(mail.brand).toBe(name);
      expect(job.brand).toBe(name);
      expect({ ...mail, brand: FILES[locale].brand }).toEqual(FILES[locale]);
      expect({ ...job, brand: FILES[locale].brand }).toEqual(FILES[locale]);
    }
  });

  it("is, for Lemnaria, the files' own catalogue: the same words, and no copy made", async () => {
    const mail = await loadMailMessages(LEMNARIA, locale, FILES[locale].brand);
    const job = await jobOf(LEMNARIA, locale, FILES[locale].brand);

    expect(mail).toEqual(FILES[locale]);
    expect(job).toEqual(FILES[locale]);
    expect(mail).toBe(await loadEffectiveMessages(LEMNARIA, locale));
  });

  it.each(NAMES)(
    "the catalogue for %j is the request's own, for the mail loader and for the job's",
    async (name) => {
      const request = await loadEffectiveMessagesForRequest(ACME, locale, name);
      const mail = await loadMailMessages(ACME, locale, name);
      const job = await jobOf(ACME, locale, name);

      expect(mail).toEqual(request);
      expect(job).toEqual(request);
    },
  );

  it("never changes the catalogue the loaders share: after any number of names, `loadEffectiveMessages` still says the files' `brand`, and it is frozen or whole", async () => {
    for (const name of NAMES) {
      await loadMailMessages(ACME, locale, name);
      await jobOf(ACME, locale, name);
    }

    const shared = await loadEffectiveMessages(ACME, locale);

    expect(shared.brand).toBe(FILES[locale].brand);
    expect(shared).toEqual(FILES[locale]);
  });

  it("answers two organizations asked at once each its own name, over one overlay", async () => {
    const answers = await Promise.all(
      Array.from({ length: 12 }, (_, at) =>
        at % 2 === 0
          ? loadMailMessages(ACME, locale, `Acme ${String(at)}`)
          : jobOf(BETA, locale, `Beta ${String(at)}`),
      ),
    );

    answers.forEach((messages, at) => {
      expect(messages.brand).toBe(
        at % 2 === 0 ? `Acme ${String(at)}` : `Beta ${String(at)}`,
      );
    });
  });
});

describe.each(LOCALES)("an override of `brand`, in %s", (locale) => {
  const ACME = 63 as OrganizationId;

  it.each([["written over the files' text, and so applying", FILES.ro.brand]])(
    "wins over the name when it is %s, for both loaders",
    async (_what, base) => {
      texts = { [locale]: { brand: { text: "Published Name", base } } };

      const mail = await loadMailMessages(ACME, locale, "Acme");
      const job = await jobOf(ACME, locale, "Acme");

      expect(mail.brand).toBe("Published Name");
      expect(job.brand).toBe("Published Name");
    },
  );

  it("loses to the name when it is stale (written over another text), for both loaders", async () => {
    texts = { [locale]: { brand: { text: "Published Name", base: "Other" } } };

    expect((await loadMailMessages(ACME, locale, "Acme")).brand).toBe("Acme");
    expect((await jobOf(ACME, locale, "Acme")).brand).toBe("Acme");
  });

  it("is the files' text for an organization of the files' name, and the override is not doubled", async () => {
    texts = {
      [locale]: {
        brand: { text: "Published Name", base: FILES[locale].brand },
      },
    };

    const mail = await loadMailMessages(ACME, locale, FILES[locale].brand);

    expect(mail.brand).toBe("Published Name");
  });
});

describe.each(LOCALES)(
  "no `connection()`, however the overlay's store fails, in %s",
  (locale) => {
    const ACME = 64 as OrganizationId;

    it.each([
      ["rejects", () => Promise.reject(new Error("store down"))],
      [
        "never answers within the deadline",
        () => new Promise<never>(() => undefined),
      ],
      [
        "answers a document that is not one",
        () => Promise.resolve({ kind: "found", texts: "no" }),
      ],
    ] as const)(
      "a store that %s: the mail loader answers the files with the name, and never asks for the request",
      async (_what, behaviour) => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        vi.spyOn(console, "warn").mockImplementation(() => undefined);
        getTranslationStore.mockImplementation(() => ({
          readNewestVersionId: () =>
            Promise.resolve({
              versionId: "translationVersion777",
              sequenceNumber: 777,
            }),
          readTexts: behaviour,
        }));
        const pending = loadMailMessages(ACME, locale, "Acme");
        await vi.advanceTimersByTimeAsync(10_000);

        const messages = await pending;

        expect(messages.brand).toBe("Acme");
        expect({ ...messages, brand: FILES[locale].brand }).toEqual(
          FILES[locale],
        );
        expect(connection).not.toHaveBeenCalled();
        vi.useRealTimers();
      },
    );

    it("a job's store that fails for a reason that is not the refusal of its context: the files with the name, as for a request", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      job.texts = () => Promise.reject(new Error("store down"));
      const pending = jobOf(ACME, locale, "Acme");
      await vi.advanceTimersByTimeAsync(20_000);

      const messages = await pending;

      expect(messages.brand).toBe("Acme");
      expect(connection).not.toHaveBeenCalled();
      vi.useRealTimers();
    });

    it("a job's store that meets the refusal of the job's context: thrown to the job, never the files with a name", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      job.texts = () =>
        Promise.reject(
          Object.assign(new Error("not this organization's"), {
            name: "JobContextMismatchError",
            code: "CONTEXT_MISMATCH",
          }),
        );

      await expect(jobOf(ACME, locale, "Acme")).rejects.toMatchObject({
        name: "JobContextMismatchError",
      });
    });
  },
);

describe("what the subject carries when the identity rule does not look at the name", () => {
  const ACME = 65 as OrganizationId;
  const ORIGIN_OUTCOME = readPublicOrigin({
    LEMNARIA_PUBLIC_ORIGIN: "https://mail.example",
  });
  if (ORIGIN_OUTCOME.status !== "configured") throw new Error("origin refused");
  const request: AccountMailRequest = {
    kind: "password-changed",
    locale: "ro",
  };
  void ORIGIN_OUTCOME;

  it.each([
    ["a line feed", "Acme\nBcc: x@y.z"],
    ["a line separator", "Acme\u2028x"],
    ["a next line", "Acme\u0085x"],
  ])(
    "%s in the name reaches the subject, and the port's own guard then refuses the mail unsent",
    async (_what, name) => {
      const messages = await loadMailMessages(ACME, "ro", name);

      const mail = buildAccountMail(request, messages);

      expect(mail.subject).toContain(name);
      expect(
        isSendableMailMessage({ key: "account-mail/x/abc", ...mail }),
      ).toBe(false);
    },
  );

  it.each([
    ["a right-to-left override", "\u202Eevil"],
    ["a right-to-left mark", "x\u200Fy"],
    ["a zero-width joiner", "a\u200db"],
    ["a byte-order mark", "\ufeffx"],
  ])(
    "%s in the name reaches the subject whole, and the port's guard does not stop it: only the identity rule's refusal of an organization with an identity of its own does",
    async (_what, name) => {
      const messages = await loadMailMessages(ACME, "ro", name);

      const mail = buildAccountMail(request, messages);

      expect(mail.subject).toContain(name);
      expect(
        isSendableMailMessage({ key: "account-mail/x/abc", ...mail }),
      ).toBe(true);
    },
  );
});
