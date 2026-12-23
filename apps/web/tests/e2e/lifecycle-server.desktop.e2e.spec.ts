// The lifecycle of an item against the server, at desktop 1440 x 900. The scenarios are in the support module, which the
// phone line runs too.
import { describeLifecycleAgainstTheServer } from "./support/lifecycle-server-spec";
import { LIFECYCLE_DESKTOP_SERVER_PORT } from "./support/production-policy-server";

describeLifecycleAgainstTheServer({
  width: 1440,
  height: 900,
  label: "1440",
  serverPort: LIFECYCLE_DESKTOP_SERVER_PORT,
});
