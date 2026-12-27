// Playwright's failure output quotes what a call was given: `goto` its address, `fill` its value, `toContain` both
// sides. A sign-up link holds a token and the confirmation a password, and neither may reach the output of a run, so a
// call that is handed one runs through `withoutSecrets`, which fails with the same message minus every secret and
// minus the stack that quoted it.

const REDACTED = "[redacted]";

export function scrubbed(text: string, secrets: readonly string[]): string {
  return secrets
    .filter((secret) => secret !== "")
    .reduce((safe, secret) => safe.split(secret).join(REDACTED), text);
}

export async function withoutSecrets<Result>(
  secrets: readonly string[],
  work: () => Promise<Result>,
): Promise<Result> {
  try {
    return await work();
  } catch (failure) {
    throw cleanFailureOf(failure, secrets);
  }
}

function cleanFailureOf(failure: unknown, secrets: readonly string[]): Error {
  const original =
    failure instanceof Error ? failure : new Error(String(failure));
  const clean = new Error(scrubbed(original.message, secrets));
  clean.name = original.name;
  clean.stack = `${clean.name}: ${clean.message}`;
  return clean;
}
