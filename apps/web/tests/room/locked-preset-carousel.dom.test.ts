// @vitest-environment happy-dom
//
// M21 W5 S8, the pop-up: on a locked slide Select is `aria-disabled` (never `disabled`), the status area says why, and a
// press asks for nothing. Stepping to a slide that is not locked gives Select back.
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
  type Mounted,
} from "../support/locked-preset-harness";
import { PREMIUM_TYPE_ID } from "../support/premium-candidates";

const OFFERS = [
  plainOffer("first", "Primul"),
  offerHoldingPremium("second", "Al doilea"),
];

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

describe("Select on a locked slide", () => {
  it("is aria-disabled and not disabled, and the status area gives the reason", () => {
    stubMint();
    mountChooser(mounted, OFFERS, [PREMIUM_TYPE_ID]);

    openOn("second");

    expect(select().getAttribute("aria-disabled")).toBe("true");
    expect(select().hasAttribute("disabled")).toBe(false);
    expect(
      byTestId(mounted.container, "preset-carousel-status")?.textContent,
    ).toContain(roMessages.presetChooser.selectLocked);
  });

  it("makes no request to POST /api/designs when it is pressed", () => {
    const fetchStub = stubMint();
    mountChooser(mounted, OFFERS, [PREMIUM_TYPE_ID]);
    openOn("second");

    act(() => {
      select().click();
    });

    expect(mintRequests(fetchStub)).toBe(0);
    expect(router.push).not.toHaveBeenCalled();
  });

  it("is given back, with no reason, on the slide that is not locked", () => {
    stubMint();
    mountChooser(mounted, OFFERS, [PREMIUM_TYPE_ID]);
    openOn("second");

    act(() => {
      byTestId(mounted.container, "preset-carousel-previous")?.click();
    });

    expect(select().getAttribute("aria-disabled")).toBe("false");
    expect(
      byTestId(mounted.container, "preset-carousel-status")?.textContent ?? "",
    ).not.toContain(roMessages.presetChooser.selectLocked);
  });

  it("mints on the slide that is not locked, so the refusal above is the lock and not a dead button", async () => {
    const fetchStub = stubMint();
    mountChooser(mounted, OFFERS, [PREMIUM_TYPE_ID]);
    openOn("first");

    act(() => {
      select().click();
    });
    await settle();

    expect(mintRequests(fetchStub)).toBe(1);
  });
});

describe("Select for a visitor who locks nothing", () => {
  it("is as it always was on a slide that holds the premium type", async () => {
    const fetchStub = stubMint();
    mountChooser(mounted, OFFERS, []);
    openOn("second");

    expect(select().getAttribute("aria-disabled")).toBe("false");
    act(() => {
      select().click();
    });
    await settle();

    expect(mintRequests(fetchStub)).toBe(1);
  });
});
