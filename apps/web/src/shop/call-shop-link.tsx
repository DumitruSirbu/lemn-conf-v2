"use client";

import { useContent } from "@/i18n/use-content";
import { useOrganizationPresentation } from "@/organization/organization-presentation";

import styles from "./call-shop-link.module.css";
import { shopTelAddress } from "./shop-phone";

/** The one way to ring the shop: frame 5B's card, a link whose address comes from `shop-phone.ts` and nowhere else.
 *  Drawn only where the organization's settings say the deployment's shop phone is its own; otherwise nothing is drawn,
 *  not an empty card, so no control without a destination is left in the focus order. */
export function CallShopLink() {
  const { isShopPhoneShown } = useOrganizationPresentation();
  const content = useContent().submissionResult;
  if (!isShopPhoneShown) return null;
  return (
    <a
      className={styles.callShop}
      href={shopTelAddress()}
      data-testid="call-shop-link"
    >
      <span>{content.callShop}</span>
      <span className={styles.arrow} aria-hidden="true">
        →
      </span>
    </a>
  );
}
