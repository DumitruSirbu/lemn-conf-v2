// @vitest-environment happy-dom
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { PLATFORM_NAME } from "@/signup/platform-name";

import roMessages from "../../src/messages/ro.json";
import {
  allIn,
  mountInCatalogue,
  requireIn,
  type MountedScreen,
} from "../support/render-with-intl";

import SignUpNotFound from "../../src/app/(platform)/[locale]/signup/not-found";

/**
 * M23 W5-S4b, plan section 10: the sign-up group's not-found page says its heading (the account area's own, reused) and
 * the one new sentence, as the platform, with nothing of a shop and no link, and sets the browser's title to its heading.
 */

let screen: MountedScreen | undefined;

afterEach(() => {
  screen?.unmount();
  screen = undefined;
  document.body.replaceChildren();
});

describe("the sign-up not-found page", () => {
  it("says the approved heading and sentence", () => {
    screen = mountInCatalogue(createElement(SignUpNotFound));

    expect(requireIn(screen.container, "h1").textContent).toBe(
      roMessages.accountNotFound.title,
    );
    expect(screen.container.textContent).toContain(
      roMessages.signUp.notFound.body,
    );
  });

  it("titles the browser's tab with its own heading, and not with a name", () => {
    screen = mountInCatalogue(createElement(SignUpNotFound));

    const titles = allIn(document.head, "title");
    expect(titles.map((title) => title.textContent)).toEqual([
      roMessages.accountNotFound.title,
    ]);
  });

  it("speaks as the platform: its name in the header, nothing of a shop, no link, no phone, no banner", () => {
    screen = mountInCatalogue(createElement(SignUpNotFound));

    expect(screen.container.textContent).toContain(PLATFORM_NAME);
    expect(screen.container.textContent).not.toMatch(/lemnaria/i);
    expect(allIn(screen.container, "a, button, [href]")).toEqual([]);
  });
});
