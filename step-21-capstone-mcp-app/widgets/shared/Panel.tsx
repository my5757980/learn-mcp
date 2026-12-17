import { type ReactNode, useId } from "react";

export interface PanelProps {
  title: string;
  /** What it covers, or what to keep in mind, under the title. */
  about?: string | undefined;
  children?: ReactNode;
}

/** One part of a screen in a frame, under its heading. A section named by it, so a screen reader can jump between them. */
export function Panel({ title, about, children }: PanelProps) {
  const id = useId();
  return (
    <section className="panel" aria-labelledby={id}>
      <div>
        <h2 id={id}>{title}</h2>
        {about !== undefined && <p className="muted">{about}</p>}
      </div>
      {children}
    </section>
  );
}
