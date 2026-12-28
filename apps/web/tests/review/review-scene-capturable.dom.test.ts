// @vitest-environment happy-dom
//
// Which pictures offer themselves to a document (M21 W7 S4): the review's and the confirmation's both go through
// `KitchenPicture`, and only a screen that passes `isCapturable` makes its canvas capturable. The canvas is a stub that
// records the props it is given.
import { NextIntlClientProvider } from "next-intl";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const canvases = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }));

vi.mock("@/scene/kitchen-canvas", () => ({
  default: () => null,
  ViewOnlyKitchenCanvas: (props: Record<string, unknown>) => {
    canvases.props.push(props);
    return createElement("canvas");
  },
}));

import { KitchenPicture, ReviewScene } from "@/review/review-scene";

import roMessages from "../../src/messages/ro.json";

let container: HTMLDivElement;
let root: Root;

async function mount(children: ReactNode): Promise<void> {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "ro",
        messages: roMessages,
        timeZone: "Europe/Chisinau",
        children,
      }),
    );
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function lastCanvasProps(): Record<string, unknown> {
  const props = canvases.props.at(-1);
  if (props === undefined) throw new Error("no canvas was mounted");
  return props;
}

const WALL_A = { kind: "preset", id: "wallA" } as const;
const NO_FALLBACK = createElement("p");

beforeEach(() => {
  canvases.props = [];
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

describe("KitchenPicture", () => {
  it("offers a canvas that no screen asked to capture as uncapturable: the prop is not there", async () => {
    await mount(
      createElement(KitchenPicture, {
        support: "supported",
        view: WALL_A,
        fallback: NO_FALLBACK,
      }),
    );

    expect(lastCanvasProps()).not.toHaveProperty("isCapturable");
    expect(lastCanvasProps()).not.toHaveProperty("onSettled");
  });

  it("passes isCapturable and onSettled to the canvas when the screen asks", async () => {
    const onSettled = vi.fn();
    await mount(
      createElement(KitchenPicture, {
        support: "supported",
        view: WALL_A,
        isCapturable: true,
        onSettled,
        fallback: NO_FALLBACK,
      }),
    );

    expect(lastCanvasProps()).toMatchObject({ isCapturable: true, onSettled });
  });
});

describe("ReviewScene", () => {
  it("is uncapturable unless the screen asks", async () => {
    await mount(createElement(ReviewScene, { support: "supported" }));

    expect(lastCanvasProps()).not.toHaveProperty("isCapturable");
  });

  it("passes isCapturable and onSettled through to its picture when the screen asks", async () => {
    const onSettled = vi.fn();
    await mount(
      createElement(ReviewScene, {
        support: "supported",
        isCapturable: true,
        onSettled,
      }),
    );

    expect(lastCanvasProps()).toMatchObject({ isCapturable: true, onSettled });
  });

  it("mounts no canvas to capture without WebGL, whatever the screen asked", async () => {
    await mount(
      createElement(ReviewScene, {
        support: "unsupported",
        isCapturable: true,
      }),
    );

    expect(canvases.props).toEqual([]);
  });
});
