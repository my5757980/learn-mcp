// Step 18: what differs between dev and the deployed environments (specs/step-18-deploy-and-test/plan.md,
// decisions 2 and 4). cloudflare.config.ts builds each mode's complete configuration from this table,
// and the scripts read it for names and IDs, so a name or an ID is written in one place only.
//
// Step 20 deploys production only, as step 19 did, and to a Cloudflare account of its own: the account
// of steps 16 to 19 holds 10 of its 10 Hyperdrive configurations, and those steps stay live while they
// are graded (specs/step-20-billing-and-distribution/spec.md, Constraints).
//
// Every environment owns its resources: its own Worker, D1 sign-in database, KV namespace, queues,
// Workflow, Neon branch, Hyperdrive configurations, secrets and call-limit counter. Nothing here is a
// secret: the IDs only name resources in the account, and the secrets themselves are set with
// `cf workers secrets update` from the learner's own terminal (scripts/set-secrets.ts). Node 26 runs
// the scripts that import this file directly, so it uses no TypeScript-only syntax beyond types.

/** The modes that deploy to Cloudflare. */
export type DeployedMode = "production";

/** The modes that run on the learner's computer: `cf dev` (development) and Vitest (test). */
export type LocalMode = "development" | "test";

/** One environment's names and IDs. */
export interface Environment {
  /** The Worker's name. Queue and Workflow names start with it (src/shared/resource-names.ts). */
  workerName: string;
  /** The server's public origin: Better Auth's base URL and the token audience's origin. */
  betterAuthUrl: string;
  /** The D1 sign-in database. */
  d1: { name: string; id: string };
  /**
   * Step 20: the cloud region the Worker runs next to, where its databases are. Without it a Worker runs
   * next to the caller, and each database call crosses the distance (RELEASE.md, "Where it runs").
   */
  region?: string;
  /** The KV namespace for company settings and other small cached values. */
  cache: { name: string; id: string };
  /** The Hyperdrive configurations: the shared database and the dedicated company's (tenant_saffron). */
  hyperdrive: { shared: string; saffron: string };
  /** The call limit's namespace: a number unique in the account, so no two environments share a counter. */
  callLimitNamespace: string;
  /** The Neon branch in the learn-mcp-2 project that the Hyperdrive configurations reach. */
  neonBranch: string;
  /**
   * Step 20: whether the chat may show plans, prices and upgrade links. "off" is for a server listed in
   * ChatGPT's directory, whose rules don't allow them; the limits stay (DISTRIBUTION.md).
   */
  upgradeLinks: "on" | "off";
}

/** A resource that hasn't been created yet; deploying with one fails instead of reaching another's. */
export const NOT_CREATED = "not-created-yet";

/** Production, on its own workers.dev address (the learner has no custom domain). */
export const ENVIRONMENTS: Record<DeployedMode, Environment> = {
  production: {
    workerName: "learn-mcp-step-20",
    betterAuthUrl: "https://learn-mcp-step-20.yaseen-fde4.workers.dev",
    // Both databases are in the eastern US: Neon's project, and this one, made with the location hint enam.
    region: "aws:us-east-1",
    d1: { name: "learn-mcp-step-20-auth-us", id: "2733dbd1-12c2-49f5-9148-342812dc643d" },
    cache: { name: "learn-mcp-step-20-cache", id: "8b668c69131d46349c58233f4c317d12" },
    hyperdrive: { shared: "63bdaa5286d241fbbf79294237f4602e", saffron: "facc18d9488f4e82877b2ed33e555f77" },
    callLimitNamespace: "1020",
    neonBranch: "step-20",
    upgradeLinks: "on",
  },
};

/**
 * Dev and the tests: everything runs locally (D1, KV, queues, the Workflow and the Durable Object
 * are simulated), and Hyperdrive's local connection strings come from .env (`npm run db:connector`),
 * pointing at the step-20-dev branch. The IDs are only local names.
 */
export const LOCAL: Environment = {
  workerName: "learn-mcp-step-20-dev",
  betterAuthUrl: "http://localhost:8787",
  // cf's D1 commands take only an ID shaped like a real one, even for --local, so the local
  // database has a made-up UUID that no remote database has.
  d1: { name: "learn-mcp-step-20-dev-auth", id: "00000000-0000-4000-8000-000000003020" },
  cache: { name: "learn-mcp-step-20-dev-cache", id: "learn-mcp-step-20-dev-cache" },
  hyperdrive: { shared: "learn-mcp-step-20-dev", saffron: "learn-mcp-step-20-dev-saffron" },
  callLimitNamespace: "3020",
  neonBranch: "step-20-dev",
  upgradeLinks: "on",
};

/** The environment for a deployed mode, or an error for anything else, so a typo can't deploy. */
export function deployedEnvironment(mode: string | undefined): Environment {
  if (mode === "production") return ENVIRONMENTS[mode];
  throw new Error(`Unknown mode "${mode}": use production (step 20 has no staging).`);
}
