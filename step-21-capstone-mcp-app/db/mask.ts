// Hides connection details before any text is logged or printed (FR-025, FR-026).
//
// A pg error message can quote a connection string, and a connection string holds a password.
// Everything between "postgres://" (or "postgresql://") and the "@" is the user and password, so
// it is replaced. src/sales/db.ts uses this for the Worker's logs, and the scripts for what they
// print. It has no Node APIs, so it runs in both.

const CREDENTIALS_IN_URL = /(postgres(?:ql)?:\/\/)[^@\s/]*@/gi;
const PASSWORD_SETTING = /(password\s*=\s*)\S+/gi;

/** `text` with the user and password of every connection string, and any password=..., hidden. */
export function maskSecrets(text: string): string {
  return text.replace(CREDENTIALS_IN_URL, "$1***@").replace(PASSWORD_SETTING, "$1***");
}
