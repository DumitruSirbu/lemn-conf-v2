// @vitest-environment happy-dom
// The way forward a status sentence may point to: drawn beside the sentence and outside its live region, a touch target
// tall, and nothing at all for a status that names none, which is every status the staff and the save dialogs say.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  PresetStatusNotice,
  type PresetStatus,
} from "@/preset/preset-status-notice";

import { valuesFor } from "../support/css-declarations";

const TEST_ID = "a-notice";
const SENTENCE = "Sign in to go on.";
const LINK = { label: "Sign in", href: "/ro/account/login", testId: "a-link" };

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

function render(status: PresetStatus | undefined): void {
  act(() => {
    root.render(createElement(PresetStatusNotice, { status, testId: TEST_ID }));
  });
}

describe("a status with a link", () => {
  it("draws the link as an anchor beside the sentence, outside the live region", () => {
    render({ tone: "warn", sentence: SENTENCE, link: LINK });

    const anchor = container.querySelector<HTMLAnchorElement>(
      `[data-testid="${LINK.testId}"]`,
    );
    const region = container.querySelector(`[data-testid="${TEST_ID}"]`);
    expect(anchor?.getAttribute("href")).toBe(LINK.href);
    expect(anchor?.textContent).toBe(LINK.label);
    expect(region?.textContent).toBe(SENTENCE);
    expect(region?.contains(anchor ?? null)).toBe(false);
    expect(region?.parentElement?.contains(anchor ?? null)).toBe(true);
  });

  it.each(["progress", "error", "warn", "ok"] as const)(
    "draws no anchor for a %s status that names none",
    (tone) => {
      render({ tone, sentence: SENTENCE });

      expect(container.querySelector("a")).toBeNull();
    },
  );

  it("draws none for no status", () => {
    render(undefined);

    expect(container.querySelector("a")).toBeNull();
  });
});

describe("the link's stylesheet", () => {
  const css = readFileSync(
    join(process.cwd(), "src/preset/preset-status-notice.module.css"),
    "utf8",
  );

  it("is a touch target tall, so a finger lands on it", () => {
    expect(valuesFor(css, "link", "min-height")).toEqual([
      "var(--touch-target)",
    ]);
  });
});
