import { beforeEach, describe, expect, it, vi } from "vitest";

import { LEMNARIA_ORGANIZATION_ID } from "../support/lemnaria-organization";
import { serveRequestsFrom } from "../support/request-world";
import {
  ACME,
  ACME_HOST,
} from "../lib/server/organization/directory-for-tests";

/**
 * The four `/[locale]/d/{id}…` pages resolve the request's organization once and hand it to the one owned load (R12,
 * A-18). A refused load renders the refusal screen alone, so nothing else of a page is reached.
 */
const loadOwnedDesign = vi.hoisted(() =>
  vi.fn<(organization: unknown, id: string) => Promise<unknown>>(() =>
    Promise.resolve({ kind: "refused", reason: "unavailable" }),
  ),
);

vi.mock("@/lib/server/load-owned-design", () => ({ loadOwnedDesign }));

const [
  { default: EditorPage },
  { default: ReviewPage },
  { default: ContactPage },
  { default: DonePage },
] = await Promise.all([
  import("@/app/[locale]/d/[id]/page"),
  import("@/app/[locale]/d/[id]/review/page"),
  import("@/app/[locale]/d/[id]/contact/page"),
  import("@/app/[locale]/d/[id]/done/page"),
]);

const DESIGN_ID = "V1StGXR8Z5jdHi6BmyT_a";
const PAGES = [
  ["editor", EditorPage],
  ["review", ReviewPage],
  ["contact", ContactPage],
  ["done", DonePage],
] as const;

beforeEach(() => {
  loadOwnedDesign.mockClear();
});

describe.each(PAGES)("the %s page", (_name, Page) => {
  function open(): Promise<unknown> {
    return Page({ params: Promise.resolve({ locale: "ro", id: DESIGN_ID }) });
  }

  it("asks the owned load under the organization of the host it was served on", async () => {
    serveRequestsFrom(ACME_HOST);

    await open();

    expect(loadOwnedDesign.mock.calls).toEqual([[ACME.id, DESIGN_ID]]);
  });

  it("asks under Lemnaria's organization when the request names no mapped host", async () => {
    await open();

    expect(loadOwnedDesign.mock.calls).toEqual([
      [LEMNARIA_ORGANIZATION_ID, DESIGN_ID],
    ]);
  });
});
