/**
 * Sums in number fields: `24+8`, `50%/2`, `1.5rem*2`, and from the value there `+8`, `*2`, `/2`. A lone `-8` is minus
 * eight, not a subtraction. Text that is no sum (a token's name, `calc(…)`, `8px 4px`, a colour) is left to whoever
 * asked. A bare number takes the other side's unit; two different units don't add, and only one side of `*` has one.
 */

/** What was worked out: a number and its unit ("" when none was said). */
export interface Sum {
  n: number;
  unit: string;
}

/** It is a sum, and it can't be worked out. */
export const WRONG = "wrong";

const UNITS = "px|rem|em|%|vh|vw|vmin|vmax|dvh|dvw|svh|svw|lvh|lvw|cqw|cqh|ch|ex|lh|pt|deg|ms|s";
const TOKEN = new RegExp(`\\s*(?:((?:\\d+\\.?\\d*|\\.\\d+)(?:e[-+]?\\d+)?)(${UNITS})?(?![a-z\\d.%])|([-+*/()]))`, "iy");

type Part = Sum | string;

function split(text: string): Part[] | null {
  const parts: Part[] = [];
  TOKEN.lastIndex = 0;
  const end = text.trimEnd().length;
  while (TOKEN.lastIndex < end) {
    const m = TOKEN.exec(text);
    if (!m) return null;
    parts.push(m[3] ?? { n: Number(m[1]), unit: (m[2] ?? "").toLowerCase() });
  }
  return parts;
}

/** Two values with only a space between them: a list of CSS values (`0 -4px 8px`), not a sum. */
const LIST = /[\d.%a-z)]\s+[\d.(]/i;
/** `50px / 20px`: an elliptical radius, as CSS writes it. */
const ELLIPSE = /^[\d.]+(px|rem|em|%)\s*\/\s*[\d.]+(px|rem|em|%)$/i;

function work(parts: readonly Part[]): Sum | null {
  let at = 0;
  const value = (): Sum | null => {
    const p = parts[at++];
    if (typeof p === "object") return p;
    if (p === "-" || p === "+") {
      const v = value();
      return v && { n: p === "-" ? -v.n : v.n, unit: v.unit };
    }
    if (p !== "(") return null;
    const v = sum();
    return parts[at++] === ")" ? v : null;
  };
  const product = (): Sum | null => {
    let a = value();
    while (a && (parts[at] === "*" || parts[at] === "/")) {
      const op = parts[at++];
      const b = value();
      if (!b) return null;
      if (op === "*") a = a.unit && b.unit ? null : { n: a.n * b.n, unit: a.unit || b.unit };
      else a = b.unit || b.n === 0 ? null : { n: a.n / b.n, unit: a.unit };
    }
    return a;
  };
  const sum = (): Sum | null => {
    let a = product();
    while (a && (parts[at] === "+" || parts[at] === "-")) {
      const op = parts[at++];
      const b = product();
      if (!b || (a.unit && b.unit && a.unit !== b.unit)) return null;
      a = { n: op === "+" ? a.n + b.n : a.n - b.n, unit: a.unit || b.unit };
    }
    return a;
  };
  const out = sum();
  return at === parts.length ? out : null;
}

/**
 * `text` worked out; `from` is the value in the field (CSS, as "24px"), for a sum that starts with `+`, `*` or `/`.
 * Null when the text is no sum, `WRONG` when it is one that can't be read.
 */
export function readSum(text: string, from: string | null = null): Sum | typeof WRONG | null {
  const t = text.trim();
  const relative = /^[+*/]/.test(t);
  // Only digits, signs, brackets and units can be a sum. A start like `+` or `*` asks for one whatever follows.
  const parts = split(t);
  if (!parts) return relative ? WRONG : null;
  const signs = parts.some((p, i) => typeof p === "string" && (p !== "-" || i > 0 || parts[1] === "("));
  if (!signs || LIST.test(t) || ELLIPSE.test(t)) return null;
  if (relative) {
    const start = split(from ?? "");
    const first = start && work(start);
    if (!first) return WRONG;
    parts.unshift(first);
  }
  const out = work(parts);
  if (!out || !Number.isFinite(out.n)) return WRONG;
  return { n: Math.round(out.n * 10000) / 10000 || 0, unit: out.unit };
}
