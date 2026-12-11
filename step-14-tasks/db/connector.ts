// The parts of `npm run db:connector` that touch no database and no file (FR-008;
// contracts/db-scripts.md): the connector role's new password, the statement that sets it, the
// local connection string and the .env line. scripts/connector-password.ts joins them up.
//
// It uses no Node APIs, so test/connector-password.test.ts can run it inside workerd.

/** The connector role, made by migration 0007. */
export const CONNECTOR_ROLE = "stockroom_app";

/** The .env line that points the HYPERDRIVE binding at a database during `npm run dev`. */
export const LOCAL_HYPERDRIVE_VARIABLE = "CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE";

/** The same for the HYPERDRIVE_SAFFRON binding, which reaches tenant_saffron (step 07). */
export const LOCAL_SAFFRON_VARIABLE = "CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE_SAFFRON";

/** The owner connection strings the scripts read, one per tenant database. */
export type OwnerVariable = "DATABASE_OWNER_URL" | "SAFFRON_DATABASE_OWNER_URL";

/** One tenant database, as the connector script sees it. */
export interface TenantTarget {
  /** The Worker's binding for it, in wrangler.jsonc. */
  binding: "HYPERDRIVE" | "HYPERDRIVE_SAFFRON";
  /** Its Hyperdrive configuration's name. */
  configName: string;
  /** The .env line for `npm run dev`. */
  localVariable: string;
  /** Where the script finds its owner's connection string. */
  ownerVariable: OwnerVariable;
}

/**
 * Every tenant database, the shared one first (TENANCY.md). stockroom_app belongs to the Neon branch,
 * not to one database, so one new password serves them all.
 */
export const TENANT_TARGETS: readonly TenantTarget[] = [
  {
    binding: "HYPERDRIVE",
    configName: "learn-mcp-step-14",
    localVariable: LOCAL_HYPERDRIVE_VARIABLE,
    ownerVariable: "DATABASE_OWNER_URL",
  },
  {
    binding: "HYPERDRIVE_SAFFRON",
    configName: "learn-mcp-step-14-saffron",
    localVariable: LOCAL_SAFFRON_VARIABLE,
    ownerVariable: "SAFFRON_DATABASE_OWNER_URL",
  },
];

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

/**
 * `text` with one local line per tenant database: the connector role on that database, through
 * Neon's pooler, with the same new password. Older lines are replaced; every other line stays.
 */
export function withLocalLines(text: string, ownerUrls: Record<OwnerVariable, string>, password: string): string {
  let result = text;
  for (const target of TENANT_TARGETS) {
    result = replaceEnvLine(result, target.localVariable, localConnectionString(ownerUrls[target.ownerVariable], password));
  }
  return result;
}

/** The ID of `binding` in wrangler.jsonc's text, or undefined when it has no 32-character ID. */
export function hyperdriveIdIn(config: string, binding: string): string | undefined {
  // The closing quote after the name, so HYPERDRIVE never matches HYPERDRIVE_SAFFRON.
  const pattern = new RegExp(`"binding"\\s*:\\s*"${binding}"\\s*,\\s*"id"\\s*:\\s*"([0-9a-f]{32})"`);
  return pattern.exec(config)?.[1];
}

/**
 * Wrangler's arguments to create the configuration for one tenant database: its direct host, never
 * -pooler, because Hyperdrive does the pooling itself, its own database, and caching off.
 */
export function hyperdriveCreateArgs(configName: string, ownerUrl: string, password: string): string[] {
  const owner = new URL(ownerUrl);
  return [
    "hyperdrive",
    "create",
    configName,
    "--origin-host",
    owner.hostname,
    "--origin-port",
    "5432",
    "--database",
    decodeURIComponent(owner.pathname.slice(1)),
    "--origin-user",
    CONNECTOR_ROLE,
    passwordArg(password),
    "--caching-disabled",
  ];
}

/** Wrangler's arguments to give an existing configuration the new password, keeping caching off. */
export function hyperdriveUpdateArgs(id: string, password: string): string[] {
  return ["hyperdrive", "update", id, passwordArg(password), "--caching-disabled"];
}

/**
 * The password as one argument joined with "=". A base64url password can start with "-", and as a
 * separate argument Wrangler then reads it as short flags and refuses the command (step 12's live
 * setup, 2026-12-09).
 */
function passwordArg(password: string): string {
  return `--origin-password=${password}`;
}

/** `text` with every copy of the password replaced by ***, before anything is shown. */
export function withoutPassword(text: string, password: string): string {
  return text.split(password).join("***");
}
