import { isValidElement } from "react";

import { PriceBookProvider } from "@/price/price-book-provider";

/**
 * What a page answered, under the wrapper that tells it whether a price is shown. A test of what a page hands its client
 * reads the element inside; one that is not wrapped (a refusal's error page) is returned as it is.
 */
export function withoutPriceDisplay(page: unknown): unknown {
  if (!isValidElement<{ children: unknown }>(page)) return page;
  return page.type === PriceBookProvider ? page.props.children : page;
}
