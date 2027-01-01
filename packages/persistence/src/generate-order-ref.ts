import { nanoid } from "nanoid";

/** Mints a payment's order reference: random and 21 URL-safe characters, the shape `0066` checks. Never derived
 *  from the account, a counter or a clock. */
export function generateOrderRef(): string {
  return nanoid();
}
