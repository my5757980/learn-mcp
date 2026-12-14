import { type ReactNode, useId } from "react";

// The library's frame (step 19): one part of a screen, under its heading, with a note when the part
// is empty or cut short. A section named by its heading, so a screen reader can jump between parts.

export interface PanelProps {
  title: string;
  /** Why the part is empty or cut short, or what to keep in mind. */
  note?: string;
  children?: ReactNode;
}

export function Panel({ title, note, children }: PanelProps) {
  const id = useId();
  return (
    <section className="panel" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
      {note !== undefined && <p className="muted">{note}</p>}
    </section>
  );
}
