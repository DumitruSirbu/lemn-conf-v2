import type { Page } from "@playwright/test";

import { E2E_CHALLENGE_TOKEN } from "../servers";

// The submit route asked from the page itself, with the body the form sends and the challenge token its double hands out:
// what the server answers to a request the form would have refused, or would have sent. Each call is one of the run's
// five submits.

export interface SubmitBody {
  readonly subdomain: string;
  readonly email: string;
  readonly companyName?: string;
  readonly turnstileToken?: string;
}

export interface SubmitAnswer {
  readonly status: number;
  readonly body: unknown;
}

export function postSubmission(
  page: Page,
  {
    subdomain,
    email,
    companyName = "Alta SRL",
    turnstileToken = E2E_CHALLENGE_TOKEN,
  }: SubmitBody,
): Promise<SubmitAnswer> {
  return page.evaluate(
    async (body) => {
      const response = await fetch("/api/signup/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...body,
          languages: ["ro"],
          defaultLanguage: "ro",
        }),
      });
      return {
        status: response.status,
        body: (await response.json()) as unknown,
      };
    },
    { subdomain, email, companyName, turnstileToken },
  );
}
