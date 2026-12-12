import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { READS_PER_BLOCK_FIGURE } from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";
import { getRateLimitStore } from "@/lib/server/rate-limit/rate-limit-store-instance";
import { refusalOfPageRead } from "@/lib/server/rate-limit/page-limit-response";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";

import { readSource } from "../server-source-support";
import { LEMNARIA_ORGANIZATION } from "../../../support/test-organizations";

// The proxy's 429 page stays the files' text (M14 W3, A3-7; the owner's ruling O-6): a published translation never reaches
// it, and the page takes no read of the translation store.

const translationStore = vi.hoisted(() => ({
  readNewestVersionId: vi.fn(),
  readTexts: vi.fn(),
  readReviews: vi.fn(),
}));

vi.mock("@/lib/server/translations/translation-stores", () => ({
  getTranslationStore: () => translationStore,
}));

const FAKE_SECRET =
  "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
const FROM_192_0_2 = new Headers({ "x-forwarded-for": "192.0.2.78" });
const PUBLISHED = " (published)";

/** A version that publishes the 429 page's own two leaves in both languages, over the files they were written against. */
function publishTheRefusalWords(): void {
  const entryOf = (file: string) => ({ text: file + PUBLISHED, base: file });
  translationStore.readNewestVersionId.mockResolvedValue({
    versionId: "translationVersion777",
    sequenceNumber: 777,
  });
  translationStore.readTexts.mockResolvedValue({
    kind: "found",
    texts: {
      ro: {
        "designLoadError.tooManyRequests": entryOf(
          roMessages.designLoadError.tooManyRequests,
        ),
        "designLoadError.tryAgain": entryOf(
          roMessages.designLoadError.tryAgain,
        ),
      },
      ru: {
        "designLoadError.tooManyRequests": entryOf(
          ruMessages.designLoadError.tooManyRequests,
        ),
        "designLoadError.tryAgain": entryOf(
          ruMessages.designLoadError.tryAgain,
        ),
      },
    },
  });
}

beforeEach(() => {
  vi.stubEnv("DIGEST_SECRET", FAKE_SECRET);
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(
    getRateLimitStore(LEMNARIA_ORGANIZATION),
    "recordHits",
  ).mockResolvedValue([READS_PER_BLOCK_FIGURE + 1]);
  translationStore.readNewestVersionId.mockReset();
  translationStore.readTexts.mockReset();
  translationStore.readReviews.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the 429 page with a published translation present (A3-7)", () => {
  it.each([
    ["/ro/d/x", roMessages.designLoadError],
    ["/ru/d/x", ruMessages.designLoadError],
  ])(
    "says the files' words at %s, and asks the translation store for nothing",
    async (path, files) => {
      publishTheRefusalWords();

      const text = await (
        await refusalOfPageRead(LEMNARIA_ORGANIZATION, FROM_192_0_2, path)
      )?.text();

      expect(text).toContain(`<p>${files.tooManyRequests}</p>`);
      expect(text).toContain(`<p><a href="">${files.tryAgain}</a></p>`);
      expect(text).not.toContain(PUBLISHED);
      expect(translationStore.readNewestVersionId).not.toHaveBeenCalled();
      expect(translationStore.readTexts).not.toHaveBeenCalled();
    },
  );

  it("never imports the loader or the store, so it cannot start to read one", () => {
    const source = readSource("lib/server/rate-limit/page-limit-response.ts");

    expect(source).not.toMatch(
      /translations\/(effective-messages|translation-stores)/,
    );
    expect(source).not.toMatch(/loadEffectiveMessages/);
  });
});
