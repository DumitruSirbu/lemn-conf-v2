// @vitest-environment happy-dom
//
// M21 W5 S9, the carousel: a preset copy a consumer organization's server refuses for good leaves the pop-up saying why, in
// the catalogue's words, with Select `aria-disabled` and no retry. The real repository classifies a real `Response`, so the
// whole path from the wire to the sentence is the one the customer meets. A refusal that is not one of these keeps the
// retry it always had.
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("@/i18n/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/i18n/navigation")>()),
  useRouter: () => router,
}));

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import {
  byTestId,
  mintRequests,
  mountChooser,
  mountOn,
  plainOffer,
  settle,
  stubMintRefusal,
  type Mounted,
} from "../support/locked-preset-harness";
import { PREMIUM_TYPE_ID } from "../support/premium-candidates";

const OFFERS = [
  plainOffer("first", "Primul"),
  plainOffer("second", "Al doilea"),
];

const REFUSED = [
  [
    "429 DAILY_ALLOWANCE_REACHED",
    429,
    { code: "DAILY_ALLOWANCE_REACHED" },
    "selectAllowanceReached",
  ],
  [
    "429 MINT_LIMIT_REACHED",
    429,
    { code: "MINT_LIMIT_REACHED" },
    "selectLimitReached",
  ],
  [
    "401 SIGN_IN_REQUIRED",
    401,
    { code: "SIGN_IN_REQUIRED" },
    "selectSignInRequired",
  ],
  [
    "403 VERIFIED_CLIENT_ACCOUNT_REQUIRED",
    403,
    { code: "VERIFIED_CLIENT_ACCOUNT_REQUIRED" },
    "selectClientAccountRequired",
  ],
] as const;

/** A mint that succeeds and then a PUT that carries the preset's document, refused as premium: the Step 1 write. */
function stubMintThenRefusedPut(): ReturnType<typeof vi.fn> {
  const fetchStub = vi.fn((url: string, init?: RequestInit) => {
    if (url === "/api/designs") {
      return Promise.resolve(
        new Response(JSON.stringify({ id: "design-w5", revision: "1" }), {
          status: 201,
        }),
      );
    }
    if (init?.method === "PUT") {
      return Promise.resolve(
        new Response(JSON.stringify({ code: "PREMIUM_CABINET_LOCKED" }), {
          status: 422,
        }),
      );
    }
    return Promise.reject(new Error(`unexpected request to ${url}`));
  });
  vi.stubGlobal("fetch", fetchStub);
  return fetchStub;
}

function putsSent(fetchStub: ReturnType<typeof vi.fn>): number {
  return fetchStub.mock.calls.filter(
    ([, init]) => (init as RequestInit | undefined)?.method === "PUT",
  ).length;
}

const NOT_REFUSALS = [
  ["a 401 with no code", 401, { error: "Sign in" }],
  [
    "a 403 with no code, as the cross-site guard answers",
    403,
    { error: "Forbidden" },
  ],
  ["a 429 with another code", 429, { code: "SOMETHING_ELSE" }],
  [
    "a 401 with the client-account code",
    401,
    { code: "VERIFIED_CLIENT_ACCOUNT_REQUIRED" },
  ],
  ["a 403 with the sign-in code", 403, { code: "SIGN_IN_REQUIRED" }],
] as const;

let mounted: Mounted;

beforeEach(() => {
  mounted = mountOn();
  router.push.mockReset();
});

afterEach(() => {
  act(() => {
    mounted.root.unmount();
  });
  mounted.container.remove();
  vi.unstubAllGlobals();
});

function openOn(presetId: string): void {
  const preview = mounted.container.querySelector<HTMLButtonElement>(
    `[data-preset-id="${presetId}"] [data-testid="room-preset-preview"]`,
  );
  act(() => {
    preview?.click();
  });
}

function select(): HTMLElement {
  const found = byTestId(mounted.container, "preset-carousel-select");
  if (found === null) throw new Error("no Select");
  return found;
}

function statusText(): string {
  return (
    byTestId(mounted.container, "preset-carousel-status")?.textContent ?? ""
  );
}

async function pressSelect(): Promise<void> {
  act(() => {
    select().click();
  });
  await settle();
}

describe("a preset copy refused for good", () => {
  it.each(REFUSED)(
    "is worded and final for %s: Select is aria-disabled, no digit, and a second press sends nothing",
    async (_label, status, body, key) => {
      const fetchStub = stubMintRefusal(status, body);
      mountChooser(mounted, OFFERS, undefined);
      openOn("first");

      await pressSelect();

      expect(statusText()).toContain(roMessages.presetChooser[key]);
      expect(roMessages.presetChooser[key]).not.toMatch(/\d/);
      expect(ruMessages.presetChooser[key]).not.toMatch(/\d/);
      expect(select().getAttribute("aria-disabled")).toBe("true");
      expect(select().hasAttribute("disabled")).toBe(false);
      await pressSelect();
      expect(mintRequests(fetchStub)).toBe(1);
    },
  );

  it.each(REFUSED)(
    "stops a programmatic select too after %s, whatever button is or is not in the way",
    async (_label, status, body) => {
      const fetchStub = stubMintRefusal(status, body);
      const { copy } = mountChooser(mounted, OFFERS, undefined);
      openOn("first");
      await pressSelect();

      act(() => {
        copy().select({
          presetId: "second",
          design: plainOffer("second", "x").design,
        });
      });
      await settle();

      expect(mintRequests(fetchStub)).toBe(1);
      expect(copy().status).not.toBe("idle");
      expect(copy().status).not.toBe("failed");
    },
  );

  it("words a refusal the same with a lock list that locks nothing on this slide", async () => {
    stubMintRefusal(429, { code: "DAILY_ALLOWANCE_REACHED" });
    mountChooser(mounted, OFFERS, [PREMIUM_TYPE_ID]);
    openOn("first");
    await pressSelect();

    expect(statusText()).toContain(
      roMessages.presetChooser.selectAllowanceReached,
    );
  });
});

describe("a preset copy whose document the server refuses as premium", () => {
  it("is final by its class: the lock's sentence, Select aria-disabled, and one PUT however often it is pressed", async () => {
    const fetchStub = stubMintThenRefusedPut();
    const { copy } = mountChooser(mounted, OFFERS, undefined);
    openOn("first");

    await pressSelect();
    await pressSelect();
    act(() => {
      copy().select({
        presetId: "second",
        design: plainOffer("second", "x").design,
      });
    });
    await settle();

    expect(copy().status).toBe("premium-locked");
    expect(statusText()).toContain(roMessages.presetChooser.selectLocked);
    expect(statusText()).not.toContain(roMessages.presetChooser.selectFailed);
    expect(select().getAttribute("aria-disabled")).toBe("true");
    expect(putsSent(fetchStub)).toBe(1);
  });
});

describe("a preset copy refused in a way that is not one of them", () => {
  it.each(NOT_REFUSALS)(
    "keeps the failure and its retry for %s",
    async (_label, status, body) => {
      const fetchStub = stubMintRefusal(status, body);
      mountChooser(mounted, OFFERS, undefined);
      openOn("first");

      await pressSelect();

      expect(statusText()).toContain(roMessages.presetChooser.selectFailed);
      expect(select().getAttribute("aria-disabled")).toBe("false");
      await pressSelect();
      expect(mintRequests(fetchStub)).toBe(2);
    },
  );
});
