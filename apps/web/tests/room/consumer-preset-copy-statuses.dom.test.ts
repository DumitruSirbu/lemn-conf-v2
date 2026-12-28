// @vitest-environment happy-dom
//
// The carousel: a preset copy a consumer organization's server refuses for good leaves the pop-up saying why, in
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

/** A mint that answers `design-w5-1`, `design-w5-2`, ..., and a PUT that carries the preset's document: refused as
 *  premium for the designs named, accepted for the others. The Step 1 write. */
function stubMintThenPutRefusedFor(
  refusedDesignIds: readonly string[],
): ReturnType<typeof vi.fn> {
  let minted = 0;
  const fetchStub = vi.fn((url: string, init?: RequestInit) => {
    if (url === "/api/designs") {
      minted += 1;
      return Promise.resolve(
        new Response(
          JSON.stringify({ id: `design-w5-${String(minted)}`, revision: "1" }),
          { status: 201 },
        ),
      );
    }
    if (init?.method === "PUT") {
      const id = url.slice(url.lastIndexOf("/") + 1);
      return Promise.resolve(
        refusedDesignIds.includes(id)
          ? new Response(JSON.stringify({ code: "PREMIUM_CABINET_LOCKED" }), {
              status: 422,
            })
          : new Response(JSON.stringify({ id, revision: "2" }), {
              status: 200,
            }),
      );
    }
    return Promise.reject(new Error(`unexpected request to ${url}`));
  });
  vi.stubGlobal("fetch", fetchStub);
  return fetchStub;
}

function closeThePopUp(): void {
  const close = byTestId(mounted.container, "preset-carousel-close");
  act(() => {
    close?.click();
  });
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
  it("is final for the refused preset by its class: the lock's sentence, Select aria-disabled, and one PUT however often it is pressed", async () => {
    const fetchStub = stubMintThenPutRefusedFor(["design-w5-1"]);
    const { copy } = mountChooser(mounted, OFFERS, undefined);
    openOn("first");

    await pressSelect();
    await pressSelect();
    act(() => {
      copy().select({
        presetId: "first",
        design: plainOffer("first", "x").design,
      });
    });
    await settle();

    expect(copy().status).toBe("premium-locked");
    expect(copy().refusedPresetIds).toEqual(["first"]);
    expect(statusText()).toContain(roMessages.presetChooser.selectLocked);
    expect(statusText()).not.toContain(roMessages.presetChooser.selectFailed);
    expect(select().getAttribute("aria-disabled")).toBe("true");
    expect(putsSent(fetchStub)).toBe(1);
    expect(mintRequests(fetchStub)).toBe(1);
  });

  it("marks the refused preset's card as holding a premium cabinet, and no other card", async () => {
    stubMintThenPutRefusedFor(["design-w5-1"]);
    mountChooser(mounted, OFFERS, undefined);
    openOn("first");

    await pressSelect();

    const cardLine = (presetId: string) =>
      mounted.container.querySelector(
        `[data-preset-id="${presetId}"] [data-testid="room-preset-locked"]`,
      );
    expect(cardLine("first")).not.toBeNull();
    expect(cardLine("second")).toBeNull();
  });

  it("says nothing about it on another preset, whose Select works and whose copy is sent", async () => {
    const fetchStub = stubMintThenPutRefusedFor(["design-w5-1"]);
    const { copy } = mountChooser(mounted, OFFERS, undefined);
    openOn("first");
    await pressSelect();
    closeThePopUp();

    openOn("second");

    expect(statusText()).toBe("");
    expect(select().getAttribute("aria-disabled")).toBe("false");
    await pressSelect();
    expect(mintRequests(fetchStub)).toBe(2);
    expect(putsSent(fetchStub)).toBe(2);
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(copy().refusedPresetIds).toEqual(["first"]);
  });

  it("keeps each refused preset refused, and sends neither of them again", async () => {
    const fetchStub = stubMintThenPutRefusedFor(["design-w5-1", "design-w5-2"]);
    const { copy } = mountChooser(mounted, OFFERS, undefined);
    openOn("first");
    await pressSelect();
    closeThePopUp();
    openOn("second");
    await pressSelect();

    expect(copy().refusedPresetIds).toEqual(["first", "second"]);
    closeThePopUp();
    openOn("first");
    expect(statusText()).toContain(roMessages.presetChooser.selectLocked);
    expect(select().getAttribute("aria-disabled")).toBe("true");
    await pressSelect();
    expect(putsSent(fetchStub)).toBe(2);
  });

  it("is forgotten by a visit begun afresh", async () => {
    stubMintThenPutRefusedFor(["design-w5-1"]);
    const { copy } = mountChooser(mounted, OFFERS, undefined);
    openOn("first");
    await pressSelect();

    act(() => {
      copy().reset();
    });

    expect(copy().refusedPresetIds).toEqual([]);
    expect(copy().status).toBe("idle");
  });

  it("does not let an account refusal on another preset be mistaken for it, and keeps that one global", async () => {
    const fetchStub = stubMintRefusal(429, { code: "DAILY_ALLOWANCE_REACHED" });
    const { copy } = mountChooser(mounted, OFFERS, undefined);
    openOn("second");
    await pressSelect();

    expect(copy().refusedPresetIds).toEqual([]);
    closeThePopUp();
    openOn("first");
    expect(statusText()).toContain(
      roMessages.presetChooser.selectAllowanceReached,
    );
    await pressSelect();
    expect(mintRequests(fetchStub)).toBe(1);
  });
});

describe("the sign-in refusal's way forward", () => {
  const LOGIN_PATH = "/ro/account/login";

  function signInLink(): HTMLAnchorElement | null {
    return mounted.container.querySelector<HTMLAnchorElement>(
      '[data-testid="preset-carousel-sign-in"]',
    );
  }

  it("offers the sign-in page in the status area, where the compose band offers it, in the catalogue's words", async () => {
    stubMintRefusal(401, { code: "SIGN_IN_REQUIRED" });
    mountChooser(mounted, OFFERS, undefined);
    openOn("first");

    expect(signInLink()).toBeNull();
    await pressSelect();

    expect(signInLink()?.getAttribute("href")).toBe(LOGIN_PATH);
    expect(signInLink()?.textContent).toBe(roMessages.room.compose.signInLink);
    expect(statusText()).toContain(
      roMessages.presetChooser.selectSignInRequired,
    );
  });

  it("is reached by Tab inside the dialog, as a link and not as the status sentence", async () => {
    stubMintRefusal(401, { code: "SIGN_IN_REQUIRED" });
    mountChooser(mounted, OFFERS, undefined);
    openOn("first");
    await pressSelect();

    const status = byTestId(mounted.container, "preset-carousel-status");
    expect(status?.querySelector("a")).toBeNull();
    expect(signInLink()?.closest('[role="dialog"]')).not.toBeNull();
    expect(signInLink()?.hasAttribute("tabindex")).toBe(false);
  });

  it.each([
    [
      "an account that may not make a design",
      403,
      { code: "VERIFIED_CLIENT_ACCOUNT_REQUIRED" },
    ],
    ["the day's allowance", 429, { code: "DAILY_ALLOWANCE_REACHED" }],
    ["the day's limit", 429, { code: "MINT_LIMIT_REACHED" }],
  ] as const)(
    "offers no link after a refusal for %s",
    async (_label, status, body) => {
      stubMintRefusal(status, body);
      mountChooser(mounted, OFFERS, undefined);
      openOn("first");
      await pressSelect();

      expect(signInLink()).toBeNull();
    },
  );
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
