// Step 18: what differs between dev, staging and production (specs/step-18-deploy-and-test/plan.md,
// decisions 2 and 4). cloudflare.config.ts builds each mode's complete configuration from this table,
// and the scripts read it for names and IDs, so a name or an ID is written in one place only.
//
// Every environment owns its resources: its own Worker, D1 sign-in database, KV namespace, queues,
// Workflow, Neon branch, Hyperdrive configurations, secrets and call-limit counter. Nothing here is a
// secret: the IDs only name resources in the account, and the secrets themselves are set with
// `cf workers secrets update` from the learner's own terminal (scripts/set-secrets.ts). Node 26 runs
// the scripts that import this file directly, so it uses no TypeScript-only syntax beyond types.

/** The modes that deploy to Cloudflare. */
export type DeployedMode = "staging" | "production";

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
  /** The KV namespace for company settings and other small cached values. */
  cache: { name: string; id: string };
  /** The Hyperdrive configurations: the shared database and the dedicated company's (tenant_saffron). */
  hyperdrive: { shared: string; saffron: string };
  /** The call limit's namespace: a number unique in the account, so no two environments share a counter. */
  callLimitNamespace: string;
  /** The Neon branch in the learn-mcp-2 project that the Hyperdrive configurations reach. */
  neonBranch: string;
}

/** A resource that hasn't been created yet; deploying with one fails instead of reaching another's. */
export const NOT_CREATED = "not-created-yet";

/** Staging and production, each on its own workers.dev address (the learner has no custom domain). */
export const ENVIRONMENTS: Record<DeployedMode, Environment> = {
  staging: {
    workerName: "learn-mcp-step-18-staging",
    betterAuthUrl: "https://learn-mcp-step-18-staging.yaseen-fde3.workers.dev",
    d1: { name: "learn-mcp-step-18-staging-auth", id: "f0653dc2-05c5-44d0-aa38-aa35c3d10145" },
    cache: { name: "learn-mcp-step-18-staging-cache", id: "5a5ce52efd434162b911249b6880fdef" },
    hyperdrive: { shared: "2d9db629098442aaa1887f9634e15bd2", saffron: "4dd6f75771624e1f9df9cba93afe45fd" },
    callLimitNamespace: "2018",
    neonBranch: "step-18-staging",
  },
  production: {
    workerName: "learn-mcp-step-18",
    betterAuthUrl: "https://learn-mcp-step-18.yaseen-fde3.workers.dev",
    d1: { name: "learn-mcp-step-18-auth", id: "692818cc-ce6c-4cff-bc24-5242fc815c7c" },
    cache: { name: "learn-mcp-step-18-cache", id: "42e3644d3cff43e1893e8a881371d083" },
    hyperdrive: { shared: "bf20a5f52073408e988c20bb64e0d387", saffron: "fc8d0c6c10dd4e7fb3479295a023e8d0" },
    callLimitNamespace: "1018",
    neonBranch: "step-18",
  },
};

/**
 * Dev and the tests: everything runs locally (D1, KV, queues, the Workflow and the Durable Object
 * are simulated), and Hyperdrive's local connection strings come from .env (`npm run db:connector`),
 * pointing at the step-18-dev branch. The IDs are only local names.
 */
export const LOCAL: Environment = {
  workerName: "learn-mcp-step-18-dev",
  betterAuthUrl: "http://localhost:8787",
  // cf's D1 commands take only an ID shaped like a real one, even for --local, so the local
  // database has a made-up UUID that no remote database has.
  d1: { name: "learn-mcp-step-18-dev-auth", id: "00000000-0000-4000-8000-000000003018" },
  cache: { name: "learn-mcp-step-18-dev-cache", id: "learn-mcp-step-18-dev-cache" },
  hyperdrive: { shared: "learn-mcp-step-18-dev", saffron: "learn-mcp-step-18-dev-saffron" },
  callLimitNamespace: "3018",
  neonBranch: "step-18-dev",
};

/** The environment for a deployed mode, or an error for anything else, so a typo can't deploy. */
export function deployedEnvironment(mode: string | undefined): Environment {
  if (mode === "staging" || mode === "production") return ENVIRONMENTS[mode];
  throw new Error(`Unknown mode "${mode}": use staging or production.`);
}
