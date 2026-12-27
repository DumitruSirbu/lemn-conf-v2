// M21 W5 S3 (W5-3, the shop's notice): the notice is addressed to the organization's shop and never to the visitor, so a
// consumer organization's hidden price display does not reach it. A kitchen made in a consumer organization still arrives
// with its stored figure, its rows' amounts and its rounding note, because the notice builds the review with "shown" named
// explicitly. The notice is composed with the request world serving a consumer host, whose books and stores are in play.
import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  projectDesignForDisplay,
  DesignSchema,
} from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { describeReview } from "@/review/review-model";

import { serveRequestsAsConsumerOrganization } from "../../../support/request-world";
import { ro } from "../../../support/romanian-content";
import { readSource } from "../server-source-support";
import { forbidFetch, releaseFetch } from "./mail-test-support";
import { designRequest, noticeOf, QA_SNAPSHOT } from "./qa-8j-notice-support";

const notice = ro.leadNotice;

beforeEach(forbidFetch);
afterEach(releaseFetch);

function storedReviewOfTheNotice() {
  const design = DesignSchema.parse(JSON.parse(QA_SNAPSHOT.document));
  const review = describeReview({
    content: ro,
    design,
    pricing: { ok: true, priced: QA_SNAPSHOT.priced },
    groups: projectDesignForDisplay(
      design,
      buildKitchenLBodyCatalog(cabinetDepthMmOf(design)),
    ),
    display: "shown",
  });
  if (review.kind !== "available") throw new Error("expected a review");
  return review;
}

describe("a kitchen made in a consumer organization", () => {
  it("arrives at the shop with its stored figure, its rows' amounts and its rounding note", () => {
    serveRequestsAsConsumerOrganization();
    const review = storedReviewOfTheNotice();

    const lines = noticeOf(designRequest()).text.split("\n");

    expect(lines).toContain(
      notice.line(
        notice.labels.price,
        notice.figure(review.figure.label, review.figure.amountText),
      ),
    );
    expect(lines).toContain(review.disclaimer.rounding);
    for (const row of review.groups.flatMap((group) => group.rows)) {
      expect(lines).toContain(notice.line(row.label, row.amountText));
    }
  });

  it("is the same notice whichever organization served the request", () => {
    const asManufacturer = noticeOf(designRequest()).text;
    serveRequestsAsConsumerOrganization();

    expect(noticeOf(designRequest()).text).toBe(asManufacturer);
  });
});

describe("the notice's own source", () => {
  const source = readSource("lib/server/mail/lead-notification.ts");

  it("names the display `shown` where it builds the review, and no other source for it", () => {
    expect(source).toMatch(/display:\s*"shown"/u);
    expect(source).not.toMatch(
      /usePriceDisplay|resolveRequestOrganization|withActivePriceBook|display:\s*"hidden"/u,
    );
  });
});
