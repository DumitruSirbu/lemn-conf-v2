import {
  TranslationStoreError,
  type NewestTranslationVersion,
  type OrganizationId,
} from "@lemnaria/persistence";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  createEffectiveMessagesLoaders,
  DEFAULT_OVERLAY_TIMINGS,
  type DeployedMessages,
  type EffectiveMessagesDependencies,
  type OverlayFallbackLine,
} from "@/lib/server/translations/effective-messages";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";

// M18 W6b-12 as a model over a random history instead of the plan's four examples: three organizations whose stores all
// number their versions alike (so a version id collides across them by construction) are asked for their catalogue in a
// random order, with random failures, version moves and time between requests. Four properties must hold of the whole
// history, and none of them depends on how the loader keeps its state:
//
//  1. whatever an organization is served is its own overlay or the files, never another organization's;
//  2. an organization's store is read only by that organization's own requests;
//  3. every fallback line names the organization whose request wrote it;
//  4. non-interference: what an organization is served, its store is asked and its lines say are the same whether or not
//     the other organizations took part in the history at all (so no back-off, memo or throttle is shared).

const ORGANIZATIONS = [3, 4, 5] as unknown as readonly [
  OrganizationId,
  OrganizationId,
  OrganizationId,
];
const VERSION_IDS = [
  "translationVersion001",
  "translationVersion002",
  "translationVersion003",
] as const;

type Failure = "none" | "newest" | "texts";

interface Step {
  readonly organization: OrganizationId;
  readonly versionIndex: 0 | 1 | 2;
  readonly failure: Failure;
  /** Milliseconds since the previous step: inside the back-off, past it, and past the log throttle. */
  readonly gapMs: 0 | 10 | 5_001 | 61_000;
}

const anyStep: fc.Arbitrary<Step> = fc.record({
  organization: fc.constantFrom(...ORGANIZATIONS),
  versionIndex: fc.constantFrom(0 as const, 1 as const, 2 as const),
  failure: fc.constantFrom<Failure>("none", "none", "none", "newest", "texts"),
  gapMs: fc.constantFrom(
    0 as const,
    10 as const,
    5_001 as const,
    61_000 as const,
  ),
});

interface Observation {
  readonly stepIndex: number;
  readonly brand: string;
  readonly lines: readonly OverlayFallbackLine[];
  readonly storeCalls: readonly string[];
}

const labelOf = (organization: OrganizationId, versionId: string) =>
  `Published ${String(organization)}:${versionId}`;

const textsOf = (organization: OrganizationId, versionId: string) => ({
  ro: {
    brand: { text: labelOf(organization, versionId), base: roMessages.brand },
  },
});

async function runHistory(
  steps: readonly (Step & { readonly index: number; readonly at: number })[],
): Promise<Observation[]> {
  let nowMs = 1_000_000;
  const current = new Map<OrganizationId, Step>();
  const calls: string[] = [];
  const lines: OverlayFallbackLine[] = [];
  const resets: (() => void)[] = [];

  const dependenciesOf = (
    organization: OrganizationId,
  ): EffectiveMessagesDependencies => ({
    store: () => ({
      readNewestVersionId: (): Promise<NewestTranslationVersion> => {
        calls.push(`${String(organization)}:newest`);
        const step = current.get(organization);
        if (step === undefined || step.failure === "newest") {
          return Promise.reject(
            new TranslationStoreError(
              "read the newest translation version",
              "database",
            ),
          );
        }
        return Promise.resolve({
          versionId: VERSION_IDS[step.versionIndex],
          sequenceNumber: step.versionIndex + 1,
        });
      },
      readTexts: (versionId: string) => {
        calls.push(`${String(organization)}:texts:${versionId}`);
        if (current.get(organization)?.failure === "texts") {
          return Promise.reject(
            new TranslationStoreError(
              "read the texts of a translation version",
              "database",
            ),
          );
        }
        return Promise.resolve({
          kind: "found" as const,
          texts: textsOf(organization, versionId),
        });
      },
    }),
    environment: () => ({}),
    deployedMessages: (locale) =>
      Promise.resolve(
        locale === "ro" ? roMessages : (ruMessages as DeployedMessages),
      ),
    now: () => nowMs,
    createdRows: () => Promise.resolve({ bookVersionId: "book-1", rows: [] }),
    writeLine: (line) => lines.push(line),
    requestScoped: <T>(compute: () => Promise<T>) => {
      let held: Promise<unknown> | undefined;
      resets.push(() => {
        held = undefined;
      });
      return () => (held ??= compute()) as Promise<T>;
    },
    timings: DEFAULT_OVERLAY_TIMINGS,
  });
  const loaderOf = createEffectiveMessagesLoaders(dependenciesOf);

  const observed: Observation[] = [];
  for (const step of steps) {
    for (const reset of resets) reset();
    nowMs = 1_000_000 + step.at;
    current.set(step.organization, step);
    calls.length = 0;
    lines.length = 0;
    const messages = await loaderOf(step.organization).load("ro");
    observed.push({
      stepIndex: step.index,
      brand: messages.brand,
      lines: [...lines],
      storeCalls: [...calls],
    });
  }
  return observed;
}

function withTimeline(steps: readonly Step[]) {
  let at = 0;
  return steps.map((step, index) => {
    at += step.gapMs;
    return { ...step, index, at };
  });
}

describe("each organization's overlay over a random history of three", () => {
  it("serves only its own overlay or the files, reads only its own store, and names only itself in a line", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(anyStep, { maxLength: 30 }), async (steps) => {
        const timeline = withTimeline(steps);
        const observed = await runHistory(timeline);
        const failedBefore = new Set<OrganizationId>();

        for (const [position, observation] of observed.entries()) {
          const step = timeline[position];
          if (step === undefined) throw new Error("no step");
          const ownPrefix = `Published ${String(step.organization)}:`;

          expect(
            observation.brand === (roMessages.brand as string) ||
              observation.brand.startsWith(ownPrefix),
          ).toBe(true);
          expect(
            observation.storeCalls.every((call) =>
              call.startsWith(`${String(step.organization)}:`),
            ),
          ).toBe(true);
          expect(
            observation.lines.every(
              (line) => line.organizationId === step.organization,
            ),
          ).toBe(true);
          if (step.failure === "none" && !failedBefore.has(step.organization)) {
            expect(observation.brand).toBe(
              labelOf(step.organization, VERSION_IDS[step.versionIndex]),
            );
          }
          if (step.failure !== "none") failedBefore.add(step.organization);
        }
      }),
      { seed: 20261215, numRuns: 120 },
    );
  });

  it("is served, asked and reported exactly as if the other organizations had never taken part", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(anyStep, { maxLength: 30 }),
        fc.constantFrom(...ORGANIZATIONS),
        async (steps, alone) => {
          const timeline = withTimeline(steps);
          const together = (await runHistory(timeline)).filter(
            (observation) =>
              timeline[observation.stepIndex]?.organization === alone,
          );
          const apart = await runHistory(
            timeline.filter((step) => step.organization === alone),
          );

          expect(together).toEqual(apart);
        },
      ),
      { seed: 20261216, numRuns: 120 },
    );
  });

  it("the history runner gives two organizations on one version id each its own label (the checks above can tell them apart)", async () => {
    const timeline = withTimeline([
      {
        organization: ORGANIZATIONS[0],
        versionIndex: 1,
        failure: "none",
        gapMs: 0,
      },
      {
        organization: ORGANIZATIONS[1],
        versionIndex: 1,
        failure: "none",
        gapMs: 10,
      },
    ]);

    const observed = await runHistory(timeline);

    expect(observed.map(({ brand }) => brand)).toEqual([
      labelOf(ORGANIZATIONS[0], VERSION_IDS[1]),
      labelOf(ORGANIZATIONS[1], VERSION_IDS[1]),
    ]);
  });
});
