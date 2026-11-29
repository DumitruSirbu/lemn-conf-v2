import { AsyncLocalStorage } from "node:async_hooks";

import { SESSION_COOKIE_NAME } from "@/lib/server/account/session-cookie";

import {
  OWNER_VISITOR_COOKIE_NAME,
  OWNER_VISITOR_VALUE,
} from "./owned-design-lookup";

// The cookies of the request a server render is serving, carried the way Next carries them: per async call chain, so two
// renders awaiting at the same moment each read their own. A module variable would let one request answer for another,
// which is the very leak a test of concurrent renders is looking for.

export interface RequestCookies {
  /** The session cookie's value, or `undefined` for a request that carries none. */
  readonly session: string | undefined;
  /** `false` for a request with no visitor cookie. Defaults to carrying one. */
  readonly hasVisitor?: boolean;
}

const requests = new AsyncLocalStorage<RequestCookies>();

/** Runs `serve` as one request carrying these cookies. */
export function asRequest<Answer>(
  cookies: RequestCookies,
  serve: () => Promise<Answer>,
): Promise<Answer> {
  return requests.run(cookies, serve);
}

/** The module `next/headers` is mocked with: `cookies()` answers the request the caller is running inside. */
export function requestCookiesModule() {
  return {
    cookies: () => {
      const request = requests.getStore() ?? { session: undefined };
      return Promise.resolve({
        get: (name: string) => {
          if (
            name === OWNER_VISITOR_COOKIE_NAME &&
            request.hasVisitor !== false
          ) {
            return { value: OWNER_VISITOR_VALUE };
          }
          if (name === SESSION_COOKIE_NAME && request.session !== undefined) {
            return { value: request.session };
          }
          return undefined;
        },
      });
    },
  };
}
