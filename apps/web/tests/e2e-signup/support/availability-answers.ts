import type { Page } from "@playwright/test";

import { signUpCopy } from "./copy";
import { ownerQuery } from "./owner-database";

// The availability route asked from the page itself, as the form asks it (same origin, so the browser sends what the
// route's cross-site check reads), and the sentence the form tells for each answer.

export interface AvailabilityAnswer {
  readonly status: number;
  readonly body: unknown;
}

export function askAvailability(
  page: Page,
  subdomain: unknown,
): Promise<AvailabilityAnswer> {
  return page.evaluate(async (name) => {
    const response = await fetch("/api/signup/availability", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ subdomain: name }),
    });
    return {
      status: response.status,
      body: (await response.json()) as unknown,
    };
  }, subdomain);
}

export const availabilitySentence = {
  available: signUpCopy.availability.available ?? "",
  taken: signUpCopy.availability.taken ?? "",
  reserved: signUpCopy.availability.reserved ?? "",
} as const;

/** Whether the owner sees a sign-up row (held or consumed) for a slug: what makes a name taken. */
export async function ownerHoldsName(slug: string): Promise<boolean> {
  const rows = await ownerQuery(
    "select 1 as held from organization_signups where slug = $1::text",
    [slug],
  );
  return rows.length > 0;
}
