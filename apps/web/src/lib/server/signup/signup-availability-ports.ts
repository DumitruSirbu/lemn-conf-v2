import "server-only";

import type { SignUpAvailabilityPorts } from "@/lib/server/organization/signup-availability";
import { reportAvailabilityUnanswerable } from "@/lib/server/signup/signup-log";
import { getSignUpServices } from "@/lib/server/signup/signup-services";

/**
 * The ports `judgeSignUpAvailability` asks, over the sign-up services, for both routes that ask it (the availability
 * route and the submit's second look at the name). Each port reads its service inside its own question, so a service
 * that cannot be made is that question's failure and the answer is `unanswerable`, never `available`; a question that
 * fails is written down by `reportAvailabilityUnanswerable`.
 */
export function portsOfTheServices(): SignUpAvailabilityPorts {
  return {
    signUps: {
      isNameHeld: (slug) => getSignUpServices().signUps.isNameHeld(slug),
    },
    directory: {
      holdsSlugOrHost: (names) =>
        getSignUpServices().liveNames.holdsSlugOrHost(names),
    },
    onUnanswerable: (failures) => {
      failures.forEach(reportAvailabilityUnanswerable);
    },
  };
}
