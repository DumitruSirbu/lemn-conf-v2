import "server-only";

import type { NextResponse } from "next/server";

import { parseJsonObject } from "@/lib/server/account/account-request";
import { invalidRequestResponse } from "@/lib/server/account/account-responses";

export type Judged<Value> =
  | { readonly kind: "judged"; readonly value: Value }
  | { readonly kind: "refused"; readonly response: NextResponse };

/** The body is an object whose members are among the ones this route takes. Any other member, whatever its name, is a
 *  request this route does not read, and its name is not echoed. Each member is judged by the caller: an absent member is
 *  `undefined`. */
export function onlyMembersOf<Name extends string>(
  bodyText: string,
  names: readonly Name[],
): Judged<Readonly<Record<Name, unknown>>> {
  const body = parseJsonObject(bodyText);
  if (body === undefined) return refusedRequest();
  const allowed: readonly string[] = names;
  if (Object.keys(body).some((member) => !allowed.includes(member))) {
    return refusedRequest();
  }
  const value = Object.fromEntries(
    names.map((name) => [
      name,
      Object.hasOwn(body, name) ? body[name] : undefined,
    ]),
  ) as Record<Name, unknown>;
  return { kind: "judged", value };
}

/** A body that is not one the route reads: the generic `400`, which says nothing of what was wrong. */
export function refusedRequest(): Judged<never> {
  return { kind: "refused", response: invalidRequestResponse() };
}
