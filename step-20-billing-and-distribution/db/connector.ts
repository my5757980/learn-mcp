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
  /** The Worker's binding for it, in cloudflare.config.ts. */
  binding: "HYPERDRIVE" | "HYPERDRIVE_SAFFRON";
  /** Its key in an environment's hyperdrive IDs (environments.ts). */
  key: "shared" | "saffron";
  /** Its Hyperdrive configuration's name after the environment's Worker name (step 18). */
  configSuffix: "" | "-saffron";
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
    key: "shared",
    configSuffix: "",
    localVariable: LOCAL_HYPERDRIVE_VARIABLE,
    ownerVariable: "DATABASE_OWNER_URL",
  },
  {
    binding: "HYPERDRIVE_SAFFRON",
    key: "saffron",
    configSuffix: "-saffron",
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

/** A Hyperdrive configuration's name: the environment's Worker name, then the database's suffix. */
export function hyperdriveConfigName(workerName: string, target: TenantTarget): string {
  return `${workerName}${target.configSuffix}`;
}

/**
 * Where one tenant database's Hyperdrive configuration connects: its direct host, never -pooler,
 * because Hyperdrive does the pooling itself, its own database, and the connector role with the new
 * password.
 */
function origin(ownerUrl: string, password: string) {
  const owner = new URL(ownerUrl);
  return {
    scheme: "postgres",
    host: owner.hostname,
    port: 5432,
    database: decodeURIComponent(owner.pathname.slice(1)),
    user: CONNECTOR_ROLE,
    password,
  };
}

/**
 * The request body for `cf hyperdrive create --body` (docs/cloudflare-cli-with-your-agent.md,
 * Hyperdrive section): the origin and query caching off, which cf sets only through the raw request.
 * It holds the password, so it is passed straight to cf and never printed or saved.
 */
export function hyperdriveCreateBody(configName: string, ownerUrl: string, password: string): string {
  return JSON.stringify({ name: configName, origin: origin(ownerUrl, password), caching: { disabled: true } });
}

/** The request body for `cf hyperdrive edit <id> --body`: the new password, with caching still off. */
export function hyperdriveEditBody(ownerUrl: string, password: string): string {
  return JSON.stringify({ origin: origin(ownerUrl, password), caching: { disabled: true } });
}

/** `text` with every copy of the password replaced by ***, before anything is shown. */
export function withoutPassword(text: string, password: string): string {
  return text.split(password).join("***");
}
