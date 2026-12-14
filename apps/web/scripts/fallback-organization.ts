import {
  MigrationExecutionError,
  NeonOrganizationDirectory,
  isUnmappedHost,
  type OrganizationId,
} from "@lemnaria/persistence";

// The organization an owner-run command or a live test acts for: whichever one the directory names the fallback of
// unmapped hosts (Lemnaria's, until the platform has a second domain), asked of the database the command reached. It is
// read and never written down as a number, so a command can never be aimed at an organization the directory does not
// issue (ADR 0197 decision 6).

/** A name no organization is mapped to (`.invalid` is reserved), so the directory answers its fallback. */
const HOST_NAMING_NO_ORGANIZATION = "fallback.invalid";

/** The id of the fallback organization of the database at `connectionUrl`; a database with none is refused. */
export async function readFallbackOrganizationId(
  connectionUrl: string,
): Promise<OrganizationId> {
  const resolution = await new NeonOrganizationDirectory(
    connectionUrl,
  ).resolveHost(HOST_NAMING_NO_ORGANIZATION);
  if (isUnmappedHost(resolution)) {
    // A migration-family error, so the owner-run commands' failure report prints this text rather than a generic line.
    throw new MigrationExecutionError(
      "The organization directory names no fallback organization, so there is no organization to act for. " +
        "Nothing was read or written.",
    );
  }
  return resolution.id;
}
