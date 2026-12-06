// Repaints the stored seeded kitchen in one finish on one material, from the document the API returned, and says what the
// saved document then wears. The colour is written at both levels (ADR 0099 Amendment B): a structural body follows
// `settings.finish` and ignores `placement.body.finish`, so one level alone leaves some bodies on the material's default.
import type { Finish } from "@lemnaria/configurator-domain";
import { expect, type Page } from "@playwright/test";

import type { SeededDesign } from "./seeded-design";

export interface StoredKitchenColour {
  readonly placements: number;
  readonly kitchenFinish: string;
  readonly finishes: string[];
}

export async function paintTheStoredKitchen(
  page: Page,
  stored: SeededDesign,
  wearing: { readonly materialTierId: string; readonly finish: Finish },
): Promise<void> {
  const result = await page.evaluate(
    async (target: {
      id: string;
      revision: string;
      materialTierId: string;
      finish: Finish;
    }) => {
      const loaded = await fetch(`/api/designs/${target.id}`);
      const { design } = (await loaded.json()) as {
        design: {
          settings?: Record<string, unknown>;
          placements: { body: Record<string, unknown> }[];
        };
      };
      const painted = {
        ...design,
        settings: {
          ...design.settings,
          materialTierId: target.materialTierId,
          finish: target.finish,
        },
        placements: design.placements.map((placement) => ({
          ...placement,
          body: { ...placement.body, finish: target.finish },
        })),
      };
      const saved = await fetch(`/api/designs/${target.id}`, {
        method: "PUT",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "x-expected-revision": target.revision,
        },
        body: JSON.stringify(painted),
      });
      return {
        status: saved.status,
        placements: painted.placements.length,
        kitchenFinish: JSON.stringify(painted.settings.finish),
        finishes: [
          ...new Set(
            painted.placements.map((placement) =>
              JSON.stringify(placement.body.finish),
            ),
          ),
        ],
      } satisfies { status: number } & StoredKitchenColour;
    },
    { ...stored, ...wearing },
  );

  expect(result.status).toBe(200);
  expect(result.placements).toBeGreaterThan(0);
  expect(result.kitchenFinish).toBe(JSON.stringify(wearing.finish));
  expect(result.finishes).toEqual([JSON.stringify(wearing.finish)]);
}
