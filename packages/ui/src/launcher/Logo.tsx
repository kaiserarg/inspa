/**
 * The Inspa logo on the Home tab (brand/inspa-mark-small.svg, the cut for 16 to 32 px), drawn in the tokens so it
 * follows the theme. It never moves.
 */
export function Logo() {
  return (
    <svg className="tb-logo" viewBox="14.5 14.5 75 75" aria-hidden="true" data-testid="home-logo">
      <path className="tb-logo-ink" d="M78 30H86V86H30V78" fill="none" strokeWidth="5" strokeLinecap="square" />
      <rect className="tb-logo-sel" x="22" y="22" width="56" height="56" strokeWidth="5" />
      {[17.3, 73.3].flatMap((x) =>
        [17.3, 73.3].map((y) => <rect key={`${x}-${y}`} className="tb-logo-sel" x={x} y={y} width="9.4" height="9.4" rx="1.2" strokeWidth="3.6" />),
      )}
      <path className="tb-logo-ink" d="M34.5 53.3A15.5 15.5 0 0 1 65.5 53.3A8.9 8.9 0 0 1 47.7 53.3" fill="none" strokeWidth="6.2" strokeLinecap="round" />
    </svg>
  );
}
