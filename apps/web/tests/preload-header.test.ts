// React names in the `Link` header the stylesheets it has found by the moment the headers leave, so one request asked
// twice can get two headers. The refusal of a design that exists would then differ, now and then, from that of an id that
// was never made; `qa-8d-review-door` compares the two over HTTP, but meets the difference in a few requests of a thousand.
import { describe, expect, it } from "vitest";

import nextConfig from "../next.config";

describe("the preload header", () => {
  it("is given no room by the configuration, so the time a render takes never shows in a response's headers", () => {
    expect(nextConfig.reactMaxHeadersLength).toBe(0);
  });
});
