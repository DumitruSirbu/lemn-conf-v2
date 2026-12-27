import type { Design } from "@lemnaria/configurator-domain";

// "The same kitchen on two shops" is a claim about two documents, so it is checked on them: the documents are compared
// member by member, and a difference names the member's path and nothing of its value.

const NOT_PART_OF_THE_KITCHEN = new Set([
  "id",
  "createdAt",
  "updatedAt",
  "revision",
]);

/** Every member in which the two kitchens differ, bar the identity of the rows. */
export function pathsWhereKitchensDiffer(
  left: Design,
  right: Design,
): string[] {
  return differences(withoutIdentity(left), withoutIdentity(right), "design");
}

function withoutIdentity(design: Design): unknown {
  return Object.fromEntries(
    Object.entries(design).filter(([key]) => !NOT_PART_OF_THE_KITCHEN.has(key)),
  );
}

function differences(left: unknown, right: unknown, path: string): string[] {
  if (isRecord(left) && isRecord(right)) {
    return [...new Set([...Object.keys(left), ...Object.keys(right)])].flatMap(
      (key) => differences(left[key], right[key], `${path}.${key}`),
    );
  }
  if (
    Array.isArray(left) &&
    Array.isArray(right) &&
    left.length === right.length
  ) {
    return left.flatMap((item, at) =>
      differences(item, right[at], `${path}[${String(at)}]`),
    );
  }
  return JSON.stringify(left) === JSON.stringify(right) ? [] : [path];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
