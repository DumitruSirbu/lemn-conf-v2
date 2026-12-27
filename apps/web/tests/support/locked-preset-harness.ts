// What the locked-preset tests of Step 1 (M21 W5 S8) share: offers whose adapted design does or does not hold the premium
// type, and Step 1's preset screens mounted over the real copy hook, with the mint's `fetch` held by the test.
import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import { NextIntlClientProvider } from "next-intl";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi } from "vitest";

import { PresetChooser } from "@/room/preset-list";
import type { ListedPresetOffer } from "@/room/preset-offers";
import { usePresetCopy, type PresetCopy } from "@/room/use-generation";

import roMessages from "../../src/messages/ro.json";
import { kitchenHoldingPremium } from "./premium-candidates";
import { listedOfferOf } from "./preset-offer-fixtures";

export const MINT_ENDPOINT = "/api/designs";

/** An offer whose adapted design, the one Select writes, holds the premium type. */
export function offerHoldingPremium(
  id: string,
  name: string,
): ListedPresetOffer {
  const offer = listedOfferOf({ id, typedName: name });
  return { ...offer, design: kitchenHoldingPremium() };
}

/** An offer whose listed preset holds the premium type but whose adaptation dropped it: nothing locked is written. */
export function offerThatDroppedPremium(
  id: string,
  name: string,
): ListedPresetOffer {
  const offer = listedOfferOf({ id, typedName: name });
  return {
    ...offer,
    preset: { ...offer.preset, design: kitchenHoldingPremium() },
  };
}

export function plainOffer(id: string, name: string): ListedPresetOffer {
  return listedOfferOf({ id, typedName: name });
}

export interface Mounted {
  readonly container: HTMLDivElement;
  readonly root: Root;
}

export function mountOn(): Mounted {
  const container = document.createElement("div");
  document.body.append(container);
  return { container, root: createRoot(container) };
}

export function renderInCatalogue(
  mounted: Mounted,
  child: ReturnType<typeof createElement>,
): void {
  act(() => {
    mounted.root.render(
      createElement(NextIntlClientProvider, {
        children: createElement("main", null, child),
        locale: "ro",
        messages: roMessages,
        timeZone: "Europe/Chisinau",
      }),
    );
  });
}

/** Step 1's list over the real copy hook, told which cabinet types the visitor may not add. */
export function mountChooser(
  mounted: Mounted,
  offers: readonly ListedPresetOffer[],
  cabinetLocks: readonly string[] | undefined,
): { readonly copy: () => PresetCopy } {
  let latest: PresetCopy | undefined;
  function Host() {
    const copy = usePresetCopy(undefined, cabinetLocks);
    latest = copy;
    return createElement(PresetChooser, {
      room: KITCHEN_L_DESIGN.room,
      offers,
      copy,
      ...(cabinetLocks === undefined ? {} : { cabinetLocks }),
      onBack: vi.fn(),
      onSkip: vi.fn(),
    });
  }
  renderInCatalogue(mounted, createElement(Host));
  return {
    copy: () => {
      if (latest === undefined) throw new Error("the hook has not rendered");
      return latest;
    },
  };
}

/** A `fetch` that answers the mint with a request that never ends, and counts what asked. */
export function stubMint(): ReturnType<typeof vi.fn> {
  const fetchStub = vi.fn((url: string) =>
    url === MINT_ENDPOINT
      ? new Promise<Response>(() => undefined)
      : Promise.reject(new Error(`unexpected request to ${url}`)),
  );
  vi.stubGlobal("fetch", fetchStub);
  return fetchStub;
}

/** A `fetch` whose mint is refused with `status` and `body` each time it is asked, as the real server's refusal is. */
export function stubMintRefusal(
  status: number,
  body: unknown,
): ReturnType<typeof vi.fn> {
  const fetchStub = vi.fn((url: string) =>
    url === MINT_ENDPOINT
      ? Promise.resolve(new Response(JSON.stringify(body), { status }))
      : Promise.reject(new Error(`unexpected request to ${url}`)),
  );
  vi.stubGlobal("fetch", fetchStub);
  return fetchStub;
}

export function mintRequests(fetchStub: ReturnType<typeof vi.fn>): number {
  return fetchStub.mock.calls.filter(([url]) => url === MINT_ENDPOINT).length;
}

export function byTestId(
  container: HTMLElement,
  testId: string,
): HTMLElement | null {
  return container.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
}

/** The markup with React's generated ids made alike, so two mounts of the same screen compare equal. */
export function markupWithoutIds(container: HTMLElement): string {
  return container.innerHTML.replace(/_r_[0-9a-z]+_/g, "_r_");
}

export async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}
