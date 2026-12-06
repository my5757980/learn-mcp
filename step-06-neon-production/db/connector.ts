// The parts of `npm run db:connector` that touch no database and no file (FR-008;
// contracts/db-scripts.md): the connector role's new password, the statement that sets it, the
// local connection string and the .env line. scripts/connector-password.ts joins them up.
//
// It uses no Node APIs, so test/connector-password.test.ts can run it inside workerd.

/** The connector role, made by migration 0007. */
export const CONNECTOR_ROLE = "stockroom_app";

/** The .env line that points the HYPERDRIVE binding at a database during `npm run dev`. */
export const LOCAL_HYPERDRIVE_VARIABLE = "CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE";

/** A new random password: 32 bytes from the platform's secure generator, as base64url. */
export function newPassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * The statement that gives the role a login and the password. ALTER ROLE takes no $1 parameters,
 * so the password goes in as a literal, with any quote doubled. Neon refuses a pre-hashed
 * password, so the password travels as text, over TLS.
 */
export function passwordStatement(password: string): string {
  return `ALTER ROLE ${CONNECTOR_ROLE} LOGIN PASSWORD '${password.replace(/'/g, "''")}'`;
}

/**
 * The local connection string for the binding: the connector role on the owner's database,
 * through Neon's pooler, because without Hyperdrive each local call opens a connection of its
 * own. TLS is required, as Hyperdrive's local-development docs give it. Nothing of the owner's
 * login is kept.
 */
export function localConnectionString(ownerUrl: string, password: string): string {
  const owner = new URL(ownerUrl);
  const [endpoint, ...rest] = owner.hostname.split(".");
  const pooled = endpoint?.endsWith("-pooler") ? endpoint : `${endpoint}-pooler`;
  const url = new URL(`postgresql://${[pooled, ...rest].join(".")}`);
  url.username = CONNECTOR_ROLE;
  // The URL setter percent-encodes anything that would break the address, such as @ or /.
  url.password = password;
  url.pathname = owner.pathname;
  url.searchParams.set("sslmode", "require");
  return url.toString();
}

/**
 * `text` with the line `name=value`: the existing line replaced, or a new line added at the end.
 * Every other line, comments included, stays exactly as it was.
 */
export function replaceEnvLine(text: string, name: string, value: string): string {
  const line = `${name}=${value}`;
  const lines = text.split("\n");
  const at = lines.findIndex((existing) => existing.startsWith(`${name}=`));
  if (at >= 0) {
    lines[at] = line;
    return lines.join("\n");
  }
  const body = text === "" || text.endsWith("\n") ? text : `${text}\n`;
  return `${body}${line}\n`;
}
