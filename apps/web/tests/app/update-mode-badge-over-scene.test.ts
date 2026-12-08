// The preview badge draws over the scene's top-left, so it carries the marker the width label stays clear of.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/use-content", () => ({
  usePresetUpdateCopy: () => ({ badge: "badge words" }),
}));

const { UpdateModeBadge } = await import(
  "@/app/configurator/configure/update-mode-chrome"
);

describe("the preset-update badge", () => {
  it("is marked as chrome drawing over the scene", () => {
    const markup = renderToStaticMarkup(createElement(UpdateModeBadge));

    expect(markup).toContain('data-over-scene="true"');
    expect(markup).toContain('data-testid="update-badge"');
  });
});
