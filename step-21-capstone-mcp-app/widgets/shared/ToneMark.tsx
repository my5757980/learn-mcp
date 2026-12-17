import type { ReactNode } from "react";

/** Whether something needs somebody's attention. */
export type Tone = "plain" | "warning" | "bad";

/** The mark beside what needs attention. Each tone has a shape of its own, so the colour is never the only sign. */
export function ToneMark({ tone }: { tone: Tone }) {
  if (tone === "plain") return null;
  return (
    <svg className={`mark mark-${tone}`} viewBox="0 0 16 16" width="11" height="11" aria-hidden="true">
      {tone === "bad" ? <rect x="1" y="1" width="14" height="14" rx="2" /> : <path d="M8 1 15.5 15H.5Z" />}
    </svg>
  );
}

/** A few words with their mark, such as "low" or "waiting for approval". The words say it all; the mark draws the eye. */
export function Marked({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className="marked">
      <ToneMark tone={tone} />
      {children}
    </span>
  );
}
