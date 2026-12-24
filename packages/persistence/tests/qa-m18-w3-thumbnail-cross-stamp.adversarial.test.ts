import { describeCrossStampedThumbnails } from "./support/qa-m18-w3-cross-stamp-contract.js";
import { newFakeThumbnailWorld } from "./support/fake-thumbnail-world.js";

describeCrossStampedThumbnails(
  "FakeDesignThumbnailStore",
  () => Promise.resolve(newFakeThumbnailWorld()),
  "is-kept",
);
