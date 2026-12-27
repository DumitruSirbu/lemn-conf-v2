import {
  FakeProvisioningDatabase,
  FakeProvisioningSignUpStore,
} from "@lemnaria/persistence";
import type {
  DirectoryNames,
  LiveNameDirectory,
  ProvisioningStore,
} from "@lemnaria/persistence";

/** The live directory of a test world: the slugs and hosts the test says are held, and nothing else. */
export class FakeLiveNames implements LiveNameDirectory {
  readonly slugs = new Set<string>();
  readonly hosts = new Set<string>();

  holdsSlugOrHost({ slug, host }: DirectoryNames): Promise<boolean> {
    return Promise.resolve(this.slugs.has(slug) || this.hosts.has(host));
  }
}

let current = newWorld();

function newWorld() {
  // The clock is read at each call, so a test that fakes `Date` moves the database's clock with it.
  const database = new FakeProvisioningDatabase(() => Date.now());
  return {
    database,
    store: new FakeProvisioningSignUpStore(database),
    liveNames: new FakeLiveNames(),
    /** The provisioning store of the test, which no test has until it brings one (`provisionWith`). */
    provisioning: undefined as ProvisioningStore | undefined,
  };
}

/** The sign-up table and the live directory for the running test: a fresh fake for each test, so no test reaches a
 *  database and none sees another's rows. `signup-services.setup.ts` puts them behind `getSignUpServices`. */
export function currentSignUpWorld() {
  return current;
}

export function freshSignUpWorld(): void {
  current = newWorld();
}

/** Gives the running test a provisioning store: the one `getSignUpServices().provisioning` then answers with. */
export function provisionWith(provisioning: ProvisioningStore): void {
  current.provisioning = provisioning;
}
