import {
  FakeProvisioningDatabase,
  FakeProvisioningSignUpStore,
} from "@lemnaria/persistence";

let current = newWorld();

function newWorld() {
  // The clock is read at each call, so a test that fakes `Date` moves the database's clock with it.
  const database = new FakeProvisioningDatabase(() => Date.now());
  return { database, store: new FakeProvisioningSignUpStore(database) };
}

/** The sign-up table for the running test: a fresh fake for each test, so no test writes in a database and none sees
 *  another's rows. `signup-services.setup.ts` puts its store behind `getSignUpServices`. */
export function currentSignUpWorld() {
  return current;
}

export function freshSignUpWorld(): void {
  current = newWorld();
}
