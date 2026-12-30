import { isRecord, readDeclared, UNREADABLE } from "../pricing/book-reading.js";

// Billing judges a copy of what it was handed, each member read once: a read runs the value's own code (a
// getter, a proxy trap), which may raise or answer differently the next time.

export type DeclaredFields<Field extends string> = Readonly<
  Partial<Record<Field, unknown>>
>;

/** A value that is not an object, and a field that raises when read, read as nothing. */
export function readFieldsOnce<Field extends string>(
  declared: unknown,
  fields: readonly Field[],
): DeclaredFields<Field> {
  const record = isReadableRecord(declared) ? declared : {};
  return Object.fromEntries(
    fields.map((field) => [field, readOrNothing(record, field)]),
  ) as DeclaredFields<Field>;
}

/** Copied by index, so a hole is an entry that reads as nothing and not one a sweep skips. */
export function readEntriesOnce(list: readonly unknown[]): readonly unknown[] {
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
  const read = readDeclared(record, field);
  return read === UNREADABLE ? undefined : read;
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
