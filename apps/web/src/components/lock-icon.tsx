/**
 * A padlock, decorative: the mark beside a cabinet or a preset the visitor may not add, whose own words say what it means.
 * Drawn once, so a row of the panel and a card of Step 1's list cannot come to show two locks.
 */
export function LockIcon({
  className,
}: {
  readonly className: string | undefined;
}) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 018 0v3" />
    </svg>
  );
}
