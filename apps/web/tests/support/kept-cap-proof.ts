import { expect } from "vitest";

import { SESSION_COOKIE_NAME } from "@/lib/server/account/session-cookie";
import { limitExemptionOf } from "@/lib/server/rate-limit/limit-exemption";
import type { LimitPolicy } from "@/lib/server/rate-limit/limit-policy";

import { expectAWaitWithinTheWindowOf, limiterLedger } from "./account-world";
import { LEMNARIA_ORGANIZATION_ID } from "./lemnaria-organization";

/**
 * A cap that holds for everyone binds a caller who is exempt from the others. The proof seeds the ledger:
 * `limiterLedger.preload` starts the policy's bucket with hits already in it, so the figure is reached in two requests
 * and not in hundreds, and a refusal is the limiter's own judgement of a count past the figure.
 */
export interface KeptCap {
  readonly policy: LimitPolicy;
  /** One request by an exempt administrator, with everything else in the route's world already in place. */
  readonly send: () => Promise<Response>;
  /** The statuses a served request has. */
  readonly servedStatuses: readonly number[];
  /** Whether an answer is this route's refusal for a spent cap, so a route with a body of its own can say so. */
  readonly isRefusal: (answer: Response) => Promise<boolean>;
  /** What the route has stored, for a route whose served request stores something and whose refusal stores nothing. */
  readonly storedCount?: () => number;
}

/** The caller holds `rate-limit.exempt` for real: the same lookup the exempt routes make says exempt. */
export async function expectTheCallerIsExempt(cookie: string): Promise<void> {
  const value = cookie.slice(`${SESSION_COOKIE_NAME}=`.length);
  const readsCookie = {
    get: (name: string) =>
      name === SESSION_COOKIE_NAME ? { value } : undefined,
  };
  expect(await limitExemptionOf(LEMNARIA_ORGANIZATION_ID, readsCookie)).toBe(
    true,
  );
}

/** With `figure - 1` hits counted, the request that makes it the figure-th is served and the next is refused. */
export async function expectTheFigureThIsServedAndTheNextRefused(
  cap: KeptCap,
): Promise<void> {
  limiterLedger.preload(cap.policy.name, cap.policy.figure - 1);

  const atTheFigure = await cap.send();
  const pastTheFigure = await cap.send();

  expect(cap.servedStatuses).toContain(atTheFigure.status);
  expect(pastTheFigure.status).toBe(429);
  expect(await cap.isRefusal(pastTheFigure)).toBe(true);
  expectAWaitWithinTheWindowOf(pastTheFigure, cap.policy.name);
  expect(
    limiterLedger.counted.filter((name) => name === cap.policy.name),
  ).toHaveLength(2);
  if (cap.storedCount !== undefined) expect(cap.storedCount()).toBe(1);
}

/** With the figure counted, the first request is the figure-plus-first: refused, though the caller is exempt. */
export async function expectTheFirstRefusedWhenTheFigureIsSpent(
  cap: KeptCap,
): Promise<void> {
  limiterLedger.preload(cap.policy.name, cap.policy.figure);

  const answer = await cap.send();

  expect(answer.status).toBe(429);
  expect(await cap.isRefusal(answer)).toBe(true);
  if (cap.storedCount !== undefined) expect(cap.storedCount()).toBe(0);
}
