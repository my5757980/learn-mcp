import type { ReactNode } from "react";

// The library's form piece (step 19): one field of a form, with its label, its control and its
// error. The order form is built from it, and the dashboard's period picker too.

/** The attributes that tie a control to its error, when it has one, so a screen reader reads both. */
export function errorAttributes(id: string, error: string | undefined) {
  return error === undefined ? {} : { "aria-invalid": true, "aria-describedby": `${id}-error` };
}

/** A field's error, under its control, or nothing. */
export function FieldError({ id, error }: { id: string; error: string | undefined }) {
  return error === undefined ? null : (
    <p id={`${id}-error`} className="field-error">
      {error}
    </p>
  );
}

export interface FieldProps {
  /** The control's id: the label points at it, and the error's id is made from it. */
  id: string;
  /** What the field asks for. */
  label: ReactNode;
  /** Why the value is refused, or undefined. */
  error?: string;
  /** Narrow, for a short value such as a quantity. */
  narrow?: boolean;
  /** The control. Give it errorAttributes(id, error), so the error is read with it. */
  children: ReactNode;
}

/** One field: its label, its control and its error, stacked. */
export function Field({ id, label, error, narrow = false, children }: FieldProps) {
  return (
    <div className={narrow ? "field narrow" : "field"}>
      <label htmlFor={id}>{label}</label>
      {children}
      <FieldError id={id} error={error} />
    </div>
  );
}
