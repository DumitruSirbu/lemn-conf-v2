/**
 * The opt-in that makes the loader read the files and never the database: unit, DOM and e2e runs set it, so a text a
 * test run finds published on a shared database cannot move a key-based assertion (ADR 0188 D3). Its own module with no
 * `server-only`, so `vitest.config.ts` and `playwright.config.ts` can name it.
 */
export const TRANSLATIONS_FILES_ONLY_FLAG = "LEMNARIA_TRANSLATIONS_FILES_ONLY";

/** Only this exact value opts in, so a stray `true`, `01` or ` 1` cannot read as "enabled". */
export const TRANSLATIONS_FILES_ONLY_ENABLED = "1";

/** An environment as `process.env` is, or a test's literal; `isFilesOnlyMode` reads two names of it and nothing else. */
export type FilesOnlyEnvironment = Readonly<Record<string, string | undefined>>;

/** The two values Vercel gives a deployment that serves customers. */
const DEPLOYMENT_ENVIRONMENTS: readonly string[] = ["preview", "production"];

/**
 * Whether the loader serves the files without asking the database. **A deployment is never switched to it**: the flag is
 * ignored whenever `VERCEL_ENV` is `preview` or `production`. The veto names those two values rather than testing that
 * the variable is present, because `vercel env pull` can write `VERCEL_ENV=development` into a developer's file, and a
 * developer's machine is where the flag is meant to work.
 */
export function isFilesOnlyMode(environment: FilesOnlyEnvironment): boolean {
  const isFlagged =
    environment[TRANSLATIONS_FILES_ONLY_FLAG] ===
    TRANSLATIONS_FILES_ONLY_ENABLED;
  const isDeployment = DEPLOYMENT_ENVIRONMENTS.includes(
    environment.VERCEL_ENV ?? "",
  );
  return isFlagged && !isDeployment;
}
