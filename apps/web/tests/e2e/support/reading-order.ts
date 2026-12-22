// The editor panel's focus order against what it draws (M19 plan §6 AC-K1, "never a DOM / visual order mismatch").
// Boxes are read in one frame with the body scrolled to its top: read one by one as Tab scrolls the body, a stop lower in
// the list can measure above the one before it, and the pair would be reported for the scroll rather than the layout.
import type { Page } from "@playwright/test";

/** Every consecutive pair of `testIds` (in Tab order) whose later member is drawn before the earlier one, and every pair
 *  of the panel's own regions (header, notice, body, footer, dock) drawn out of order. Empty when the order holds. */
export async function readingOrderBreaks(
  page: Page,
  testIds: readonly string[],
): Promise<string[]> {
  return page.evaluate((ids) => {
    const SLACK_PX = 1;
    const panel = document.querySelector('[data-testid="editor-panel"]');
    const body = document.querySelector('[data-testid="panel-body"]');
    if (!panel || !body) throw new Error("no open panel");
    body.scrollTop = 0;
    const regions = [...panel.children].filter(
      (region) => region.getBoundingClientRect().height > 0,
    );
    const breaks: string[] = [];
    regions.slice(1).forEach((region, index) => {
      const above = regions[index]?.getBoundingClientRect();
      if (
        above &&
        region.getBoundingClientRect().top < above.bottom - SLACK_PX
      ) {
        breaks.push(
          `region ${region.tagName} is drawn above the one before it`,
        );
      }
    });
    const stops = ids.flatMap((id) => {
      const element = panel.querySelector(`[data-testid="${id}"]`);
      if (!element) return [];
      const region = regions.findIndex((candidate) =>
        candidate.contains(element),
      );
      return [{ id, region, box: element.getBoundingClientRect() }];
    });
    stops.slice(1).forEach((stop, index) => {
      const previous = stops[index];
      if (!previous) return;
      if (stop.region !== previous.region) {
        if (stop.region < previous.region)
          breaks.push(`${previous.id} > ${stop.id}`);
        return;
      }
      const isBelow = stop.box.top >= previous.box.bottom - SLACK_PX;
      const middle = (previous.box.top + previous.box.bottom) / 2;
      const isSameLine =
        middle >= stop.box.top - SLACK_PX &&
        middle <= stop.box.bottom + SLACK_PX;
      const isToTheRight = stop.box.left >= previous.box.left - SLACK_PX;
      if (!isBelow && !(isSameLine && isToTheRight)) {
        breaks.push(`${previous.id} > ${stop.id}`);
      }
    });
    return breaks;
  }, testIds);
}
