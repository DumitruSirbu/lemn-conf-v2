// @vitest-environment happy-dom
//
// **A shape row tapped before hydration is reported once the picker hydrates** — the defect that left a tap with no
// effect under load (see `tests/e2e/room-shape-before-hydration.e2e.spec.ts`). The server draws the default room's
// shape (L) checked, so the radio checked at mount is reported even with no tap; the screen treats a report of the
// shape already chosen as a no-op.
//
// The stimulus is the real one: the picker is rendered to a string as the server does, a radio is
// tapped in that markup while no React is attached to it, and only then is the markup hydrated.
import type { RoomShape } from "@lemnaria/configurator-domain";
import { NextIntlClientProvider } from "next-intl";
import { act, createElement, type ReactElement } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ShapePicker } from "@/room/shape-picker";

import roMessages from "../../src/messages/ro.json";

const SHAPES: readonly RoomShape[] = ["linear", "L", "U"];

/** The shape the screen draws before the URL names one (`room-screen.tsx`, the default room). */
const SERVER_CHOSEN_SHAPE: RoomShape = "L";

let container: HTMLDivElement;
let root: Root | undefined;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  root = undefined;
  container.remove();
});

function thePicker(onChoose: (shape: RoomShape) => void): ReactElement {
  return createElement(NextIntlClientProvider, {
    children: createElement(ShapePicker, {
      chosenShape: SERVER_CHOSEN_SHAPE,
      cornerDirection: "left",
      labelledBy: "shape-question",
      describedBy: undefined,
      onChoose,
      onPeek: vi.fn(),
    }),
    locale: "ro",
    messages: roMessages,
    timeZone: "Europe/Chisinau",
  });
}

function radioFor(shape: RoomShape): HTMLInputElement {
  const radio = container.querySelector(`[data-testid="room-shape-${shape}"]`);
  if (!(radio instanceof HTMLInputElement)) {
    throw new Error(`the picker draws no radio for ${shape}`);
  }
  return radio;
}

function serverRenderedPicker(): void {
  container.innerHTML = renderToString(thePicker(vi.fn()));
}

function hydratePicker(onChoose: (shape: RoomShape) => void): void {
  act(() => {
    root = hydrateRoot(container, thePicker(onChoose));
  });
}

describe("ShapePicker hydrating over a row tapped before React attached", () => {
  for (const shape of SHAPES) {
    it(`reports the ${shape} row as chosen`, () => {
      const onChoose = vi.fn();
      serverRenderedPicker();
      radioFor(shape).click();

      hydratePicker(onChoose);

      expect(onChoose).toHaveBeenCalledWith(shape);
    });
  }

  it("reports only the server's own shape, once, when no row was tapped", () => {
    const onChoose = vi.fn();
    serverRenderedPicker();

    hydratePicker(onChoose);

    expect(onChoose).toHaveBeenCalledExactlyOnceWith(SERVER_CHOSEN_SHAPE);
  });

  it("reports a row tapped after hydration, after the mount's single report", () => {
    const onChoose = vi.fn();
    serverRenderedPicker();
    hydratePicker(onChoose);

    act(() => {
      radioFor("U").click();
    });

    expect(onChoose.mock.calls).toEqual([[SERVER_CHOSEN_SHAPE], ["U"]]);
  });
});
