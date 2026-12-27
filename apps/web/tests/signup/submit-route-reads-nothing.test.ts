import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { countingDirectory } from "../lib/server/organization/directory-for-tests";
import { drainAfterTasks, forgetAfterTasks } from "../support/after-queue";
import { useOrganizationDirectory } from "../support/request-world";
import { currentSignUpWorld } from "../support/signup-store";
import { baselineDirectory } from "../support/signup-surface-baseline";
import {
  forgetMintedTokens,
  forgetSenders,
  scheduling,
  senders,
} from "../support/signup-submit-mocks";
import {
  captureConsole,
  stubSiteverify,
  stubSubmitEnvironment,
  submitPost,
  VALID_FORM,
} from "../support/signup-submit-world";
import { TENANT_HOST } from "../support/signup-surface-world";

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

const overlayCalls = vi.hoisted(() => ({ methods: [] as string[] }));

vi.mock("@/lib/server/translations/translation-stores", () => ({
  getTranslationStore: () =>
    new Proxy(
      {},
      {
        get: (_target, method) => () => {
          overlayCalls.methods.push(String(method));
          return Promise.reject(new Error("the overlay was read"));
        },
      },
    ),
}));

const route = await import("@/app/api/signup/submit/route");

/**
 * M23 W5-S4a, plan section 12 W5-2: with the surface on, the submit route makes zero calls to the organization directory
 * and zero calls to the translation overlay's store, counted on fakes, whatever it answers and whether or not its mail
 * is written and sent. Its own reads are the sign-up rows, the live names, the counter and the sender.
 */

let directory: ReturnType<typeof countingDirectory>;

beforeEach(() => {
  stubSubmitEnvironment();
  stubSiteverify();
  captureConsole();
  forgetSenders();
  forgetMintedTokens();
  forgetAfterTasks();
  scheduling.isRefused = false;
  overlayCalls.methods.length = 0;
  directory = countingDirectory(baselineDirectory());
  useOrganizationDirectory(directory);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the submit route, with the surface on", () => {
  it.each([
    ["a valid sign-up", () => submitPost(), 202],
    ["a name that is taken", () => submitPost(), 409],
    [
      "a form that breaks a rule",
      () => submitPost({ ...VALID_FORM, companyName: "" }),
      400,
    ],
    [
      "a request from another site",
      () =>
        submitPost(VALID_FORM, { headers: { "sec-fetch-site": "cross-site" } }),
      403,
    ],
  ])(
    "asks no directory and reads no overlay for %s, mail included",
    async (name, request, status) => {
      if (status === 409) currentSignUpWorld().liveNames.slugs.add("freshname");

      const answer = await (
        await import("@/app/api/signup/submit/route")
      ).POST(request());
      await drainAfterTasks();

      expect(answer.status).toBe(status);
      expect(directory.askedHosts).toEqual([]);
      expect(overlayCalls.methods).toEqual([]);
      if (status === 202) expect(senders.made).toHaveLength(1);
    },
  );

  it("asks no directory and reads no overlay when it cannot answer, or is not served on the host", async () => {
    const answered = await route.POST(
      submitPost(VALID_FORM, { network: "198.51.100.1" }),
    );
    currentSignUpWorld().liveNames.holdsSlugOrHost = () =>
      Promise.reject(new Error("down"));
    const unanswerable = await route.POST(
      submitPost(
        { ...VALID_FORM, subdomain: "othername" },
        { network: "198.51.100.2" },
      ),
    );
    const otherHost = await route.POST(
      submitPost(VALID_FORM, { host: TENANT_HOST }),
    );
    await drainAfterTasks();

    expect([answered.status, unanswerable.status, otherHost.status]).toEqual([
      202, 503, 404,
    ]);
    expect(directory.askedHosts).toEqual([]);
    expect(overlayCalls.methods).toEqual([]);
  });

  it("counts a read, so the counter in this test is not blind: the overlay store, asked, is recorded", async () => {
    const { getTranslationStore } = await import(
      "@/lib/server/translations/translation-stores"
    );
    const store = getTranslationStore(2 as never);

    await expect(store.readDraft()).rejects.toThrow("the overlay was read");

    expect(overlayCalls.methods).toEqual(["readDraft"]);
  });
});
