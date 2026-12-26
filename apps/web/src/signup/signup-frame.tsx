import type { ReactNode } from "react";

import accountStyles from "@/account/account.module.css";

import { PLATFORM_NAME } from "./platform-name";
import styles from "./signup-form.module.css";

/** The platform's header, with its own name and no link, and the column the page's content stands in. */
export function SignUpFrame({ children }: { readonly children: ReactNode }) {
  return (
    <div className={[accountStyles.screen, styles.frame].join(" ")}>
      <header className={styles.header}>
        <span className={accountStyles.wordmark}>{PLATFORM_NAME}</span>
      </header>
      <main className={accountStyles.stage}>
        <div className={accountStyles.card}>{children}</div>
      </main>
    </div>
  );
}
