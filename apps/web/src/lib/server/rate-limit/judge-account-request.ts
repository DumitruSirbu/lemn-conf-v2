import "server-only";

import type { OrganizationId } from "@lemnaria/persistence";

import {
  reportAccountEvent,
  type AccountEvent,
} from "@/lib/server/account/account-log";
import {
  subjectOfAccountId,
  subjectOfAddress,
  type BucketSubject,
} from "@/lib/server/rate-limit/bucket-subject";
import {
  judgeStepsInSequence,
  RATE_LIMIT_DEADLINE_MS,
  type PolicyStep,
  type WriteJudgement,
} from "@/lib/server/rate-limit/enforce-rate-limit";
import {
  blockBucketRequestFor,
  blockStep,
  subjectStep,
  type BlockBucketRequest,
} from "@/lib/server/rate-limit/judge-block-bucket";
import {
  NO_POLICY,
  policyNameOf,
  type PolicyPurpose,
} from "@/lib/server/rate-limit/limit-policy";
import type { HeaderReader } from "@/lib/server/rate-limit/network-source";

/** What a route is limited for at the block stage (M8B plan section 5, common order step 4): the purposes whose first
 *  bucket counts the network. `confirm-email`, `password-reset-complete`, `email-change-confirm` and
 *  `email-change-revert` count in one bucket, since the plan bounds the cost of using a mailed link together, and have
 *  no other stage. `kitchen-duplicate` counts the mint's own per-network bucket (a copy is a mint, ADR 0147's intent)
 *  and is followed by the account's copy bucket at the subject stage. */
export type AccountBlockPurpose =
  | "register"
  | "login"
  | "password-reset-request"
  | "confirm-email"
  | "password-reset-complete"
  | "email-change-confirm"
  | "email-change-revert"
  | "kitchen-duplicate";

/** The purposes that count an address's buckets at the subject stage. `mail` is one mail bucket for a route that sends
 *  a mail the flow's own subject stage did not already count: the confirmation link a login resends to an unconfirmed
 *  account (its own resend bucket, counted only inside the job that runs after the response). The "password changed"
 *  notice a completed reset sends counts no bucket (ADR 0172 Amendment B, item 2): a completed reset earns it. */
export type AddressedPurpose =
  | "register"
  | "login"
  | "password-reset-request"
  | "email-change-mail"
  | "mail";

export interface AccountBlockAsk {
  readonly organization: OrganizationId;
  readonly purpose: AccountBlockPurpose;
  readonly headers: HeaderReader;
}

/** The purposes an account's own id is counted for: its claims, its password checks, its profile saves, the mail its
 *  e-mail changes ask for, its data exports, the changes it makes to a kitchen and the checkouts it starts. A rename, a
 *  hide and a delete are counted in the saves' bucket (`save-by-account`); a copy has a bucket of its own. */
export type AccountKeyedPurpose =
  | "claim"
  | "password-check"
  | "profile"
  | "email-change"
  | "export"
  | "kitchen-rename"
  | "kitchen-duplicate"
  | "kitchen-hide"
  | "kitchen-delete"
  | "payment-checkout"
  | "staff-kitchens-list"
  | "staff-kitchen-open"
  | "staff-audit-page"
  | "staff-price-usage"
  | "staff-presets-list"
  | "staff-preset-image"
  | "staff-preset-visibility"
  | "staff-preset-move"
  | "staff-preset-update"
  | "staff-preset-working-copy"
  | "staff-preset-delete"
  | "staff-preset-from-kitchen"
  | "staff-translations-read"
  | "staff-translation-draft"
  | "staff-translation-publish"
  | "staff-translation-restore"
  | "staff-translation-preview";

/**
 * What the subject stage is judged from, keyed by purpose so that the text a purpose counts cannot be left out: an
 * address's purposes require the address in its counted form, and an account's purposes require the account's id.
 * There is no request without its subject.
 */
export type AccountSubjectAsk =
  | {
      readonly organization: OrganizationId;
      readonly purpose: AddressedPurpose;
      readonly headers: HeaderReader;
      readonly address: string;
    }
  | {
      readonly organization: OrganizationId;
      readonly purpose: AccountKeyedPurpose;
      readonly headers: HeaderReader;
      readonly accountId: string;
      /** The log event that names the flow; the purpose's own when absent (`password-check` is `password-change`). */
      readonly event?: AccountEvent;
    };

/** The buckets one stage of one flow counts, in the order they are asked, and the log event that names the flow. */
interface StagePlan {
  readonly event: AccountEvent;
  readonly buckets: readonly PolicyPurpose[];
}

const BLOCK_PLAN_OF_PURPOSE: Readonly<Record<AccountBlockPurpose, StagePlan>> =
  {
    register: {
      event: "register",
      buckets: [
        "account-register-by-block-hour",
        "account-register-by-block-day",
      ],
    },
    login: { event: "login", buckets: ["account-login-by-block"] },
    "password-reset-request": {
      event: "password-reset-request",
      buckets: ["account-reset-request-by-block"],
    },
    "confirm-email": {
      event: "confirm-email",
      buckets: ["account-token-complete-by-block"],
    },
    "password-reset-complete": {
      event: "password-reset-complete",
      buckets: ["account-token-complete-by-block"],
    },
    "email-change-confirm": {
      event: "email-change-confirm",
      buckets: ["account-token-complete-by-block"],
    },
    "email-change-revert": {
      event: "email-change-revert",
      buckets: ["account-token-complete-by-block"],
    },
    "kitchen-duplicate": { event: "kitchen-duplicate", buckets: ["mint"] },
  };

const SUBJECT_PLAN_OF_PURPOSE: Readonly<
  Record<AccountSubjectAsk["purpose"], StagePlan>
> = {
  register: {
    event: "register",
    buckets: ["account-register-mail-by-address"],
  },
  login: {
    event: "login",
    buckets: [
      "account-login-by-address-quarter-hour",
      "account-login-by-address-day",
    ],
  },
  "password-reset-request": {
    event: "password-reset-request",
    buckets: ["account-reset-mail-by-address"],
  },
  "email-change-mail": {
    event: "email-change",
    buckets: ["account-email-change-mail-by-address"],
  },
  mail: { event: "mail", buckets: ["account-login-resend-by-address"] },
  claim: { event: "claim", buckets: ["account-claim-by-account"] },
  "password-check": {
    event: "password-change",
    buckets: [
      "account-password-check-by-account-hour",
      "account-password-check-by-account-day",
    ],
  },
  profile: { event: "profile", buckets: ["account-profile-by-account"] },
  "email-change": {
    event: "email-change",
    buckets: ["account-email-change-by-account"],
  },
  export: { event: "export", buckets: ["account-export-by-account"] },
  "kitchen-rename": { event: "kitchen-rename", buckets: ["save-by-account"] },
  "kitchen-duplicate": {
    event: "kitchen-duplicate",
    buckets: ["duplicate-by-account"],
  },
  "kitchen-hide": { event: "kitchen-hide", buckets: ["save-by-account"] },
  "kitchen-delete": { event: "kitchen-delete", buckets: ["save-by-account"] },
  "payment-checkout": {
    event: "payment-checkout",
    buckets: ["payment-checkout-by-account"],
  },
  "staff-kitchens-list": {
    event: "staff-kitchens",
    buckets: ["staff-kitchens-list-by-account"],
  },
  "staff-kitchen-open": {
    event: "staff-kitchen",
    buckets: ["staff-kitchen-open-by-account"],
  },
  "staff-audit-page": {
    event: "staff-audit",
    buckets: ["staff-audit-page-by-account"],
  },
  "staff-price-usage": {
    event: "staff-price-usage",
    buckets: ["staff-price-usage-by-account"],
  },
  "staff-presets-list": {
    event: "staff-presets",
    buckets: ["staff-presets-list-by-account"],
  },
  "staff-preset-image": {
    event: "staff-preset-image",
    buckets: ["staff-preset-image-by-account"],
  },
  "staff-preset-visibility": {
    event: "staff-preset-visibility",
    buckets: ["staff-preset-visibility-by-account"],
  },
  "staff-preset-move": {
    event: "staff-preset-move",
    buckets: ["staff-preset-move-by-account"],
  },
  "staff-preset-update": {
    event: "staff-preset-update",
    buckets: ["staff-preset-update-by-account"],
  },
  "staff-preset-working-copy": {
    event: "staff-preset-working-copy",
    buckets: ["staff-preset-working-copy-by-account"],
  },
  "staff-preset-delete": {
    event: "staff-preset-delete",
    buckets: [
      "staff-preset-delete-by-account-day",
      "staff-preset-delete-by-account",
    ],
  },
  "staff-preset-from-kitchen": {
    event: "staff-preset-from-kitchen",
    buckets: ["staff-preset-from-kitchen-by-account"],
  },
  "staff-translations-read": {
    event: "staff-translations",
    buckets: ["staff-translations-read-by-account"],
  },
  "staff-translation-draft": {
    event: "staff-translation-draft",
    buckets: ["staff-translation-draft-by-account"],
  },
  "staff-translation-publish": {
    event: "staff-translation-publish",
    buckets: ["staff-translation-publish-by-account"],
  },
  "staff-translation-restore": {
    event: "staff-translation-restore",
    buckets: ["staff-translation-restore-by-account"],
  },
  "staff-translation-preview": {
    event: "staff-translation-preview",
    buckets: ["staff-translation-preview-by-account"],
  },
};

const UNJUDGED: WriteJudgement = Object.freeze({
  decision: Object.freeze({
    kind: "unavailable",
    cause: "judgement-failed",
  }),
  policy: NO_POLICY,
});

/**
 * The block stage, asked at step 4 of the common order, **before** Turnstile: the network's buckets alone, in one
 * sequence. A refusal here counts no row for an address, since the subject stage is never reached. A write fails
 * closed: whatever cannot be judged, a throw while the steps are made included, is unavailable, and so no account
 * write goes on. A refusal and an unavailability are written down through `account-log.ts`, by event, outcome and
 * policy name alone. The answer is the judgement itself; the route owns its words. A purpose outside the list, which
 * only a cast reaches, is unavailable and unreported, since the line has no event to name it by.
 */
export async function judgeAccountBlock({
  organization,
  purpose,
  headers,
}: AccountBlockAsk): Promise<WriteJudgement> {
  if (!Object.hasOwn(BLOCK_PLAN_OF_PURPOSE, purpose)) return UNJUDGED;
  const plan = BLOCK_PLAN_OF_PURPOSE[purpose];
  return judgeStage({ organization, event: plan.event }, () => {
    const requestFor = requestMakerFor(organization, headers);
    return plan.buckets.map((bucket) => blockStep(requestFor(bucket)));
  });
}

/**
 * The subject stage, asked at step 7, **after** Turnstile and input validation and before any account lookup: the
 * address's or the account's buckets, in one sequence, every one counted for every valid request so a refusal reads
 * the same for every address. It counts nothing the block stage counted, and a route calls it for a purpose once. Fails
 * closed and reports exactly as `judgeAccountBlock` does; a subject text that its constructor refuses is a judgement
 * that failed.
 */
export async function judgeAccountSubject(
  ask: AccountSubjectAsk,
): Promise<WriteJudgement> {
  if (!Object.hasOwn(SUBJECT_PLAN_OF_PURPOSE, ask.purpose)) return UNJUDGED;
  const plan = SUBJECT_PLAN_OF_PURPOSE[ask.purpose];
  const makeSubject = subjectMakerOf(ask);
  return judgeStage(
    { organization: ask.organization, event: eventOf(ask, plan) },
    () => {
      const requestFor = requestMakerFor(ask.organization, ask.headers);
      return plan.buckets.map((bucket) =>
        subjectStep(requestFor(bucket), makeSubject),
      );
    },
  );
}

function eventOf(ask: AccountSubjectAsk, plan: StagePlan): AccountEvent {
  return "accountId" in ask ? (ask.event ?? plan.event) : plan.event;
}

/** The subject is made through its constructor only when a step is asked, so a text it refuses is a failed judgement.
 */
function subjectMakerOf(ask: AccountSubjectAsk): () => BucketSubject {
  if ("accountId" in ask) {
    const { accountId } = ask;
    return () => subjectOfAccountId(accountId);
  }
  const { address } = ask;
  return () => subjectOfAddress(address);
}

/** Where a stage's verdict is written down: the organization it was judged for, and the stage's event. */
interface StageScope {
  readonly organization: OrganizationId;
  readonly event: AccountEvent;
}

async function judgeStage(
  scope: StageScope,
  makeSteps: () => PolicyStep[],
): Promise<WriteJudgement> {
  const judgement = await judgementOf(makeSteps);
  reportJudgement(scope, judgement);
  return judgement;
}

async function judgementOf(
  makeSteps: () => PolicyStep[],
): Promise<WriteJudgement> {
  try {
    return await judgeStepsInSequence(makeSteps());
  } catch {
    return UNJUDGED;
  }
}

/** One instant and one environment for every step, so a request judged across a window's turn tells one wait. */
function requestMakerFor(
  organization: OrganizationId,
  headers: HeaderReader,
): (purpose: PolicyPurpose) => BlockBucketRequest {
  const environment = process.env;
  const instant = new Date();
  return (purpose) =>
    blockBucketRequestFor({
      organization,
      environment,
      headers,
      purpose,
      deadlineMs: RATE_LIMIT_DEADLINE_MS,
      instant,
    });
}

function reportJudgement(
  { organization, event }: StageScope,
  { decision, policy }: WriteJudgement,
): void {
  if (decision.kind === "refuse") {
    reportAccountEvent({
      organizationId: organization,
      event,
      outcome: "limited",
      policy: policyNameOf(policy),
    });
  } else if (decision.kind === "unavailable") {
    reportAccountEvent({
      organizationId: organization,
      event,
      outcome: "unavailable",
    });
  }
}
