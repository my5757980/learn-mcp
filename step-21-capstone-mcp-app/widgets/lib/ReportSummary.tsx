import type { ReactNode } from "react";

// The library's report (step 19): a short account of one thing, such as a draft order, an import or
// a report run: a lead sentence, its facts as names and values, a progress bar while it is on its way,
// and anything more, such as a table of lines. Values are React text, so stored names stay text.

export interface ReportFact {
  label: string;
  value: ReactNode;
}

export interface ReportSummaryProps {
  /** One sentence on what the report is about, or nothing. */
  lead?: ReactNode;
  facts: ReportFact[];
  /** How far along it is, such as rows read of rows in all, with its label in words. */
  progress?: { value: number; max: number; label: string } | null;
  children?: ReactNode;
}

export function ReportSummary({ lead, facts, progress, children }: ReportSummaryProps) {
  return (
    <div className="report">
      {lead !== undefined && <p>{lead}</p>}
      {facts.length > 0 && (
        <dl className="facts">
          {facts.map((fact) => (
            <div key={fact.label}>
              <dt>{fact.label}</dt>
              <dd>{fact.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {progress !== undefined && progress !== null && (
        <>
          <progress value={progress.value} max={progress.max} aria-label={progress.label} />
          <p className="muted">{progress.label}</p>
        </>
      )}
      {children}
    </div>
  );
}
