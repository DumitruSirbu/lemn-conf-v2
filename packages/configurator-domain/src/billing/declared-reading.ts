import { isRecord, readDeclared, UNREADABLE } from "../pricing/book-reading.js";

// Billing judges a copy of what it was handed, each own member read once: a read runs the value's own code (a
// getter, a proxy trap), which may raise or answer differently the next time. An inherited member is absent.

export type DeclaredFields<Field extends string> = Readonly<
  Partial<Record<Field, unknown>>
>;

/** A value that is not an object, and a field that is inherited or raises when read, read as nothing. */
export function readFieldsOnce<Field extends string>(
  declared: unknown,
  fields: readonly Field[],
): DeclaredFields<Field> {
  const record = isReadableRecord(declared) ? declared : {};
  return Object.fromEntries(
    fields.map((field) => [field, readOrNothing(record, field)]),
  ) as DeclaredFields<Field>;
}

/** `undefined` for what is not a list; a hole is an entry that reads as nothing, not one a sweep skips. */
export function readEntriesOnce(
  declared: unknown,
): readonly unknown[] | undefined {
  // A revoked proxy raises on the array test itself, and a proxy's `length` may raise.
  try {
    return Array.isArray(declared) ? copiedByIndex(declared) : undefined;
  } catch {
    return undefined;
  }
}

function copiedByIndex(list: readonly unknown[]): readonly unknown[] {
  const indexed = list as unknown as Record<string, unknown>;
  return Array.from({ length: list.length }, (_, index) =>
    readOrNothing(indexed, String(index)),
  );
}

// `UNREADABLE` is a symbol, and one reaching a rendered problem would raise there.
function readOrNothing(
  record: Record<string, unknown>,
  field: string,
): unknown {
  if (!isOwnField(record, field)) return undefined;
  const read = readDeclared(record, field);
  return read === UNREADABLE ? undefined : read;
}

function isOwnField(record: Record<string, unknown>, field: string): boolean {
  try {
    return Object.hasOwn(record, field);
  } catch {
    return false;
  }
}

// A revoked proxy raises on the array test itself.
function isReadableRecord(
  declared: unknown,
): declared is Record<string, unknown> {
  try {
    return isRecord(declared);
  } catch {
    return false;
  }
}
