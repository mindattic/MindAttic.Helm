/** A walking figure, upright while paced, slumped while held or off (M.ORCH-T5411). */
export function WalkerIcon({ upright }: { readonly upright: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        {upright ? (
          <>
            <circle cx="8.6" cy="2.6" r="1.5" />
            <path d="M8.2 5 7.4 9.6M8 5.8l2.2 2M8 5.8 5.8 7.4M7.4 9.6 9.6 14M7.4 9.6 5.6 14" />
          </>
        ) : (
          <>
            <circle cx="10.8" cy="5.8" r="1.5" />
            <path d="M9.4 7 6.8 10.2M8.8 7.6l.4 3.2M8.8 7.6l-1 3.2M6.8 10.2 8 14M6.8 10.2 5.6 14" />
          </>
        )}
      </g>
    </svg>
  );
}
