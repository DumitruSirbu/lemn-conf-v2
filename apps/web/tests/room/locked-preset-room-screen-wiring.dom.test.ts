// @vitest-environment happy-dom
//
// M21 W5 S8: the page's lock list reaches both places that act on it, through the real `RoomScreen`: the copy hook, which
// refuses, and the chooser, which draws the lock. The pieces are `locked-preset-card` and `preset-copy-refuses-locked`'s;
// this pins the hand-over they never exercise.
import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import { NextIntlClientProvider } from "next-intl";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  offerHoldingPremium,
  plainOffer,
} from "../support/locked-preset-harness";

const browser = vi.hoisted(() => ({ pathname: "/ro/configurator/room" }));
const presetOffers = vi.hoisted(() => ({ offers: [] as unknown[] }));

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  usePathname: () => browser.pathname,
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock("@/room/use-generation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/room/use-generation")>();
  return { ...actual, usePresetCopy: vi.fn(actual.usePresetCopy) };
});

vi.mock("@/room/use-presets", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/room/use-presets")>();
  return {
    ...actual,
    usePresets: () => ({
      state: {
        status: "ready",
        offers: presetOffers.offers,
        room: KITCHEN_L_DESIGN.room,
      },
      begin: vi.fn(),
      clear: vi.fn(),
    }),
  };
});

import { RoomScreen } from "@/room/room-screen";
import { usePresetCopy } from "@/room/use-generation";

import roMessages from "../../src/messages/ro.json";
import { PREMIUM_TYPE_ID } from "../support/premium-candidates";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.mocked(usePresetCopy).mockClear();
  presetOffers.offers = [
    plainOffer("plain", "Simplu"),
    offerHoldingPremium("held", "Cu premium"),
  ];
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.reject(new Error("no network in this test"))),
  );
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  vi.unstubAllGlobals();
});

function renderScreen(cabinetLocks: readonly string[] | undefined): void {
  act(() => {
    root.render(
      createElement(NextIntlClientProvider, {
        children: createElement(
          RoomScreen,
          cabinetLocks === undefined ? {} : { cabinetLocks },
        ),
        locale: "ro",
        messages: roMessages,
      }),
    );
  });
}

function lockedCards(): string[] {
  return [
    ...container.querySelectorAll<HTMLElement>(
      '[data-testid="room-preset-card"]',
    ),
  ]
    .filter(
      (card) =>
        card.querySelector('[data-testid="room-preset-locked"]') !== null,
    )
    .map((card) => card.dataset.presetId ?? "");
}

describe("the room screen hands the page's lock list to the presets", () => {
  it("gives the copy hook the very list, and draws the lock on the card that holds the type", () => {
    const list = [PREMIUM_TYPE_ID];

    renderScreen(list);

    const given = vi.mocked(usePresetCopy).mock.calls.map(([, locks]) => locks);
    expect(given.length).toBeGreaterThan(0);
    for (const locks of given) expect(locks).toBe(list);
    expect(lockedCards()).toEqual(["held"]);
  });

  it("gives the copy hook no list, and draws no lock, when the page handed none", () => {
    renderScreen(undefined);

    for (const [, locks] of vi.mocked(usePresetCopy).mock.calls) {
      expect(locks).toBeUndefined();
    }
    expect(
      container.querySelectorAll('[data-testid="room-preset-card"]'),
    ).toHaveLength(2);
    expect(lockedCards()).toEqual([]);
  });
});
