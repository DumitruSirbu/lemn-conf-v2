// @vitest-environment happy-dom
//
// M21 W5 QA (W5-2, W5-5, sequences). The S8 and S9 tests drive one refusal on one slide. This walks the carousel the way a
// visitor does after a refusal: another slide, a locked slide, back to an unlocked one, a programmatic select, a second press.
// What must hold at every step is the count of requests to `POST /api/designs` (a refusal that is final sends nothing more,
// and a locked slide never sends anything) and what the status area says (the refusal returns when the lock is left behind;
// the lock sentence wins only while the locked slide is on screen, and a live "saving" or failure is not lost for good).
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("@/i18n/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/i18n/navigation")>()),
  useRouter: () => router,
}));

import roMessages from "../../src/messages/ro.json";
import {
  byTestId,
  mintRequests,
  mountChooser,
  mountOn,
  offerHoldingPremium,
  plainOffer,
  settle,
  stubMint,
  stubMintRefusal,
  type Mounted,
} from "../support/locked-preset-harness";
import { PREMIUM_TYPE_ID } from "../support/premium-candidates";

const LOCKS = [PREMIUM_TYPE_ID];
const OFFERS = [
  plainOffer("first", "Primul"),
  offerHoldingPremium("second", "Al doilea, cu dulap premium"),
  plainOffer("third", "Al treilea"),
];

const REFUSALS = [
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

function pressTestId(testId: string): void {
  act(() => {
    byTestId(mounted.container, testId)?.click();
  });
}

function select(): HTMLElement {
  const found = byTestId(mounted.container, "preset-carousel-select");
  if (found === null) throw new Error("no Select");
  return found;
}

function said(): string {
  return (
    byTestId(mounted.container, "preset-carousel-status")?.textContent ?? ""
  );
}

async function pressSelect(): Promise<void> {
  pressTestId("preset-carousel-select");
  await settle();
}

describe("after a mint is refused for good, through the other slides", () => {
  it.each(REFUSALS)(
    "%s: a locked slide says why it is locked, the next slide says the refusal again, and one request was ever sent",
    async (_label, status, body, key) => {
      const fetchStub = stubMintRefusal(status, body);
      const { copy } = mountChooser(mounted, OFFERS, LOCKS);
      openOn("first");
      await pressSelect();
      expect(said()).toContain(roMessages.presetChooser[key]);

      pressTestId("preset-carousel-next");
      expect(said()).toContain(roMessages.presetChooser.selectLocked);
      expect(select().getAttribute("aria-disabled")).toBe("true");
      await pressSelect();

      pressTestId("preset-carousel-next");
      expect(said()).toContain(roMessages.presetChooser[key]);
      expect(said()).not.toContain(roMessages.presetChooser.selectLocked);
      expect(select().getAttribute("aria-disabled")).toBe("true");
      await pressSelect();
      act(() => {
        copy().select({
          presetId: "third",
          design: OFFERS[2]?.design ?? plainOffer("x", "x").design,
        });
      });
      await settle();

      expect(mintRequests(fetchStub)).toBe(1);
      expect(router.push).not.toHaveBeenCalled();
    },
  );

  it("and back to the first slide, the refusal is still the visit's, not forgotten by the walk", async () => {
    const fetchStub = stubMintRefusal(429, { code: "DAILY_ALLOWANCE_REACHED" });
    mountChooser(mounted, OFFERS, LOCKS);
    openOn("first");
    await pressSelect();

    pressTestId("preset-carousel-next");
    pressTestId("preset-carousel-previous");
    await pressSelect();

    expect(said()).toContain(roMessages.presetChooser.selectAllowanceReached);
    expect(mintRequests(fetchStub)).toBe(1);
  });
});

describe("a locked slide with no refusal before it", () => {
  it("sends nothing for a press or for a programmatic select, and a plain slide after it still mints once", async () => {
    const fetchStub = stubMint();
    const { copy } = mountChooser(mounted, OFFERS, LOCKS);
    openOn("second");

    await pressSelect();
    act(() => {
      copy().select({
        presetId: "second",
        design: OFFERS[1]?.design ?? plainOffer("x", "x").design,
      });
    });
    await settle();
    expect(mintRequests(fetchStub)).toBe(0);
    expect(copy().status).toBe("idle");

    pressTestId("preset-carousel-next");
    await pressSelect();

    expect(mintRequests(fetchStub)).toBe(1);
  });
});

describe("a locked slide and a copy in flight", () => {
  it("cannot be reached while the copy is written, and a press of Select sends no second request", async () => {
    const fetchStub = stubMint();
    mountChooser(mounted, OFFERS, LOCKS);
    openOn("first");
    await pressSelect();
    expect(mintRequests(fetchStub)).toBe(1);

    expect(
      byTestId(mounted.container, "preset-carousel-next")?.hasAttribute(
        "disabled",
      ),
    ).toBe(true);
    pressTestId("preset-carousel-next");
    await pressSelect();

    expect(said()).toContain(roMessages.presetChooser.selecting);
    expect(said()).not.toContain(roMessages.presetChooser.selectLocked);
    expect(mintRequests(fetchStub)).toBe(1);
  });

  it("leaves no lock sentence behind on the slide after it, and the retry the failure always had", async () => {
    const offline = vi.fn(() => Promise.reject(new TypeError("offline")));
    vi.stubGlobal("fetch", offline);
    mountChooser(mounted, OFFERS, LOCKS);
    openOn("first");
    await pressSelect();
    expect(said()).toContain(roMessages.presetChooser.selectFailed);

    pressTestId("preset-carousel-next");
    expect(said()).toContain(roMessages.presetChooser.selectLocked);
    pressTestId("preset-carousel-next");

    expect(said()).not.toContain(roMessages.presetChooser.selectLocked);
    expect(select().getAttribute("aria-disabled")).toBe("false");
  });
});
