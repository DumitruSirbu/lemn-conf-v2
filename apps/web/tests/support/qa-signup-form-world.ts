// What the adversarial DOM tests of the sign-up form share (M23 W5-S4b QA): the shipped form mounted over the REAL
// Turnstile widget (only Cloudflare's `window.turnstile` is faked, so the widget's own reset and expiry logic runs), and a
// network whose every request is held until the test settles it, so an answer can come late, out of order or never.
import { createElement } from "react";
import { act } from "react";
import { vi } from "vitest";

import { AVAILABILITY_PAUSE_MS } from "@/signup/signup-availability-state";

import { flushPromises } from "./render-hook";
import {
  mountInCatalogue,
  requireIn,
  typeInto,
  type MountedScreen,
} from "./render-with-intl";

export const APEX = "tenants.example";

export interface TurnstileOptions {
  readonly callback: (token: string) => void;
  readonly "expired-callback": () => void;
  readonly "error-callback": () => void;
}

export interface FakeTurnstile {
  readonly renders: TurnstileOptions[];
  readonly resets: string[];
  readonly removes: string[];
  /** Cloudflare hands the widget a token. */
  solve(token: string, widgetIndex?: number): void;
  expire(widgetIndex?: number): void;
  fail(widgetIndex?: number): void;
}

/** A `window.turnstile` that records what the real widget asked of it. Call `uninstallFakeTurnstile` in `afterEach`. */
export function installFakeTurnstile(): FakeTurnstile {
  const renders: TurnstileOptions[] = [];
  const resets: string[] = [];
  const removes: string[] = [];
  Object.defineProperty(window, "turnstile", {
    configurable: true,
    value: {
      render: (_container: HTMLElement, options: TurnstileOptions) => {
        renders.push(options);
        return `widget-${String(renders.length)}`;
      },
      reset: (id: string) => resets.push(id),
      remove: (id: string) => removes.push(id),
    },
  });
  const latest = (index: number | undefined) => {
    const options = renders[index ?? renders.length - 1];
    if (options === undefined) throw new Error("no widget was rendered");
    return options;
  };
  return {
    renders,
    resets,
    removes,
    solve: (token, index) => {
      act(() => {
        latest(index).callback(token);
      });
    },
    expire: (index) => {
      act(() => {
        latest(index)["expired-callback"]();
      });
    },
    fail: (index) => {
      act(() => {
        latest(index)["error-callback"]();
      });
    },
  };
}

export function uninstallFakeTurnstile(): void {
  Reflect.deleteProperty(window, "turnstile");
}

export interface HeldRequest {
  readonly path: string;
  readonly body: Record<string, unknown>;
  readonly init: RequestInit;
  /** Answers it. */
  reply(answer: {
    readonly status: number;
    readonly body?: unknown;
    readonly rawBody?: string;
    readonly headers?: Record<string, string>;
  }): void;
  /** The connection drops. */
  drop(): void;
  isSettled(): boolean;
}

export interface HeldNetwork {
  readonly requests: HeldRequest[];
  asks(): HeldRequest[];
  submits(): HeldRequest[];
}

/** Replaces `fetch`: each call is recorded and waits for the test to settle it. */
export function installHeldNetwork(): HeldNetwork {
  const requests: HeldRequest[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((path: string, init: RequestInit) => {
      return new Promise<Response>((resolve, reject) => {
        let isSettled = false;
        requests.push({
          path,
          body: JSON.parse(init.body as string) as Record<string, unknown>,
          init,
          isSettled: () => isSettled,
          reply: ({ status, body, rawBody, headers = {} }) => {
            isSettled = true;
            const text =
              rawBody ?? (body === undefined ? null : JSON.stringify(body));
            resolve(
              new Response(text, {
                status,
                headers: { "content-type": "application/json", ...headers },
              }),
            );
          },
          drop: () => {
            isSettled = true;
            reject(new TypeError("Failed to fetch"));
          },
        });
      });
    }),
  );
  return {
    requests,
    asks: () => requests.filter(({ path }) => path.endsWith("availability")),
    submits: () => requests.filter(({ path }) => path.endsWith("submit")),
  };
}

export interface MountOptions {
  readonly siteKey?: string | undefined;
  readonly nonce?: string | undefined;
}

/** The form as the page mounts it: a site key and a nonce unless the options say a member is `undefined`. */
export async function mountSignUpForm(
  options: MountOptions = {},
): Promise<MountedScreen> {
  const { SignUpForm } = await import("@/signup/signup-form");
  const screen = mountInCatalogue(
    createElement(SignUpForm, {
      siteKey: "siteKey" in options ? options.siteKey : "site-key",
      nonce: "nonce" in options ? options.nonce : "a-nonce",
      tenantApex: APEX,
    }),
  );
  await settle();
  return screen;
}

export async function settle(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  await flushPromises(8);
}

export async function pauseTyping(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(AVAILABILITY_PAUSE_MS);
  });
  await flushPromises(8);
}

export async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  await flushPromises(8);
}

export const field = (page: MountedScreen, name: string): HTMLInputElement =>
  requireIn<HTMLInputElement>(page.container, `input[name=${name}]`);

export function fillTheForm(
  page: MountedScreen,
  subdomain = "exemplumobila",
): void {
  typeInto(field(page, "companyName"), "Exemplu Mobila SRL");
  typeInto(field(page, "subdomain"), subdomain);
  typeInto(field(page, "email"), "ana@exemplu.md");
}

export function leave(input: HTMLElement): void {
  act(() => {
    input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
}

/** What a person does: presses the submit button. A press the button cancels sends no `submit`, as in a browser. */
export function pressSubmit(page: MountedScreen): boolean {
  const button = requireIn<HTMLButtonElement>(
    page.container,
    "button[type=submit]",
  );
  const click = new MouseEvent("click", { bubbles: true, cancelable: true });
  act(() => {
    button.dispatchEvent(click);
  });
  const { defaultPrevented: wasPrevented } = click;
  if (!wasPrevented) {
    act(() => {
      requireIn<HTMLFormElement>(page.container, "form").dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });
  }
  return !wasPrevented;
}

/** Enter in a text field: the browser clicks the submit button (and sends nothing when that is cancelled). */
export function pressEnter(page: MountedScreen): boolean {
  return pressSubmit(page);
}

/** The form's own `submit` event, with the button never consulted: a script, or assistive technology, may send one. */
export function dispatchSubmitEvent(page: MountedScreen): void {
  act(() => {
    requireIn<HTMLFormElement>(page.container, "form").dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
  });
}

export const OK_TOKEN = "tok-1";
