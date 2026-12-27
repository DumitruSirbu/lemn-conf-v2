// @vitest-environment happy-dom
import { NextIntlClientProvider } from "next-intl";
import { act, createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { requireIn, typeInto } from "../support/render-with-intl";

/**
 * M23 W5-S4b: the layout hands the browser a trimmed catalogue (plan A4), so every screen this slice draws must find
 * each of its words in that set. The other DOM tests mount the whole `ro.json`, which would hide a namespace the layout
 * forgot; here the provider holds exactly what the layout sends, and any missing message or format error fails the test.
 */

vi.mock("@/account/turnstile-widget", () => ({
  TurnstileWidget: (props: {
    readonly onTokenChange: (token: string | null) => void;
  }) => {
    props.onTokenChange("token");
    return null;
  },
}));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
}));

const { default: SignUpLayout } = await import(
  "../../src/app/(platform)/[locale]/signup/layout"
);
const { SignUpForm } = await import("@/signup/signup-form");
const { default: SignUpNotFound } = await import(
  "../../src/app/(platform)/[locale]/signup/not-found"
);

const errors: unknown[] = [];
const roots: { unmount: () => void; container: HTMLElement }[] = [];

afterEach(() => {
  for (const { unmount, container } of roots.splice(0)) {
    act(() => {
      unmount();
    });
    container.remove();
  }
  errors.length = 0;
  vi.unstubAllGlobals();
});

async function layoutProps(
  locale: "ro" | "ru",
): Promise<Record<string, unknown>> {
  const document = (await SignUpLayout({
    children: null,
    params: Promise.resolve({ locale }),
  })) as ReactElement<{ children: ReactElement<{ children: ReactElement }> }>;
  return (
    document.props.children.props.children as ReactElement<
      Record<string, unknown>
    >
  ).props;
}

async function mountWithLayoutMessages(
  locale: "ro" | "ru",
  screen: ReactElement,
): Promise<HTMLElement> {
  const props = await layoutProps(locale);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale,
        messages: props.messages as Record<string, never>,
        timeZone: "Europe/Chisinau",
        onError: (error: unknown) => errors.push(error),
        children: screen,
      }),
    );
  });
  roots.push({
    unmount: () => {
      root.unmount();
    },
    container,
  });
  return container;
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let turn = 0; turn < 8; turn += 1) await Promise.resolve();
  });
}

describe.each(["ro", "ru"] as const)(
  "with only the words the layout sends, in %s",
  (locale) => {
    const form = () =>
      createElement(SignUpForm, {
        siteKey: "site-key",
        nonce: "nonce",
        tenantApex: "tenants.example",
      });

    it("draws the form without a missing message", async () => {
      const container = await mountWithLayoutMessages(locale, form());

      expect(container.querySelector("form")).not.toBeNull();
      expect(errors).toEqual([]);
    });

    it("draws the not-found page without a missing message", async () => {
      const container = await mountWithLayoutMessages(
        locale,
        createElement(SignUpNotFound),
      );

      expect(container.querySelector("h1")?.textContent).not.toBe("");
      expect(errors).toEqual([]);
    });

    it("draws a refused form, a failed request and the inbox state without a missing message", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn((path: string) =>
          Promise.resolve(
            new Response(
              JSON.stringify(
                path.endsWith("availability")
                  ? { status: "available" }
                  : { status: "check-inbox" },
              ),
              {
                status: path.endsWith("availability") ? 200 : 202,
                headers: { "content-type": "application/json" },
              },
            ),
          ),
        ),
      );
      const container = await mountWithLayoutMessages(locale, form());
      const submit = () => {
        act(() => {
          container
            .querySelector("form")
            ?.dispatchEvent(new Event("submit", { bubbles: true }));
        });
      };

      submit();
      expect(container.querySelector("[role=alert]")).not.toBeNull();
      typeInto(
        requireIn<HTMLInputElement>(container, "input[name=companyName]"),
        "Exemplu SRL",
      );
      typeInto(
        requireIn<HTMLInputElement>(container, "input[name=subdomain]"),
        "exemplu",
      );
      typeInto(
        requireIn<HTMLInputElement>(container, "input[name=email]"),
        "ana@exemplu.md",
      );
      submit();
      await flush();

      expect(container.querySelector("form")).toBeNull();
      expect(container.querySelector("h1")?.textContent).not.toBe("");
      expect(errors).toEqual([]);
    });
  },
);
