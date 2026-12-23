import { describe, expect, it } from "vitest";

import { readSource } from "../server-source-support";

/**
 * M23 W2b S5, what the contact's ports may name. The deployment's recipient and identity reach a sender only inside the
 * addressing an organization's own identity resolved: no module of the contact path names the deployment's constants or
 * its inbox, and the one factory call is made in the module that turns the identity into ports.
 */
const MAIL_PORTS = "lib/server/contact/contact-mail-ports.ts";
const PRODUCTION_PORTS = "lib/server/contact/contact-production-ports.ts";
const withoutComments = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");

describe("the contact's ports module", () => {
  it("names no deployment constant, no inbox and no process.env, and builds a sender in one place", () => {
    const code = withoutComments(readSource(MAIL_PORTS));

    expect(code).not.toMatch(
      /DEPLOYMENT_|LEAD_NOTIFICATION_ADDRESS|process\.env/,
    );
    expect(code.match(/\bcreateMailSender\(/g)).toHaveLength(1);
  });

  it("is where the factory is called for the contact, and the production ports do not call it or read the origin themselves", () => {
    const code = withoutComments(readSource(PRODUCTION_PORTS));

    expect(code).not.toMatch(
      /createMailSender|DEPLOYMENT_|readPublicOrigin\(|LEAD_NOTIFICATION_ADDRESS/,
    );
  });

  it("reads the identity only inside the admission, after the every-request judgement, and in the whole-ports maker", () => {
    const code = withoutComments(readSource(PRODUCTION_PORTS));

    expect(code.match(/\breadMailIdentity\(/g)).toHaveLength(2);
    const admission = code.slice(
      code.indexOf("export async function admitContactRequest"),
    );
    expect(admission.indexOf("judge.everyRequest()")).toBeGreaterThan(-1);
    expect(admission.indexOf("judge.everyRequest()")).toBeLessThan(
      admission.indexOf("identityOfAdmittedRequest("),
    );
  });
});
