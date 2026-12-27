// @vitest-environment happy-dom
//
// M21 W5 S9, the compose band: a mint a consumer organization's server refuses leaves the run in a status of its own, the
// band says why in the catalogue's words, and none of them offers a retry, contains a digit, or sends a second request.
// The sign-in sentence links to the login page. The failure's class, not its status, decides which sentence: that mapping
// is driven through the real `useGeneration` over a mocked attempt.
import {
  ClientAccountRequiredError,
  DailyAllowanceReachedError,
  MintLimitReachedError,
  PremiumCabinetLockedError,
  SignInRequiredError,
} from "@/persistence/design-request-errors";
import type {
  BodyProbe,
  Design,
  DesignRoom,
} from "@lemnaria/configurator-domain";
import { NextIntlClientProvider } from "next-intl";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ push: vi.fn() }));
const attempt = vi.hoisted(() => ({
  runs: 0,
  failure: undefined as Error | undefined,
}));

vi.mock("@/i18n/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/i18n/navigation")>()),
  useRouter: () => router,
}));

vi.mock("@lemnaria/three-adapter", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@lemnaria/three-adapter")>();
  return {
    ...actual,
    makeKit: (options: { cabinetDepthMm?: number }) => ({
      cabinetDepthMm: options.cabinetDepthMm,
      builders: { "kitchen-l": () => ({}) },
    }),
    createBodyProbe: (kit: { cabinetDepthMm?: number }): BodyProbe =>
      createFakeBodyProbe({ cabinetDepthMm: kit.cabinetDepthMm ?? 600 }),
    disposeKit: () => undefined,
  };
});

vi.mock("@/room/create-design", () => ({
  createDesignCreationAttempt: ({ design }: { design: Design }) => ({
    design,
    run: () => {
      attempt.runs += 1;
      return attempt.failure === undefined
        ? Promise.resolve({ id: "design-0", revision: "1" })
        : Promise.reject(attempt.failure);
    },
  }),
}));

import { GenerationSteps } from "@/room/generation-steps";
import { useGeneration, type GenerationRun } from "@/room/use-generation";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import type { Catalogue } from "../support/catalogues";
import { createFakeBodyProbe } from "../support/fake-body-probe";

const ROOM: DesignRoom = {
  shape: "L",
  widthMm: 3600,
  depthMm: 3000,
  heightMm: 2600,
};
const LOGIN_PATH = "/ro/account/login";

const REFUSALS = [
  ["limited", new MintLimitReachedError("Minting a design"), "limitReached"],
  [
    "allowance-spent",
    new DailyAllowanceReachedError("Minting a design"),
    "allowanceReached",
  ],
  [
    "sign-in-required",
    new SignInRequiredError("Minting a design"),
    "signInRequired",
  ],
  [
    "client-account-required",
    new ClientAccountRequiredError("Minting a design"),
    "clientAccountRequired",
  ],
  [
    "premium-locked",
    new PremiumCabinetLockedError("Saving a design"),
    "premiumLocked",
  ],
] as const;

let container: HTMLDivElement;
let root: Root;
let latest: GenerationRun | undefined;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  attempt.runs = 0;
  attempt.failure = undefined;
  latest = undefined;
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

function Host() {
  const run = useGeneration();
  latest = run;
  return run.state.phase === "idle"
    ? null
    : createElement(GenerationSteps, {
        run: run.state,
        onBack: run.leave,
        onRetry: run.retryHandoff,
      });
}

function mount(locale: "ro" | "ru" = "ro"): void {
  act(() => {
    root.render(
      createElement(NextIntlClientProvider, {
        children: createElement(Host),
        locale,
        messages: locale === "ro" ? roMessages : (ruMessages as Catalogue),
        timeZone: "Europe/Chisinau",
      }),
    );
  });
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

async function composeUntilAnswered(): Promise<void> {
  act(() => {
    latest?.compose(ROOM);
  });
  for (let tries = 0; tries < 100 && attempt.runs === 0; tries++)
    await settle();
  await settle();
}

function notice(): HTMLElement {
  const found = container.querySelector<HTMLElement>(
    '[data-testid="room-compose-notice"]',
  );
  if (found === null) throw new Error("no compose band");
  return found;
}

function handoff(): string | null {
  return notice().getAttribute("data-compose-handoff");
}

describe("a mint refused for good, on the compose band", () => {
  it.each(REFUSALS)(
    "leaves the run in %s, words it from the catalogue, and offers no retry and no second request",
    async (status, failure, key) => {
      attempt.failure = failure;
      mount();

      await composeUntilAnswered();

      expect(handoff()).toBe(status);
      expect(notice().textContent).toContain(roMessages.room.compose[key]);
      expect(
        container.querySelector('[data-testid="room-compose-retry"]'),
      ).toBeNull();
      expect(
        container.querySelector('[data-testid="room-compose-cta"]'),
      ).toBeNull();
      expect(
        container.querySelector('[data-testid="room-compose-back"]'),
      ).not.toBeNull();
      act(() => {
        latest?.retryHandoff();
      });
      await settle();
      expect(attempt.runs).toBe(1);
    },
  );

  it("links the sign-in sentence to the login page, and no other sentence to anything", async () => {
    attempt.failure = new SignInRequiredError("Minting a design");
    mount();
    await composeUntilAnswered();

    const link = notice().querySelector("a");

    expect(link?.getAttribute("href")).toBe(LOGIN_PATH);
    expect(link?.textContent).toBe(roMessages.room.compose.signInLink);

    act(() => {
      latest?.leave();
    });
    for (const [, failure] of REFUSALS.filter(
      ([status]) => status !== "sign-in-required",
    )) {
      attempt.failure = failure;
      attempt.runs = 0;
      await composeUntilAnswered();
      expect(notice().querySelector("a")).toBeNull();
      act(() => {
        latest?.leave();
      });
    }
  });

  it("links to the Russian login page for a Russian visitor", async () => {
    attempt.failure = new SignInRequiredError("Minting a design");
    mount("ru");
    await composeUntilAnswered();

    expect(notice().querySelector("a")?.getAttribute("href")).toBe(
      "/ru/account/login",
    );
  });

  it("says the new sentences in both catalogues without a digit", () => {
    for (const messages of [roMessages, ruMessages]) {
      const {
        allowanceReached,
        signInRequired,
        signInLink,
        clientAccountRequired,
        premiumLocked,
      } = messages.room.compose;
      for (const sentence of [
        allowanceReached,
        signInRequired,
        signInLink,
        clientAccountRequired,
        premiumLocked,
      ]) {
        expect(sentence).not.toMatch(/\d/);
      }
    }
  });

  it("keeps a failure that is none of them what it was: the retry, and the same attempt asked again", async () => {
    attempt.failure = new Error("the network");
    mount();

    await composeUntilAnswered();

    expect(handoff()).toBe("failed");
    expect(notice().textContent).toContain(roMessages.room.compose.saveFailed);
    expect(
      container.querySelector('[data-testid="room-compose-retry"]'),
    ).not.toBeNull();
    expect(notice().querySelector("a")).toBeNull();
  });
});
