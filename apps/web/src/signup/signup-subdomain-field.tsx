"use client";

import {
  SUBDOMAIN_MAX_LENGTH,
  SUBDOMAIN_MIN_LENGTH,
} from "@lemnaria/configurator-domain";
import { useId, type RefObject } from "react";

import accountStyles from "@/account/account.module.css";
import { InlineRefusal } from "@/account/account-form-parts";
import { useSignUpCopy } from "@/i18n/use-content";

import {
  availabilityTextOf,
  statusShownFor,
  toneOfStatus,
} from "./signup-availability-state";
import styles from "./signup-form.module.css";
import type { SignUp } from "./use-sign-up";
import { useRefusalText } from "./use-refusal-text";

/**
 * The address the configurator will have: what is typed, the apex after it, then a status line whose place is reserved
 * (so the answer moves nothing) and which a screen reader is told of politely.
 */
export function SubdomainField({
  signUp,
  inputRef,
  tenantApex,
}: {
  readonly signUp: SignUp;
  readonly inputRef: RefObject<HTMLInputElement | null>;
  readonly tenantApex: string;
}) {
  const copy = useSignUpCopy();
  const error = useRefusalText(signUp, "subdomain");
  const inputId = useId();
  const errorId = useId();
  const statusId = useId();
  const hintId = useId();
  const { values, availability } = signUp;
  // One slot under the input: the hint stands until there is a status or a refusal, which takes its place. The status
  // line stays mounted (a live region must) and says nothing while a refusal speaks, so no sentence is said twice.
  const status =
    error === undefined
      ? statusShownFor(availability.shown, values.subdomain)
      : undefined;
  const isHintReplaced = error !== undefined || status !== undefined;
  const described = [error === undefined ? "" : errorId, statusId, hintId]
    .filter((id) => id !== "")
    .join(" ");
  return (
    <div className={accountStyles.field} data-invalid={error !== undefined}>
      <div className={accountStyles.labelRow}>
        <label className={accountStyles.label} htmlFor={inputId}>
          {copy.subdomain.label}
        </label>
      </div>
      <div className={accountStyles.control}>
        <input
          ref={inputRef}
          id={inputId}
          className={accountStyles.input}
          name="subdomain"
          type="text"
          inputMode="url"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={values.subdomain}
          aria-invalid={error === undefined ? undefined : true}
          aria-describedby={described}
          onChange={(event) => {
            signUp.editSubdomain(event.target.value);
          }}
          onBlur={availability.noteLeft}
        />
        <span className={styles.suffix}>{`.${tenantApex}`}</span>
      </div>
      <div className={styles.addressNote}>
        <p
          id={hintId}
          className={accountStyles.hint}
          data-replaced={isHintReplaced}
        >
          {copy.subdomain.hint(SUBDOMAIN_MIN_LENGTH, SUBDOMAIN_MAX_LENGTH)}
        </p>
        {error === undefined ? null : (
          <InlineRefusal id={errorId}>{error}</InlineRefusal>
        )}
        <p
          id={statusId}
          className={styles.availability}
          role="status"
          aria-live="polite"
          data-tone={status === undefined ? "quiet" : toneOfStatus(status)}
        >
          {status === undefined ? "" : availabilityTextOf(copy, status)}
        </p>
      </div>
    </div>
  );
}
