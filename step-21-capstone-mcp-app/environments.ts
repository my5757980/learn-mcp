// What differs between this computer, staging and production. cloudflare.config.ts builds each mode's whole
// configuration from this table, and the scripts read it for names and IDs, so a name or an ID is written
// in one place only.
//
// Every environment owns its resources: its own Worker, sign-in database, queues, Neon branch, Hyperdrive
// configuration, secrets and call counters. Nothing here is a secret: the IDs only name resources in the
// account, and the secrets themselves are set from the learner's own terminal (scripts/set-secrets.ts).
//
// Node 26 runs the scripts that import this file directly, so it uses no TypeScript-only syntax beyond types.

/** The modes that deploy to Cloudflare. */
export type DeployedMode = "staging" | "production";

/** The modes that run on the learner's computer: `cf dev` (development) and Vitest (test). */
export type LocalMode = "development" | "test";

/** One environment's names and IDs. */
export interface Environment {
  /** The Worker's name. Its queues' names start with it (src/shared/resource-names.ts). */
  workerName: string;
  /** The server's public origin: Better Auth's base URL, and the origin of the tokens' audience. */
  betterAuthUrl: string;
  /** The D1 database for sign-in: people, companies, roles, invitations and OAuth. */
  d1: { name: string; id: string };
  /** The Hyperdrive configuration that reaches this environment's Neon branch. */
  hyperdrive: string;
  /**
   * The cloud region the Worker runs next to, where its databases are. Without it a Worker runs next to the
   * caller, and each database call crosses the distance (RELEASE.md, "Where it runs").
   */
  region?: string;
  /** The two rate limits' namespaces: numbers unique in the account, so no two environments share a counter. */
  limits: { calls: string; changes: string };
  /** The branch of the stockroom-inventory Neon project that the Hyperdrive configuration reaches. */
  neonBranch: string;
}

/** A resource that hasn't been created yet. Deploying with one fails instead of reaching another's. */
export const NOT_CREATED = "not-created-yet";

/** Both databases are in the eastern US: the Neon project, and the D1 databases made with the hint enam. */
const NEXT_TO_THE_DATABASES = "aws:us-east-1";

export const ENVIRONMENTS: Record<DeployedMode, Environment> = {
  // Where every change goes first, with made-up people and data of its own.
  staging: {
    workerName: "learn-mcp-step-21-staging",
    betterAuthUrl: "https://learn-mcp-step-21-staging.yaseen-fde4.workers.dev",
    d1: { name: "learn-mcp-step-21-staging-auth", id: "57fff945-bcf3-414d-acf6-689b8a53d22b" },
    hyperdrive: "d4c82d091bf34247a2c9407d1fe26d5f",
    region: NEXT_TO_THE_DATABASES,
    limits: { calls: "2111", changes: "2112" },
    neonBranch: "staging",
  },
  // What clients connect to, on its workers.dev address (the learner has no custom domain).
  production: {
    workerName: "learn-mcp-step-21",
    betterAuthUrl: "https://learn-mcp-step-21.yaseen-fde4.workers.dev",
    d1: { name: "learn-mcp-step-21-auth", id: "d09642d9-aaba-430c-b38f-8d778a138e11" },
    hyperdrive: "9ba6d7a8b8434463b6310c1dc5e4578a",
    region: NEXT_TO_THE_DATABASES,
    limits: { calls: "2101", changes: "2102" },
    neonBranch: "production",
  },
};

/**
 * Dev and the tests: D1, the queues and the rate limits are simulated on this computer, and Hyperdrive's
 * local connection string comes from .env (`npm run db:connector`), pointing at the dev branch. The IDs are
 * only local names.
 */
export const LOCAL: Environment = {
  workerName: "learn-mcp-step-21-dev",
  betterAuthUrl: "http://localhost:8787",
  // cf's D1 commands take only an ID shaped like a real one, even for --local, so the local database has a
  // made-up UUID that no remote database has.
  d1: { name: "learn-mcp-step-21-dev-auth", id: "00000000-0000-4000-8000-000000003021" },
  hyperdrive: "learn-mcp-step-21-dev",
  limits: { calls: "2191", changes: "2192" },
  neonBranch: "dev",
};

/** The environment for a deployed mode, or an error for anything else, so a typo can't deploy. */
export function deployedEnvironment(mode: string | undefined): Environment {
  if (mode === "staging" || mode === "production") return ENVIRONMENTS[mode];
  throw new Error(`Unknown mode "${mode}": use staging or production.`);
}
