// The library's chart (step 19): horizontal bars, one row per group, from the sales chart of step 09.
// The SVG is one image to a screen reader, named by `label`; every screen that draws one shows the same
// numbers in a DataTable too. Sizes are percentages of the width, not a scaled viewBox, so the text
// stays readable at 320 pixels.

import type { ChartBar } from "./data";

export type { ChartBar };
export { cents, shares, shortLabel } from "./data";

/** The height of one row: its label line, then its bar. */
export const ROW = 44;

export function BarChart({ label, bars }: { label: string; bars: ChartBar[] }) {
  return (
    <svg className="chart" role="img" aria-label={label} width="100%" height={bars.length * ROW}>
      {bars.map((bar, index) => {
        const top = index * ROW;
        return (
          <g key={bar.key}>
            <title>{bar.label}</title>
            <text x="0" y={top + 16}>
              {bar.short}
            </text>
            <text x="100%" y={top + 16} textAnchor="end">
              {bar.value}
            </text>
            {bar.share > 0 && (
              <rect
                className={bar.forecast ? "bar bar-forecast" : "bar"}
                x="0"
                y={top + 22}
                width={`${Math.round(bar.share * 1000) / 10}%`}
                height="14"
                rx="2"
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}
