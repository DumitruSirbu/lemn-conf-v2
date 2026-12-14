import "server-only";

import { OrganizationDirectoryError } from "@lemnaria/persistence";
import type { OrganizationDirectoryFailure } from "@lemnaria/persistence";

/** The one variable a misconfigured directory names: the application's connection. Its value is never read here. */
const CONNECTION_VARIABLE = "DATABASE_URL";

/**
 * What a job's line or answer says about why the directory could not list organizations: the failure's closed kind and,
 * for a misconfiguration, the variable that is wrong. Both are fixed text, so a log search finds a deployment's mistake
 * beside an outage, and nothing of an error's message, cause or the variable's value can be written.
 */
export interface DirectoryFailureFields {
  readonly directoryFailure?: OrganizationDirectoryFailure;
  readonly variable?: typeof CONNECTION_VARIABLE;
}

/** The fields for what a listing threw: none when it was not the directory's own failure, so such a line is unchanged. */
export function directoryFailureFieldsOf(
  failure: unknown,
): DirectoryFailureFields {
  if (!(failure instanceof OrganizationDirectoryError)) return {};
  return failure.failure === "misconfigured"
    ? { directoryFailure: failure.failure, variable: CONNECTION_VARIABLE }
    : { directoryFailure: failure.failure };
}

/** The fields a carrier holds and no `undefined` key, for an object that is written to a log as it is. */
export function presentDirectoryFailureFields({
  directoryFailure,
  variable,
}: DirectoryFailureFields): DirectoryFailureFields {
  return {
    ...(directoryFailure === undefined ? {} : { directoryFailure }),
    ...(variable === undefined ? {} : { variable }),
  };
}
