// The library's KPI card (step 19): one figure, big, with its change in words. The cards sit in a
// description list (KpiCards), so a screen reader reads each figure with its name. A change says
// "up" or "down" in words and with an arrow, so colour is never the only sign.

import type { Direction, KpiCardProps } from "./data";

export type { Direction, KpiCardProps };

const ARROWS: Record<Direction, string> = { up: "▲", down: "▼", flat: "■" };

export function KpiCard({ label, value, change }: KpiCardProps) {
  return (
    <div className="kpi">
      <dt>{label}</dt>
      <dd className="kpi-value">{value}</dd>
      {change !== null && (
        <dd className={`kpi-change kpi-${change.direction}`}>
          <span aria-hidden="true">{`${ARROWS[change.direction]} `}</span>
          {change.text}
        </dd>
      )}
    </div>
  );
}

/** A row of KPI cards that wraps to fit the width. */
export function KpiCards({ cards }: { cards: (KpiCardProps & { key: string })[] }) {
  return (
    <dl className="kpis">
      {cards.map(({ key, ...card }) => (
        <KpiCard key={key} {...card} />
      ))}
    </dl>
  );
}
