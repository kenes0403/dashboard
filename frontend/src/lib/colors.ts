/**
 * Categorical palette for metrics/habits. Values live in index.css as
 * --series-<token> with separate, validated light and dark steps.
 * Fixed order; the user picks a token per metric/habit, so colour follows the entity.
 */
export const PALETTE = [
  { token: "blue", label: "Blue" },
  { token: "orange", label: "Orange" },
  { token: "aqua", label: "Teal" },
  { token: "yellow", label: "Yellow" },
  { token: "magenta", label: "Pink" },
  { token: "green", label: "Green" },
  { token: "violet", label: "Violet" },
  { token: "red", label: "Red" },
] as const;

export type ColorToken = (typeof PALETTE)[number]["token"];

export function seriesVar(token: string): string {
  const known = PALETTE.some((p) => p.token === token);
  return `var(--series-${known ? token : "blue"})`;
}

/** Default colour for the n-th new item: next slot in fixed order. */
export const nextColor = (count: number): ColorToken => PALETTE[count % PALETTE.length].token;
