import { chisinauDayKey } from "@lemnaria/configurator-domain";
import type { OrganizationId } from "@lemnaria/persistence";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  VISIBLE_ASCII_KEY,
  isSendableMailMessage,
} from "@/lib/server/mail/mail-sender";
import {
  STAFF_CHANGE_DIGEST_KEY_PREFIX,
  staffChangeDigestKeyOf,
} from "@/lib/server/mail/staff-change-digest";

/**
 * M18 W5, QA (coordinator ruling: the digest's idempotency key is `staff-change-digest/<organization>/<day>`): the key
 * of one organization's day is never the key of another organization's day, nor the key the digest sent before the
 * organization was part of it, and it is always one a provider's header can carry.
 */

const dayKey = fc
  .integer({
    min: Date.UTC(1990, 0, 1),
    max: Date.UTC(2100, 0, 1),
  })
  .map((instantMs) => chisinauDayKey(instantMs));
const organization = fc
  .oneof(
    fc.integer({ min: 1, max: 1_000_000 }),
    fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }),
  )
  .map((id) => id as OrganizationId);

describe("the staff change digest's idempotency key", () => {
  it("is injective over (organization, day): two different pairs never share a key", () => {
    fc.assert(
      fc.property(
        organization,
        dayKey,
        organization,
        dayKey,
        (a, dayA, b, dayB) => {
          const sameKey =
            staffChangeDigestKeyOf(a, dayA) === staffChangeDigestKeyOf(b, dayB);
          expect(sameKey).toBe(a === b && dayA === dayB);
        },
      ),
      { numRuns: 500, seed: 18_005 },
    );
  });

  it("is never the key the digest used before it named an organization, which was the prefix and the day", () => {
    fc.assert(
      fc.property(organization, dayKey, dayKey, (id, day, otherDay) => {
        const key = staffChangeDigestKeyOf(id, day);

        expect(key).not.toBe(`${STAFF_CHANGE_DIGEST_KEY_PREFIX}${otherDay}`);
        expect(key.startsWith(STAFF_CHANGE_DIGEST_KEY_PREFIX)).toBe(true);
      }),
      { numRuns: 300, seed: 18_005 },
    );
  });

  it("is a key a mail message may carry, for the widest id a number holds", () => {
    fc.assert(
      fc.property(organization, dayKey, (id, day) => {
        const key = staffChangeDigestKeyOf(id, day);

        expect(VISIBLE_ASCII_KEY.test(key)).toBe(true);
        expect(
          isSendableMailMessage({ key, subject: "s", text: "t" } as never),
        ).toBe(true);
      }),
      { numRuns: 200, seed: 18_005 },
    );
  });
});
