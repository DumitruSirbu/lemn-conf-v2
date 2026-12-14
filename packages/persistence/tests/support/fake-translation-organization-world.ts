import { nanoid } from "nanoid";

import {
  FakeTranslationStore,
  FakeTranslationTables,
} from "../../src/fake-translation-store.js";
import { newFakeDashboardWorld } from "./fake-dashboard-world.js";
import type { FakeDashboardWorld } from "./fake-dashboard-world.js";
import { FAKE_ORGANIZATION_A } from "./fake-organizations.js";
import { PLANTED_SEQUENCE_NUMBERS } from "./translation-planted-numbers.js";
import type { PlantedNumbers } from "./translation-planted-numbers.js";
import { documentsLabelled } from "./translation-cross-organization-contract.js";
import type { TranslationOrganizationWorld } from "./translation-cross-organization-contract.js";

/** What two worlds of one database share: the dashboard's sessions, the translation tables and the planted numbers. */
export interface FakeTranslationWorldParts {
  readonly dashboard?: FakeDashboardWorld;
  readonly tables?: FakeTranslationTables;
  readonly numbers?: PlantedNumbers;
}

/**
 * The translation fake of organization A with its own sessions, and `rival()` for organization B over the same tables.
 * Neither holds a version or a draft until a test plants or seeds one, as a test organization on Neon holds none.
 */
export function newFakeTranslationOrganizationWorld({
  dashboard = newFakeDashboardWorld(FAKE_ORGANIZATION_A),
  tables = new FakeTranslationTables(),
  numbers = PLANTED_SEQUENCE_NUMBERS.counter(),
}: FakeTranslationWorldParts = {}): TranslationOrganizationWorld & {
  readonly tables: FakeTranslationTables;
} {
  const { organizationId } = dashboard;
  const store = new FakeTranslationStore(organizationId, {
    sessions: dashboard.sessions,
    now: dashboard.database.now,
    tables,
  });
  return {
    ...dashboard,
    organizationId,
    store,
    tables,
    rival: () =>
      newFakeTranslationOrganizationWorld({
        dashboard: dashboard.secondOrganization(),
        tables,
        numbers,
      }),
    plantVersion(label) {
      const { texts, reviews } = documentsLabelled(label);
      const planted = {
        versionId: nanoid(),
        sequenceNumber: numbers.next(),
        texts,
        reviews,
      };
      tables.appendVersion({
        organizationId,
        ...planted,
        changeCount: 0,
        publishedAt: dashboard.database.now(),
        publishedByAccountId: undefined,
      });
      return Promise.resolve(planted);
    },
    auditEventsOf: (accountId) =>
      Promise.resolve(
        tables
          .rawAuditEvents()
          .filter((event) => event.actorAccountId === accountId)
          .map(({ action, detail }) => ({
            action,
            designId: undefined,
            detail,
          })),
      ),
    dispose: () => Promise.resolve(),
  };
}
