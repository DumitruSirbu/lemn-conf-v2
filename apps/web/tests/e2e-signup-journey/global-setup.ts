import { readableBookOfOrganization } from "./support/book-prices";
import baseGlobalSetup from "../e2e-signup/global-setup";
import {
  LEMNARIA_ID,
  lemnariaPublishedVersionCount,
  removeWhatTheRunMadeOnLemnaria,
} from "./support/lemnaria-side";
import { forgetRunFiles } from "./support/run-files";

// The journey's setup and teardown are the sign-up run's (its own marker, organizations of id 3 and more, a content
// digest of organizations 1 and 2 before and after, 0 rows left, also after a failure), with two additions: before
// anything starts, Lemnaria must hold a published price book (a visitor's price on its side is read in step 5, and "no
// price" proves nothing); and after the last test, before organizations 1 and 2 are compared, the designs and counters
// the journey made on Lemnaria's side are removed by the ids and keys it recorded.

export default async function globalSetup(): Promise<() => Promise<void>> {
  const published = await lemnariaPublishedVersionCount();
  if (published === 0) {
    throw new Error(
      `signup journey: organization ${String(LEMNARIA_ID)} has no published price book on this database, so step 5 cannot read its price; nothing was started`,
    );
  }
  const isReadable =
    (await readableBookOfOrganization(LEMNARIA_ID)) !== undefined;
  console.log(
    `signup journey: Lemnaria holds ${String(published)} published price book versions; its active one ${
      isReadable
        ? "can be read"
        : "CANNOT be read, so its visitors are shown no price (step 5 says which it saw)"
    }`,
  );
  const baseTeardown = await baseGlobalSetup();

  return async () => {
    const failures: unknown[] = [];
    await attempt(async () => {
      const removal = await removeWhatTheRunMadeOnLemnaria();
      console.log(
        `signup journey: Lemnaria's side: ${String(removal.designsRecorded)} designs recorded, ` +
          `${String(removal.designsRemoved)} found and removed (left: ${String(removal.designsLeft)}), ` +
          `${String(removal.counterRowsRemoved)} counter rows removed`,
      );
      if (removal.designsLeft > 0) {
        throw new Error("designs of this run are left on Lemnaria's side");
      }
    }, failures);
    await attempt(baseTeardown, failures);
    if (failures.length > 0) {
      // The files stay: they name the rows a failed removal left.
      throw new AggregateError(failures, "signup journey: the teardown failed");
    }
    forgetRunFiles();
  };
}

async function attempt(
  step: () => Promise<void>,
  failures: unknown[],
): Promise<void> {
  try {
    await step();
  } catch (failure) {
    failures.push(failure);
  }
}
