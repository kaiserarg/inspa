/**
 * The islands' icons, as drawn on the E07 board: 16-unit grid, 1.5 stroke, round caps, in `currentColor`.
 */
import { useId, useState } from "react";

const base = {
  viewBox: "0 0 16 16",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

/** The swirl's colors, `--k-swirl-0` to `--k-swirl-4` (@inspa/kit/swirl.css): green, cyan, violet, magenta, pink. */
const SWIRL_COLORS = 5;

/** The two ends of a gradient, picked at random: never one color twice, nor the pair just shown. */
function swirlColors(last?: readonly [number, number]): readonly [number, number] {
  const from = Math.floor(Math.random() * SWIRL_COLORS);
  const to = (from + 1 + Math.floor(Math.random() * (SWIRL_COLORS - 1))) % SWIRL_COLORS;
  return last && last[0] === from && last[1] === to ? [to, from] : [from, to];
}

/**
 * The one loader (@inspa/kit/swirl.css): the spiral of brand/inspa-mark-small.svg, a little thinner, from its center out.
 * It takes new colors each time the line is back at its center. `still` is the whole swirl in the ink of its text.
 */
export function Swirl({ className, still, testId }: { className?: string; still?: boolean; testId?: string }) {
  const id = `swirl${useId().replace(/\W/g, "")}`;
  const [colors, setColors] = useState(() => swirlColors());
  const [from, to] = colors;
  // Through the color between the two, so green to pink doesn't turn grey half way.
  const stops = [from, Math.floor((from + to) / 2), to];
  return (
    <i className={["k-swirl", still && "k-swirl--still", className].filter(Boolean).join(" ")} aria-hidden="true" data-testid={testId}>
      <svg className="k-swirl-line" viewBox="30.5 30.5 39 39">
        {!still && (
          <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="36" y1="39" x2="64" y2="61">
            {stops.map((color, i) => (
              <stop key={i} offset={i / 2} style={{ stopColor: `var(--k-swirl-${color})` }} />
            ))}
          </linearGradient>
        )}
        <path
          d="M47.7 53.3A8.9 8.9 0 0 0 65.5 53.3A15.5 15.5 0 0 0 34.5 53.3"
          style={still ? undefined : { stroke: `url(#${id})` }}
          onAnimationIteration={() => setColors(swirlColors)}
        />
      </svg>
    </i>
  );
}

/** Eight teeth, 6.35 out and 4.9 in. */
export const GEAR =
  "M6.69 3.28L6.93 1.74L9.07 1.74L9.31 3.28L10.42 3.74L11.67 2.81L13.19 4.33L12.26 5.58L12.72 6.69L14.26 6.93L14.26 9.07L12.72 9.31L12.26 10.42L13.19 11.67L11.67 13.19L10.42 12.26L9.31 12.72L9.07 14.26L6.93 14.26L6.69 12.72L5.58 12.26L4.33 13.19L2.81 11.67L3.74 10.42L3.28 9.31L1.74 9.07L1.74 6.93L3.28 6.69L3.74 5.58L2.81 4.33L4.33 2.81L5.58 3.74z";

export function Chevron() {
  return (
    <svg {...base} className="ed-ic">
      <path d="M4.5 6.5L8 10l3.5-3.5" />
    </svg>
  );
}

export function Branch() {
  return (
    <svg {...base} className="ed-ic">
      <circle cx="4.5" cy="3.5" r="1.5" />
      <circle cx="4.5" cy="12.5" r="1.5" />
      <circle cx="11.5" cy="5.5" r="1.5" />
      <path d="M4.5 5v6M11.5 7c0 3-7 2-7 4" />
    </svg>
  );
}

export function HomeIcon() {
  return (
    <svg {...base} className="ed-ic">
      <path d="M2.5 7.2L8 2.7l5.5 4.5v5.3a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1zM6.3 13.3V9.5h3.4v3.8" />
    </svg>
  );
}

/** Settings. A gear, never a sun: a sun is light and dark. */
export function Gear() {
  return (
    <svg {...base}>
      <path d={GEAR} />
      <circle cx="8" cy="8" r="2" />
    </svg>
  );
}

export function Clock() {
  return (
    <svg {...base} className="ed-ic">
      <circle cx="8" cy="8" r="6" />
      <path d="M8 4.8V8l2.2 1.4" />
    </svg>
  );
}

export function External() {
  return (
    <svg {...base} className="ed-ic ed-ic--sm" strokeWidth={1.6}>
      <path d="M9 2.5h4.5V7M13.5 2.5L7.5 8.5M12 9.5v4H2.5V4h4" />
    </svg>
  );
}
