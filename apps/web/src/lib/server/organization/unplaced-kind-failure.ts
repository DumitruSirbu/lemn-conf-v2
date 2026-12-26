/**
 * What a route throws for an organization whose kind its switch does not name. The kind is typed, so only a value from
 * outside the union reaches it; the answer is the route's failure, never the path of any kind that was named.
 */
export function unplacedKindFailure(
  subject: string,
  organizationKind: never,
): Error {
  return new Error(
    `${subject} cannot place an organization of kind ${JSON.stringify(organizationKind)}.`,
  );
}
