// @vitest-environment happy-dom
//
// M21 W5 QA (W5-5, "nothing terminal is retried", Step 1). The mint succeeds, then the PUT that carries the preset's
// document is answered 422 PREMIUM_CABINET_LOCKED: the server's judgement of a document that adds a type the visitor may
// not use (a stale page list, a second tab, a forged client). The same document is refused every time.
//
// What the S9 tests do not cover: they drive the four MINT refusals through the carousel, and the 422 only through the
// save coalescer. A copy is a mint followed by a PUT, and `mintFailureStatusOf` names no class for the PUT's 422, so the
// refusal can reach the screen as the generic `failed`, which offers a retry that sends the same refused PUT again.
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
  mountChooser,
  mountOn,
  plainOffer,
  settle,
  type Mounted,
} from "../support/locked-preset-harness";

const MINTED_ID = "qa-w5-minted-0";
const PREMIUM_REFUSAL = { code: "PREMIUM_CABINET_LOCKED" };

const OFFERS = [
  plainOffer("first", "Primul"),
  plainOffer("second", "Al doilea"),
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

/** A server that mints a row and then refuses every PUT with the premium refusal; both are counted. */
function stubMintThenRefusedPut() {
  const fetchStub = vi.fn((url: string, init?: RequestInit) => {
    if (url === "/api/designs") {
      return Promise.resolve(
        new Response(JSON.stringify({ id: MINTED_ID, revision: "1" }), {
          status: 201,
        }),
      );
    }
    if (url === `/api/designs/${MINTED_ID}` && init?.method === "PUT") {
      return Promise.resolve(
        new Response(JSON.stringify(PREMIUM_REFUSAL), { status: 422 }),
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

async function pressSelect(): Promise<void> {
  act(() => {
    select().click();
  });
  await settle();
}

describe("a preset copy whose document the server refuses as premium (422 PREMIUM_CABINET_LOCKED on the PUT)", () => {
  it("does not leave the screen in the retryable `failed` state that sends the refused document again", async () => {
    const fetchStub = stubMintThenRefusedPut();
    const { copy } = mountChooser(mounted, OFFERS, undefined);
    openOn("first");

    await pressSelect();

    expect(putsSent(fetchStub)).toBe(1);
    expect(copy().status).not.toBe("failed");
    // Settled in some state of its own: not still "saving", and not idle as if nothing had been asked. Which state, and
    // whether it blocks the other presets, is the fix's to choose.
    expect(["saving", "idle"]).not.toContain(copy().status);
  });

  it("sends the PUT once however many times Select is pressed afterwards", async () => {
    const fetchStub = stubMintThenRefusedPut();
    mountChooser(mounted, OFFERS, undefined);
    openOn("first");

    await pressSelect();
    await pressSelect();
    await pressSelect();

    expect(putsSent(fetchStub)).toBe(1);
  });

  it("does not word the refusal as the generic failure that invites another press", async () => {
    stubMintThenRefusedPut();
    mountChooser(mounted, OFFERS, undefined);
    openOn("first");

    await pressSelect();

    const said =
      byTestId(mounted.container, "preset-carousel-status")?.textContent ?? "";
    expect(said).not.toContain(roMessages.presetChooser.selectFailed);
    expect(select().getAttribute("aria-disabled")).toBe("true");
  });
});
