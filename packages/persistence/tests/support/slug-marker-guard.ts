/** A marker shorter than this is too likely to be a prefix of another suite's slug, or of the survivor's (ADR 0151). */
export const SHORTEST_SLUG_MARKER_LENGTH = 5;

/** `like` reads these as pattern syntax (`\` escapes), so a marker holding one would match organizations it does not name. */
const LIKE_PATTERN_CHARACTERS = /[%_\\]/;

/** A table named in a cleanup's `extraTables` is interpolated into `delete from …`, so it must be a plain identifier. */
const PLAIN_TABLE_IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

/** Throws unless `table` is a lowercase unquoted identifier: no schema, quote, space or statement can ride along. */
export function assertSafeTableIdentifier(table: string): void {
  if (!PLAIN_TABLE_IDENTIFIER.test(table)) {
    throw new Error(
      `Refusing the table ${JSON.stringify(table)}: a cleanup's extra table is a plain lowercase identifier, since it is written into a delete statement.`,
    );
  }
}

/**
 * Throws unless `slugMarker` is a plain prefix: five characters or more, and no `like` wildcard or backslash. Cleanup
 * deletes every organization whose slug starts with the marker, so an empty marker deletes every test organization and
 * `w9_` would also delete `w9x…`. Pure, so it runs before any query.
 */
export function assertSafeSlugMarker(slugMarker: string): void {
  if (slugMarker.length < SHORTEST_SLUG_MARKER_LENGTH) {
    throw new Error(
      `Refusing the slug marker ${JSON.stringify(slugMarker)}: a cleanup marker is at least ${String(SHORTEST_SLUG_MARKER_LENGTH)} characters.`,
    );
  }
  if (LIKE_PATTERN_CHARACTERS.test(slugMarker)) {
    throw new Error(
      `Refusing the slug marker ${JSON.stringify(slugMarker)}: it holds a like wildcard (% or _) or a backslash, which would match slugs it does not name.`,
    );
  }
}
