import type { ReactNode } from "react";

/** The attributes that tie a control to its error, when it has one, so a screen reader reads both. */
export function errorAttributes(id: string, error: string | undefined) {
  return error === undefined ? {} : { "aria-invalid": true, "aria-describedby": `${id}-error` };
}

export interface FieldProps {
  /** The control's id: the label points at it, and the error's id is made from it. */
  id: string;
  /** What the field asks for. */
  label: ReactNode;
  /** Why the value is refused, or undefined. */
  error?: string | undefined;
  /** The control. Give it errorAttributes(id, error), so that the error is read with it. */
  children: ReactNode;
}

/** One field of a form: its label, its control and its error, stacked. */
export function Field({ id, label, error, children }: FieldProps) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {error !== undefined && (
        <p id={`${id}-error`} className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}
