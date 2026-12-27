import { SAMPLE_PRICE_BOOK } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readPublicOrigin } from "@/lib/server/public-origin";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { SAMPLE_PRICE_ROOT } from "../../../support/sample-price-root";
import { LEMNARIA_READINESS_WORDING } from "../../../support/mail-ready-organizations";
import { bodyOf } from "../contact/submit-contact-harness";

// Each server reader that used to import a catalogue now reads the effective one (M14 W3, A3-6): it shows an applying
// entry of one of its keys, and when the translation store cannot answer it shows the file text and still does its work.
// A test names its own environment (the unit suite is file-only otherwise), and every test loads the readers afresh, so no
// memo or back-off of one test reaches the next.

const afterTasks = vi.hoisted(() => [] as (() => unknown)[]);
const translationStore = vi.hoisted(() => ({
  readNewestVersionId: vi.fn(),
  readTexts: vi.fn(),
  readReviews: vi.fn(),
}));

vi.mock("@/lib/server/translations/translation-stores", () => ({
  getTranslationStore: () => translationStore,
}));
// `after()` collected in an array of this file's own, so `vi.resetModules()` cannot give the mock and the test two queues.
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (task: () => unknown) => {
    afterTasks.push(task);
  },
}));
vi.mock("@/lib/server/contact/contact-submission-store-instance", () => ({
  getContactSubmissionStore: () => ({}),
}));
vi.mock("@/lib/server/load-owned-design", () => ({ loadOwnedDesign: vi.fn() }));
vi.mock("@/lib/server/active-price-book", () => ({
  readActivePriceBook: () => Promise.resolve(SAMPLE_PRICE_ROOT),
}));

const MARK = " (published)";
let versionNumber = 200;

type Locale = "ro" | "ru";
type Catalogue = Readonly<Record<string, unknown>>;

/** Publishes `text` over `key` (written over the file's own text), for the language it names. */
function publish(
  locale: Locale,
  key: string,
  base: string,
  text: string,
): void {
  versionNumber += 1;
  translationStore.readNewestVersionId.mockResolvedValue({
    versionId: `translationVersion${String(versionNumber)}`,
    sequenceNumber: versionNumber,
  });
  translationStore.readTexts.mockResolvedValue({
    kind: "found",
    texts: { [locale]: { [key]: { text, base } } } as Catalogue,
  });
}

function storeCannotAnswer(): void {
  translationStore.readNewestVersionId.mockRejectedValue(
    new Error("connect ECONNREFUSED the.database.host:5432"),
  );
}

beforeEach(() => {
  vi.resetModules();
  afterTasks.length = 0;
  vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", undefined);
  translationStore.readNewestVersionId.mockReset();
  translationStore.readTexts.mockReset();
  translationStore.readReviews.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** The file's sentence as the shop's mail reads it: `{brand}` is the files' own name for the shop. */
function shopsNameIn(sentence: string, locale: Locale): string {
  const brand = locale === "ro" ? roMessages.brand : ruMessages.brand;
  return sentence.replaceAll("{brand}", brand);
}

describe("the account mail", () => {
  const ORIGIN_OUTCOME = readPublicOrigin({
    LEMNARIA_PUBLIC_ORIGIN: "https://lemnaria.example",
  });
  if (ORIGIN_OUTCOME.status !== "configured") throw new Error("origin refused");
  const ORIGIN = ORIGIN_OUTCOME.origin;

  async function sentSubjectOf(locale: Locale): Promise<string | undefined> {
    const { queueAccountMail } = await import(
      "@/lib/server/account/queue-account-mail"
    );
    const send = vi.fn(() => Promise.resolve({ ok: true as const }));
    queueAccountMail(
      {
        sender: { audience: "customer", send } as never,
        origin: ORIGIN,
        organization: LEMNARIA_ORGANIZATION_ID,
        ...LEMNARIA_READINESS_WORDING,
      },
      { kind: "password-changed", recipient: "ana@example.test", locale },
    );
    for (const task of afterTasks.splice(0)) await task();
    const [message] = (send.mock.calls[0] ?? []) as unknown as [
      { subject: string } | undefined,
    ];
    return message?.subject;
  }

  it.each([
    ["ro", roMessages.accountMail.passwordChanged.subject],
    ["ru", ruMessages.accountMail.passwordChanged.subject],
  ] as const)(
    "is written in the published words of the account's language (%s)",
    async (locale, fileSubject) => {
      publish(
        locale,
        "accountMail.passwordChanged.subject",
        fileSubject,
        fileSubject + MARK,
      );

      expect(await sentSubjectOf(locale)).toBe(
        shopsNameIn(fileSubject, locale) + MARK,
      );
    },
  );

  it("is still built and sent, in the file text, when the store cannot answer", async () => {
    storeCannotAnswer();

    expect(await sentSubjectOf("ru")).toBe(
      shopsNameIn(ruMessages.accountMail.passwordChanged.subject, "ru"),
    );
  });

  it("performs no I/O when it is built: it reads no store and takes its words as an argument", async () => {
    const { buildAccountMail } = await import(
      "@/lib/server/mail/account-mail-messages"
    );

    const mail = buildAccountMail(
      { kind: "password-changed", locale: "ro" },
      roMessages,
    );

    expect(mail.subject).toBe(
      shopsNameIn(roMessages.accountMail.passwordChanged.subject, "ro"),
    );
    expect(translationStore.readNewestVersionId).not.toHaveBeenCalled();
  });
});

describe("the shop's lead notice", () => {
  async function bandLabelOfTheNotice(): Promise<string> {
    const { makeContactProductionPorts } = await import(
      "@/lib/server/contact/contact-production-ports"
    );
    const { noticeContent } = await makeContactProductionPorts(new Headers());
    return noticeContent.bandLabel("base");
  }

  it("is written in the published Romanian", async () => {
    publish(
      "ro",
      "band.base",
      roMessages.band.base,
      roMessages.band.base + MARK,
    );

    expect(await bandLabelOfTheNotice()).toBe(roMessages.band.base + MARK);
  });

  it("is still written, in the file text, when the store cannot answer", async () => {
    storeCannotAnswer();

    expect(await bandLabelOfTheNotice()).toBe(roMessages.band.base);
  });

  it("is not written before the every-request judgement has admitted the request (ADR 0157 decision 1)", async () => {
    vi.doMock("@/lib/server/contact/judge-contact-request", () => ({
      makeContactJudge: () => ({
        everyRequest: () => Promise.resolve({ status: 429 }),
      }),
    }));
    const { admitContactRequest } = await import(
      "@/lib/server/contact/contact-production-ports"
    );

    const refused = await admitContactRequest(new Headers(), "{}");

    expect(refused.kind).toBe("limited");
    expect(translationStore.readNewestVersionId).not.toHaveBeenCalled();
    vi.doUnmock("@/lib/server/contact/judge-contact-request");
  });

  it("reads the newest version once for a request that names a design and so gets a book as well (A3-3)", async () => {
    publish(
      "ro",
      "band.base",
      roMessages.band.base,
      roMessages.band.base + MARK,
    );
    vi.doMock("@/lib/server/contact/judge-contact-request", () => ({
      makeContactJudge: () => ({
        everyRequest: () => Promise.resolve(undefined),
      }),
    }));
    const { admitContactRequest } = await import(
      "@/lib/server/contact/contact-production-ports"
    );

    const admitted = await admitContactRequest(new Headers(), bodyOf());

    expect(admitted.kind).toBe("ports");
    if (admitted.kind !== "ports") return;
    expect(admitted.ports.book).toBeDefined();
    expect(admitted.ports.noticeContent.bandLabel("base")).toBe(
      roMessages.band.base + MARK,
    );
    expect(translationStore.readNewestVersionId).toHaveBeenCalledTimes(1);
    expect(translationStore.readTexts).toHaveBeenCalledTimes(1);
    vi.doUnmock("@/lib/server/contact/judge-contact-request");
  });

  it("is given its words once the request is admitted", async () => {
    publish(
      "ro",
      "band.base",
      roMessages.band.base,
      roMessages.band.base + MARK,
    );
    vi.doMock("@/lib/server/contact/judge-contact-request", () => ({
      makeContactJudge: () => ({
        everyRequest: () => Promise.resolve(undefined),
      }),
    }));
    const { admitContactRequest } = await import(
      "@/lib/server/contact/contact-production-ports"
    );

    const admitted = await admitContactRequest(new Headers(), "{}");

    expect(admitted.kind).toBe("ports");
    if (admitted.kind !== "ports") return;
    expect(admitted.ports.noticeContent.bandLabel("base")).toBe(
      roMessages.band.base + MARK,
    );
    vi.doUnmock("@/lib/server/contact/judge-contact-request");
  });
});

describe("the staff change digest", () => {
  async function unnamedKitchenOfTheDigest(): Promise<string> {
    const { staffChangeDigestCopy } = await import(
      "@/lib/server/mail/staff-change-digest"
    );
    const { loadEffectiveMessages } = await import(
      "@/lib/server/translations/effective-messages"
    );
    return (
      await staffChangeDigestCopy(
        LEMNARIA_ORGANIZATION_ID,
        "ro",
        loadEffectiveMessages,
      )
    ).unnamedKitchen;
  }

  it("is written in the published Romanian", async () => {
    const file = roMessages.staffKitchens.unnamedKitchen;
    publish("ro", "staffKitchens.unnamedKitchen", file, file + MARK);

    expect(await unnamedKitchenOfTheDigest()).toBe(file + MARK);
  });

  it("is still composed, in the file text, when the store cannot answer", async () => {
    storeCannotAnswer();

    expect(await unnamedKitchenOfTheDigest()).toBe(
      roMessages.staffKitchens.unnamedKitchen,
    );
  });
});

describe("the price dashboard's name sources", () => {
  const WITH_WIDTH = roMessages.priceDashboard.cabinets.nameWithWidth;

  async function namesOfTheSampleBook(): Promise<string[]> {
    const { romanianCabinetNamesOf } = await import(
      "@/price-dashboard/romanian-cabinet-names"
    );
    return Object.values(
      await romanianCabinetNamesOf(LEMNARIA_ORGANIZATION_ID, SAMPLE_PRICE_BOOK),
    );
  }

  it("names the cabinets in the published Romanian, building the translator for each call", async () => {
    vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", "1");
    const before = await namesOfTheSampleBook();
    expect(before.some((name) => name.endsWith(MARK))).toBe(false);

    vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", undefined);
    publish(
      "ro",
      "priceDashboard.cabinets.nameWithWidth",
      WITH_WIDTH,
      WITH_WIDTH + MARK,
    );
    vi.resetModules();
    const after = await namesOfTheSampleBook();

    expect(after.some((name) => name.endsWith(MARK))).toBe(true);
    expect(after).toHaveLength(before.length);
  });

  it("changes what the next call reads once a version is published, with no restart", async () => {
    const { romanianCabinetNamesOf } = await import(
      "@/price-dashboard/romanian-cabinet-names"
    );
    translationStore.readNewestVersionId.mockResolvedValue({
      versionId: "translationVersion900",
      sequenceNumber: 900,
    });
    translationStore.readTexts.mockResolvedValue({ kind: "found", texts: {} });
    const first = Object.values(
      await romanianCabinetNamesOf(LEMNARIA_ORGANIZATION_ID, SAMPLE_PRICE_BOOK),
    );

    translationStore.readNewestVersionId.mockResolvedValue({
      versionId: "translationVersion901",
      sequenceNumber: 901,
    });
    translationStore.readTexts.mockResolvedValue({
      kind: "found",
      texts: {
        ro: {
          "priceDashboard.cabinets.nameWithWidth": {
            text: WITH_WIDTH + MARK,
            base: WITH_WIDTH,
          },
        },
      },
    });
    const second = Object.values(
      await romanianCabinetNamesOf(LEMNARIA_ORGANIZATION_ID, SAMPLE_PRICE_BOOK),
    );

    expect(first.some((name) => name.endsWith(MARK))).toBe(false);
    expect(second.some((name) => name.endsWith(MARK))).toBe(true);
  });

  it("names them in the file text when the store cannot answer", async () => {
    const files = await namesOfTheSampleBook();
    vi.resetModules();
    storeCannotAnswer();

    expect(await namesOfTheSampleBook()).toEqual(files);
  });
});
