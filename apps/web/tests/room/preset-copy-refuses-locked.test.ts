// @vitest-environment happy-dom
//
// M21 W5 S8: the copy hook itself refuses a preset that holds a type the visitor may not add, before any attempt is made.
// A programmatic `select`, with no button in the way, mints nothing: that is the guard, and the disabled button is only
// its courtesy.
import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("@/i18n/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/i18n/navigation")>()),
  useRouter: () => router,
}));

import {
  mintRequests,
  mountChooser,
  mountOn,
  plainOffer,
  settle,
  stubMint,
  type Mounted,
} from "../support/locked-preset-harness";
import {
  kitchenHoldingPremium,
  PREMIUM_TYPE_ID,
} from "../support/premium-candidates";

const HOLDING_PREMIUM = { presetId: "locked", design: kitchenHoldingPremium() };
const PLAIN = { presetId: "plain", design: KITCHEN_L_DESIGN };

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

describe("usePresetCopy.select with a type locked", () => {
  it("refuses a design that holds it, before any request, and stays idle", async () => {
    const fetchStub = stubMint();
    const { copy } = mountChooser(
      mounted,
      [plainOffer("plain", "Simplu")],
      [PREMIUM_TYPE_ID],
    );

    act(() => {
      copy().select(HOLDING_PREMIUM);
    });
    await settle();

    expect(mintRequests(fetchStub)).toBe(0);
    expect(fetchStub).not.toHaveBeenCalled();
    expect(copy().status).toBe("idle");
  });

  it("refuses it again on a second press, and still mints a design that holds nothing locked", async () => {
    const fetchStub = stubMint();
    const { copy } = mountChooser(
      mounted,
      [plainOffer("plain", "Simplu")],
      [PREMIUM_TYPE_ID],
    );

    act(() => {
      copy().select(HOLDING_PREMIUM);
      copy().select(HOLDING_PREMIUM);
    });
    await settle();
    expect(mintRequests(fetchStub)).toBe(0);

    act(() => {
      copy().select(PLAIN);
    });
    await settle();

    expect(mintRequests(fetchStub)).toBe(1);
    expect(copy().status).toBe("saving");
  });
});

describe("usePresetCopy.select with nothing locked", () => {
  it.each([
    ["no list", undefined],
    ["an empty list", []],
  ])(
    "mints a design that holds the premium type, with %s",
    async (_name, list) => {
      const fetchStub = stubMint();
      const { copy } = mountChooser(
        mounted,
        [plainOffer("plain", "Simplu")],
        list,
      );

      act(() => {
        copy().select(HOLDING_PREMIUM);
      });
      await settle();

      expect(mintRequests(fetchStub)).toBe(1);
    },
  );
});
